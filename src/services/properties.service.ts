/**
 * Properties Service
 * Host: strutture, foto e disponibilità (lettura).
 *
 * Fase 1 (backend di produzione, colonne in supabase/staging/staging_schema.sql del sito):
 * - Lettura: select diretta su `properties` (SELECT consentita: strutture attive + proprie).
 *   Le righe vengono normalizzate (normalizeProperty) per i campi legacy dell'app:
 *   title ← name, base_price_per_night ← price_per_night, type ← property_type, host_id ← owner_id.
 *   In produzione NON esistono: host_id, offer_type, status, type, structure_type,
 *   base_price_per_night, video_uploads, sconti, impostazioni KOL&BED, *_ical_import_url.
 * - Scritture SOLO tramite API del sito (Bearer Supabase, services/api.ts; ogni route verifica
 *   lato server che l'utente sia il proprietario):
 *   creazione  → POST /api/properties/create (OnboardingService.createProperty; accetta anche
 *                location_data, structure_kind, shared_zones, rooms, pet_*)
 *   modifica   → POST /api/properties/update (invia TUTTI i campi correnti: la route
 *                azzera quelli non inviati, es. rooms, pet_allowed, cleaning_fee)
 *   posizione  → POST /api/properties/update-location (pin sulla mappa)
 *   eliminazione → DELETE /api/properties/delete?id=
 *   foto       → upload Cloudinary (OnboardingService.uploadImage) + `images` via /update
 *                (il server rimette media_approval_status = 'pending' → moderazione admin)
 *   link iCal  → PATCH /api/properties/[id]/calendar-sync (URL export di Airbnb / Booking.com)
 *   sync iCal  → POST /api/calendar/sync/[id] (il server scarica i calendari esterni e chiude
 *                le date occupate in property_daily_pricing; non riapre le date liberate)
 *   link da condividere → POST /api/host/referral-links (ospite diretto o creator con %),
 *                GET /api/host/search-creators; il link è `${sito}/r/<slug>` (da dare ad altri)
 * - Calendario e prezzi per data (tabella `property_daily_pricing`, come il calendario
 *   host del sito):
 *   lettura   → GET  /api/properties/daily-pricing?propertyId=&from=&to= (pubblica); se la route
 *               non risponde, lettura diretta della tabella (SELECT pubblica)
 *   scrittura → POST /api/properties/daily-pricing (solo proprietario, il server scrive con il
 *               client admin). MAI scritture dirette su property_daily_pricing dal client.
 *   export    → feed iCal pubblico /api/calendar/ical/<id>.ics (date chiuse / riservate KOL&BED)
 * - Non esistono in produzione: `property_media`, bucket "properties", RPC *_property_media
 *   (moderazione foto = properties.media_approval_status) e upload video (HOST_VIDEO_UPLOAD_ENABLED
 *   = false sul sito). `property_availability` è in sola lettura (date, available, price_override).
 *   I metodi relativi restano per compatibilità ma non toccano il database.
 */

import * as ImageManipulator from 'expo-image-manipulator';
import { supabase } from './supabase';
import { ApiError, apiFetch, apiGet, apiPost, isApiError } from './api';
import { config } from '../constants/config';
import {
  OnboardingService,
  UPLOAD_FOLDERS,
  type CreatePropertyPayload,
} from './onboarding.service';
import type { Property } from '../types/property';

export type AvailabilityStatus = 'available' | 'occupied' | 'closed' | 'collab_available';

const MAX_PHOTOS = config.propertyMedia.maxPhotosPerProperty;
const MAX_VIDEOS_PER_MONTH = config.propertyMedia.maxVideosPerMonthPerProperty;
/** Lato lungo massimo delle foto caricate (limite corpo richiesta delle API del sito) */
const PHOTO_MAX_SIDE = 2000;

/** Messaggio per le funzioni che non esistono in produzione (video, property_media, ...) */
const FASE2_MESSAGE = 'Funzione non disponibile.';
/** Timeout della sincronizzazione iCal: il server scarica i calendari e salva una data alla volta */
const CALENDAR_SYNC_TIMEOUT_MS = 90000;

/**
 * Riga di `property_availability` vista dall'app. In produzione la tabella ha solo
 * `available` (boolean) e `price_override`: `status` è derivato (false → occupied).
 */
export interface PropertyAvailabilityRow {
  id: string;
  property_id: string;
  date: string;
  status: AvailabilityStatus;
  available?: boolean | null;
  price_override: number | null;
  created_at?: string;
  updated_at?: string;
}

/**
 * Stato di una data in `property_daily_pricing` (calendario host del sito):
 * available = aperta · closed = chiusa per tutti · kolbed = aperta solo per KOL&BED
 * (chiusa per gli ospiti; dall'app si può solo riaprire o chiudere).
 */
export type PropertyDailyPricingStatus = 'available' | 'closed' | 'kolbed';

/** Una data del calendario prezzi (solo le date con una riga: le altre sono aperte a prezzo base). */
export interface PropertyDailyPricingDay {
  date: string;
  status: PropertyDailyPricingStatus;
  /** Prezzo per quella notte in centesimi; null = prezzo base della struttura */
  price_cents: number | null;
}

/** Riga da salvare con POST /api/properties/daily-pricing (contratto della route del sito). */
export interface PropertyDailyPricingEntry {
  date: string;
  status: 'available' | 'closed';
  price_cents: number | null;
}

/** Codici di errore di saveDailyPricing pensati per la UI. */
export const DAILY_PRICING_NOT_ENABLED = 'not_enabled';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeDailyPricingRow(row: {
  date?: unknown;
  status?: unknown;
  price_cents?: unknown;
}): PropertyDailyPricingDay | null {
  if (typeof row?.date !== 'string') return null;
  const date = row.date.slice(0, 10);
  if (!ISO_DATE_RE.test(date)) return null;
  const rawStatus = String(row.status ?? '').trim().toLowerCase();
  const status: PropertyDailyPricingStatus =
    rawStatus === 'closed' ? 'closed' : rawStatus === 'kolbed' ? 'kolbed' : 'available';
  const cents = toNumberOrNull(row.price_cents);
  // Come computeStayTotal del sito: è un override solo se > 0
  return { date, status, price_cents: cents !== null && cents > 0 ? Math.round(cents) : null };
}

/**
 * Notti prenotate dalla risposta di daily-pricing?includeBookings=1: intervalli in `bookings`,
 * `bookedRanges` o `booked` ({ check_in, check_out } o { checkIn, checkOut }), check-out escluso.
 * Solo le notti tra from e to (inclusi).
 */
function bookedNightsFromResponse(res: Record<string, unknown>, from: string, to: string): string[] {
  const raw = Array.isArray(res.bookings)
    ? res.bookings
    : Array.isArray(res.bookedRanges)
      ? res.bookedRanges
      : Array.isArray(res.booked)
        ? res.booked
        : [];
  const nights = new Set<string>();
  for (const item of raw as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const checkIn = String(r.check_in ?? r.checkIn ?? r.from ?? r.start ?? '').slice(0, 10);
    const checkOut = String(r.check_out ?? r.checkOut ?? r.to ?? r.end ?? '').slice(0, 10);
    if (!ISO_DATE_RE.test(checkIn) || !ISO_DATE_RE.test(checkOut)) continue;
    const cursor = new Date(`${checkIn}T00:00:00Z`);
    const end = new Date(`${checkOut}T00:00:00Z`).getTime();
    for (let i = 0; cursor.getTime() < end && i < 400; i++) {
      const d = cursor.toISOString().slice(0, 10);
      if (d >= from && d <= to) nights.add(d);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }
  return [...nights].sort();
}

/** Media struttura in attesa di approvazione admin (tabella assente in produzione: Fase 2) */
export interface PropertyMediaRow {
  id: string;
  property_id: string;
  type: 'image' | 'video';
  url: string;
  status: 'pending' | 'approved' | 'rejected';
  uploaded_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  created_at: string;
}

/** Struttura intera o camere con spazi in comune (properties.structure_kind, lib/property-kind.ts del sito). */
export type StructureKind = 'entire' | 'rooms_shared';

/** Camera con i suoi posti letto (properties.rooms, come il form del sito: { name, beds, type }). */
export interface PropertyRoom {
  name: string;
  beds?: number;
  type?: string;
}

/**
 * Struttura con le colonne di produzione oltre ai campi legacy di `Property`
 * (riempiti da normalizeProperty).
 */
export type ProductionProperty = Property & {
  name?: string | null;
  property_type?: string | null;
  price_per_night?: number | null;
  media_approval_status?: string | null;
  location_data?: Record<string, unknown> | null;
  nearest_airport_iata?: string | null;
  pet_allowed?: boolean | null;
  pet_price?: number | null;
  cleaning_frequency_days?: number | null;
  rooms?: PropertyRoom[] | null;
  shared_zones?: string[] | null;
  structure_kind?: string | null;
  airbnb_ical_url?: string | null;
  booking_ical_url?: string | null;
};

/** Campi modificabili dall'app con POST /api/properties/update (gli altri restano invariati). */
export interface PropertyUpdateChanges {
  name?: string;
  description?: string | null;
  /** Enum del DB (apartment | house | b&b | hotel | villa | other) */
  property_type?: string;
  structure_kind?: StructureKind;
  /** Zone in comune (solo con rooms_shared: con 'entire' vengono svuotate, come il sito) */
  shared_zones?: string[];
  rooms?: PropertyRoom[];
  address?: string;
  city?: string;
  country?: string;
  /** Codice IATA di 3 lettere o null (il server salva null se non valido) */
  nearest_airport_iata?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /**
   * Campi da AGGIORNARE in location_data (street, street_number, city, region, postal_code,
   * country): si uniscono a quelli già salvati, riletti dal server al momento del salvataggio.
   * latitude/longitude di location_data seguono sempre le colonne inviate.
   */
  location_data?: Record<string, unknown>;
  price_per_night?: number;
  max_guests?: number;
  bedrooms?: number | null;
  bathrooms?: number | null;
  amenities?: string[];
  is_active?: boolean;
  pet_allowed?: boolean;
  pet_price?: number | null;
  cleaning_fee?: number | null;
  cleaning_frequency_days?: number | null;
  images?: string[];
}

/**
 * Payload di creazione dal wizard host: CreatePropertyPayload più i campi che
 * /api/properties/create accetta già (location_data, struttura, camere, animali, pulizie).
 */
export type HostCreatePropertyPayload = CreatePropertyPayload & {
  structure_kind?: StructureKind;
  shared_zones?: string[];
  rooms?: PropertyRoom[];
  pet_allowed?: boolean;
  pet_price?: number | null;
  cleaning_fee?: number | null;
  cleaning_frequency_days?: number | null;
  nearest_airport_iata?: string | null;
  location_data?: Record<string, unknown>;
};

/** Creator trovato da GET /api/host/search-creators (link referral). */
export interface ReferralCreator {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
}

/** Struttura intera / camere in comune: valore salvato, altrimenti dedotto dal tipo (resolveStructureKind del sito). */
export function resolveStructureKind(p: { structure_kind?: string | null; property_type?: string | null } | null | undefined): StructureKind {
  if (p?.structure_kind === 'entire' || p?.structure_kind === 'rooms_shared') return p.structure_kind;
  return p?.property_type === 'b&b' || p?.property_type === 'hotel' ? 'rooms_shared' : 'entire';
}

/**
 * "Via Roma 10" → { street: 'Via Roma', street_number: '10' }. Stessa regola del form del sito
 * (numeri come "23/A", "15 bis"); senza numero finale street_number è ''.
 */
export function parseStreetAddress(address: string | null | undefined): { street: string; street_number: string } {
  const value = String(address ?? '').trim();
  const match = value.match(/\s+(\d+[/-]?[A-Za-z]?(\s+(bis|ter|quater))?)$/i);
  if (!match || match.index === undefined) return { street: value, street_number: '' };
  return { street: value.substring(0, match.index).trim(), street_number: match[1].trim() };
}

/** Totale posti letto (somma di rooms[].beds). */
export function bedsFromRooms(rooms: readonly PropertyRoom[] | null | undefined): number {
  if (!Array.isArray(rooms)) return 0;
  return rooms.reduce((sum, room) => {
    const beds = toNumberOrNull(room?.beds);
    return sum + (beds !== null && beds > 0 ? Math.round(beds) : 0);
  }, 0);
}

/** Coordinate utilizzabili per la mappa (né null né 0,0). */
export function hasValidCoordinates(lat: unknown, lng: unknown): boolean {
  const la = toNumberOrNull(lat);
  const lo = toNumberOrNull(lng);
  return la !== null && lo !== null && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && !(la === 0 && lo === 0);
}

/**
 * Link iCal plausibile (vuoto = nessun link). Come il dialog del sito ma accetta anche gli URL
 * di Booking.com che contengono "ical" senza ".ics". Il server non valida gli URL.
 */
export function isLikelyIcalUrl(value: string | null | undefined): boolean {
  const v = String(value ?? '').trim();
  if (!v) return true;
  if (!/^https?:\/\//i.test(v)) return false;
  const lower = v.toLowerCase();
  return lower.includes('.ics') || lower.includes('ical');
}

/** Testo di ricerca sicuro per /api/host/search-creators (il server lo inserisce in un filtro .or()). */
export function sanitizeCreatorQuery(q: string): string {
  return q.replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Nome da mostrare: `name` (aggiornato dal sito) con fallback su `title`. */
export function propertyDisplayName(p: { name?: string | null; title?: string | null } | null | undefined): string {
  return (p?.name || p?.title || '').trim();
}

/** Riga `properties` di produzione → oggetto usato dalle schermate (campi legacy compresi). */
export function normalizeProperty(row: Record<string, unknown>): ProductionProperty {
  const r = row as Partial<ProductionProperty> & Record<string, unknown>;
  const price = toNumberOrNull(r.price_per_night) ?? toNumberOrNull(r.base_price_per_night) ?? 0;
  return {
    ...(row as object),
    title: propertyDisplayName(r),
    host_id: (r.owner_id as string) ?? '',
    type: (r.property_type ?? r.type ?? 'other') as Property['type'],
    base_price_per_night: price,
    price_per_night: toNumberOrNull(r.price_per_night),
    images: Array.isArray(r.images) ? (r.images as string[]) : [],
    amenities: Array.isArray(r.amenities) ? (r.amenities as string[]) : [],
  } as ProductionProperty;
}

/** Riduce la foto (lato lungo ≤ PHOTO_MAX_SIDE) e la converte in JPEG; in errore usa l'originale. */
async function preparePhoto(
  uri: string,
  size?: { width?: number | null; height?: number | null }
): Promise<{ uri: string; mimeType?: string | null; fileName?: string | null }> {
  try {
    const width = size?.width ?? 0;
    const height = size?.height ?? 0;
    const actions: ImageManipulator.Action[] = [];
    if (width > PHOTO_MAX_SIDE || height > PHOTO_MAX_SIDE) {
      actions.push({ resize: width >= height ? { width: PHOTO_MAX_SIDE } : { height: PHOTO_MAX_SIDE } });
    }
    const result = await ImageManipulator.manipulateAsync(uri, actions, {
      compress: 0.85,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return { uri: result.uri, mimeType: 'image/jpeg', fileName: 'photo.jpg' };
  } catch {
    return { uri };
  }
}

export class PropertiesService {
  /**
   * Crea una struttura con POST /api/properties/create (solo ruolo host; dopo l'onboarding
   * il sito richiede anche l'accesso dashboard). Errori: ApiError con il messaggio del server.
   */
  static async createProperty(payload: HostCreatePropertyPayload): Promise<ProductionProperty> {
    const created = await OnboardingService.createProperty(payload);
    return normalizeProperty(created as Record<string, unknown>);
  }

  /**
   * Aggiorna la struttura con POST /api/properties/update. La route sovrascrive anche i campi
   * non inviati (rooms, pet_allowed, cleaning_fee, coordinate, ...): si rilegge la riga e si
   * reinviano i valori correnti, applicando solo `changes`.
   */
  static async updateProperty(propertyId: string, changes: PropertyUpdateChanges): Promise<ProductionProperty> {
    const { data, error } = await supabase.from('properties').select('*').eq('id', propertyId).single();
    if (error || !data) throw error || new Error('Struttura non trovata');
    const row = data as Record<string, unknown>;

    if (changes.images && changes.images.length > MAX_PHOTOS) {
      throw new Error(`Puoi caricare al massimo ${MAX_PHOTOS} foto per struttura.`);
    }

    /** Valore di `changes` se presente (anche null), altrimenti quello salvato */
    const pick = <K extends keyof PropertyUpdateChanges>(key: K, saved: unknown): unknown =>
      changes[key] !== undefined ? changes[key] : saved;

    const savedKind =
      row.structure_kind === 'entire' || row.structure_kind === 'rooms_shared' ? (row.structure_kind as StructureKind) : null;
    const finalKind: StructureKind | null = changes.structure_kind ?? savedKind;
    const savedZones = Array.isArray(row.shared_zones) ? row.shared_zones : [];

    const payload: Record<string, unknown> = {
      propertyId,
      name: changes.name ?? row.name ?? row.title ?? '',
      description: pick('description', row.description ?? null),
      property_type: changes.property_type ?? row.property_type ?? 'other',
      address: changes.address ?? row.address ?? '',
      city: changes.city ?? row.city ?? '',
      country: changes.country ?? row.country ?? '',
      nearest_airport_iata: pick('nearest_airport_iata', row.nearest_airport_iata ?? null),
      latitude: pick('latitude', row.latitude ?? null),
      longitude: pick('longitude', row.longitude ?? null),
      price_per_night: changes.price_per_night ?? toNumberOrNull(row.price_per_night) ?? 0,
      max_guests: changes.max_guests ?? (Number(row.max_guests) || 1),
      bedrooms: pick('bedrooms', row.bedrooms ?? null),
      bathrooms: pick('bathrooms', row.bathrooms ?? null),
      amenities: changes.amenities ?? (Array.isArray(row.amenities) ? row.amenities : []),
      is_active: changes.is_active ?? (row.is_active === false ? false : true),
      video_url: row.video_url ?? null,
      pet_allowed: changes.pet_allowed ?? (row.pet_allowed === true),
      pet_price: pick('pet_price', row.pet_price ?? null),
      cleaning_fee: pick('cleaning_fee', row.cleaning_fee ?? null),
      cleaning_frequency_days: pick('cleaning_frequency_days', row.cleaning_frequency_days ?? null),
      rooms: changes.rooms ?? (Array.isArray(row.rooms) ? row.rooms : []),
      // Struttura intera → nessuna zona in comune (come il form del sito)
      shared_zones: finalKind === 'entire' ? [] : (changes.shared_zones ?? savedZones),
    };
    const savedLocation =
      row.location_data && typeof row.location_data === 'object' && !Array.isArray(row.location_data)
        ? (row.location_data as Record<string, unknown>)
        : null;
    if (changes.location_data) {
      const merged: Record<string, unknown> = { ...(savedLocation ?? {}), ...changes.location_data };
      if (payload.latitude != null && payload.longitude != null) {
        merged.latitude = payload.latitude;
        merged.longitude = payload.longitude;
      }
      payload.location_data = merged;
    } else if (savedLocation) {
      payload.location_data = savedLocation;
    }
    if (finalKind) payload.structure_kind = finalKind;
    // La route rifiuta (400) se mancano nome, indirizzo, città, paese o ospiti: meglio un
    // messaggio chiaro prima di caricare/riordinare le foto di una bozza incompleta.
    const missing = (['name', 'address', 'city', 'country'] as const).filter(
      (k) => !String(payload[k] ?? '').trim()
    );
    if (missing.length > 0 || !(Number(payload.max_guests) > 0)) {
      throw new Error('Completa nome, indirizzo, città, paese e numero di ospiti in "Modifica struttura" prima di continuare.');
    }
    // images solo se cambiate: altrimenti il server non tocca né le foto né l'approvazione
    if (changes.images !== undefined) payload.images = changes.images;

    await apiPost('/api/properties/update', payload);
    const updated = await this.getProperty(propertyId);
    return updated ?? normalizeProperty({ ...row, ...changes });
  }

  /**
   * Elimina la struttura (DELETE /api/properties/delete: il server verifica il proprietario
   * e rimuove prima prenotazioni, recensioni, disponibilità collegate).
   */
  static async deleteProperty(propertyId: string): Promise<void> {
    await apiFetch('/api/properties/delete', { method: 'DELETE', query: { id: propertyId } });
  }

  /**
   * Singola struttura per id (per vista condivisione / dettaglio)
   */
  static async getProperty(propertyId: string): Promise<ProductionProperty | null> {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .eq('id', propertyId)
      .single();
    if (error || !data) return null;
    return normalizeProperty(data as Record<string, unknown>);
  }

  /**
   * Strutture dell'host (owner_id = userId; host_id non esiste in produzione)
   */
  static async getPropertiesByHost(hostId: string): Promise<ProductionProperty[]> {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .eq('owner_id', hostId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return ((data || []) as Record<string, unknown>[]).map(normalizeProperty);
  }

  /**
   * Strutture attive dell'host (per calendario in richiesta collaborazione creator→host).
   */
  static async getActivePropertiesForHost(hostId: string): Promise<ProductionProperty[]> {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .eq('owner_id', hostId)
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return ((data || []) as Record<string, unknown>[]).map(normalizeProperty);
  }

  /**
   * Strutture visibili ai content creator (KOL&BED e Esplora).
   * Solo proprietà attive con almeno un'immagine.
   * Fase 2: il filtro per offer_type (tier creator) è ignorato perché la colonna non esiste
   * in produzione (la query fallirebbe); il parametro resta per compatibilità.
   */
  static async getPropertiesForCreators(_offerTypes?: string[]): Promise<ProductionProperty[]> {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (error) throw error;
    const list = ((data || []) as Record<string, unknown>[]).map(normalizeProperty);
    return list.filter((p) => Array.isArray(p.images) && p.images.length > 0);
  }

  /**
   * Carica una foto locale (URI di expo-image-picker) su Cloudinary tramite il sito.
   * Non tocca la struttura: l'URL va poi salvato con setPropertyImages / createProperty.
   */
  static async uploadPropertyPhoto(
    uri: string,
    file?: { width?: number | null; height?: number | null; mimeType?: string | null; fileName?: string | null }
  ): Promise<string> {
    const prepared = await preparePhoto(uri, file);
    return OnboardingService.uploadImage(prepared.uri, UPLOAD_FOLDERS.properties, {
      mimeType: prepared.mimeType ?? file?.mimeType,
      fileName: prepared.fileName ?? file?.fileName,
    });
  }

  /**
   * Sostituisce le foto della struttura (array di URL, la prima è la copertina). Max 50.
   * Con foto nuove il server rimette la struttura in attesa di approvazione admin.
   */
  static async setPropertyImages(propertyId: string, images: string[]): Promise<ProductionProperty> {
    if (images.length > MAX_PHOTOS) {
      throw new Error(`Puoi caricare al massimo ${MAX_PHOTOS} foto per struttura.`);
    }
    return this.updateProperty(propertyId, { images });
  }

  /**
   * Aggiorna le foto della struttura (alias di setPropertyImages, per compatibilità).
   */
  static async updatePropertyImages(propertyId: string, images: string[]) {
    return this.setPropertyImages(propertyId, images);
  }

  /**
   * Limite foto per struttura (50)
   */
  static get maxPhotosPerProperty() {
    return MAX_PHOTOS;
  }

  /**
   * Limite video per struttura al mese (5)
   */
  static get maxVideosPerMonthPerProperty() {
    return MAX_VIDEOS_PER_MONTH;
  }

  /**
   * Conta i video caricati per questa struttura nel mese corrente
   * (video_uploads non esiste in produzione: di norma 0).
   */
  static getVideoUploadsCountThisMonth(property: Property): number {
    const entries = property.video_uploads ?? [];
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    return entries.filter((e) => {
      const d = new Date(e.uploaded_at);
      return d.getFullYear() === y && d.getMonth() === m;
    }).length;
  }

  /**
   * Fase 2: upload video struttura. Sul sito HOST_VIDEO_UPLOAD_ENABLED = false e il bucket
   * "properties" / la tabella property_media non esistono: nessuna chiamata al database.
   */
  static async uploadPropertyVideo(
    _propertyId: string,
    _userId: string,
    _videoUri: string
  ): Promise<string> {
    throw new Error(FASE2_MESSAGE);
  }

  /**
   * Carica una foto e la aggiunge in fondo alle foto della struttura (Cloudinary + /update).
   * Restituisce l'URL caricato. `userId` e `base64` restano per compatibilità.
   */
  static async uploadPropertyImage(
    propertyId: string,
    _userId: string,
    imageUri: string,
    _base64?: string | null
  ): Promise<string> {
    const current = await this.getProperty(propertyId);
    if (!current) throw new Error('Struttura non trovata');
    const images = current.images ?? [];
    if (images.length >= MAX_PHOTOS) {
      throw new Error(`Puoi caricare al massimo ${MAX_PHOTOS} foto per struttura.`);
    }
    const url = await this.uploadPropertyPhoto(imageUri);
    await this.setPropertyImages(propertyId, [...images, url]);
    return url;
  }

  /**
   * Rimuove una foto dalla struttura (la toglie da properties.images tramite /update).
   */
  static async removePropertyImage(propertyId: string, imageUrl: string): Promise<ProductionProperty | null> {
    const current = await this.getProperty(propertyId);
    if (!current) throw new Error('Struttura non trovata');
    const images = current.images ?? [];
    const next = images.filter((url) => url !== imageUrl);
    if (next.length === images.length) return current;
    return this.setPropertyImages(propertyId, next);
  }

  /**
   * Imposta un'immagine come copertina (la sposta in prima posizione in properties.images).
   */
  static async setPropertyCoverImage(propertyId: string, imageUrl: string): Promise<ProductionProperty | null> {
    const current = await this.getProperty(propertyId);
    if (!current) throw new Error('Struttura non trovata');
    const images = current.images ?? [];
    const idx = images.indexOf(imageUrl);
    if (idx <= 0) return current;
    const next = [imageUrl, ...images.filter((_, i) => i !== idx)];
    return this.setPropertyImages(propertyId, next);
  }

  /**
   * Fase 2: property_media non esiste in produzione (nessuna chiamata al database).
   */
  static async deletePendingPropertyMedia(_mediaId: string): Promise<void> {
    throw new Error(FASE2_MESSAGE);
  }

  /**
   * Fase 2: property_media non esiste in produzione. Lo stato di moderazione delle foto è
   * properties.media_approval_status ('pending' | 'approved' | ...).
   */
  static async getPendingPropertyMedia(_propertyId: string): Promise<PropertyMediaRow[]> {
    return [];
  }

  /**
   * Fase 2: moderazione media dal pannello admin del sito (RPC assente in produzione).
   */
  static async getPendingPropertyMediaForAdmin(): Promise<PropertyMediaRow[]> {
    return [];
  }

  /**
   * Titoli strutture per una lista di id (per admin)
   */
  static async getPropertyTitles(propertyIds: string[]): Promise<Record<string, string>> {
    if (propertyIds.length === 0) return {};
    const { data, error } = await supabase
      .from('properties')
      .select('id, name, title')
      .in('id', propertyIds);
    if (error) throw error;
    const map: Record<string, string> = {};
    (data ?? []).forEach((p: { id: string; name: string | null; title: string | null }) => {
      map[p.id] = propertyDisplayName(p) || 'Struttura';
    });
    return map;
  }

  /**
   * RPC approve_property_media assente in produzione (moderazione dal pannello admin, /api/admin/*).
   */
  static async approvePropertyMedia(_mediaId: string, _reviewedBy?: string): Promise<void> {
    throw new Error(FASE2_MESSAGE);
  }

  /**
   * RPC reject_property_media assente in produzione (moderazione dal pannello admin, /api/admin/*).
   */
  static async rejectPropertyMedia(_mediaId: string, _reviewedBy?: string): Promise<void> {
    throw new Error(FASE2_MESSAGE);
  }

  /**
   * Disponibilità per un periodo (sola lettura, usata dal calendario della richiesta di
   * collaborazione). Unisce `property_availability` (available=false → occupied) e il
   * calendario host `property_daily_pricing` (gestito dall'app o dal sito con le stesse API):
   * closed → closed, kolbed → collab_available, price_cents → price_override (euro).
   * Lancia solo se falliscono entrambe le letture.
   */
  static async getAvailability(
    propertyId: string,
    startDate: string,
    endDate: string
  ): Promise<PropertyAvailabilityRow[]> {
    const [legacyRes, dailyRes] = await Promise.allSettled([
      supabase
        .from('property_availability')
        .select('id, property_id, date, available, price_override')
        .eq('property_id', propertyId)
        .gte('date', startDate)
        .lte('date', endDate)
        .order('date')
        .then(({ data, error }) => {
          if (error) throw error;
          return (data || []) as Array<{
            id: string;
            property_id: string;
            date: string;
            available: boolean | null;
            price_override: number | string | null;
          }>;
        }),
      this.getDailyPricing(propertyId, startDate, endDate),
    ]);
    if (legacyRes.status === 'rejected' && dailyRes.status === 'rejected') throw legacyRes.reason;

    const byDate = new Map<string, PropertyAvailabilityRow>();
    if (legacyRes.status === 'fulfilled') {
      for (const r of legacyRes.value) {
        byDate.set(r.date, {
          id: r.id,
          property_id: r.property_id,
          date: r.date,
          available: r.available,
          status: r.available === false ? 'occupied' : 'available',
          price_override: toNumberOrNull(r.price_override),
        });
      }
    }
    if (dailyRes.status === 'fulfilled') {
      for (const d of dailyRes.value) {
        const current = byDate.get(d.date);
        let status: AvailabilityStatus = current?.status ?? 'available';
        if (d.status === 'closed') status = 'closed';
        else if (d.status === 'kolbed' && status !== 'occupied') status = 'collab_available';
        byDate.set(d.date, {
          id: current?.id ?? `daily-${propertyId}-${d.date}`,
          property_id: propertyId,
          date: d.date,
          available: current?.available ?? null,
          status,
          price_override: d.price_cents != null ? d.price_cents / 100 : current?.price_override ?? null,
        });
      }
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  /**
   * Prezzi e stato per data del calendario host (from/to inclusi, YYYY-MM-DD).
   * Helper UNICO dell'app per il calendario prezzi (scheda struttura, prenotazione, calendario host).
   * GET /api/properties/daily-pricing (pubblica); se la route non è disponibile (non ancora
   * pubblicata, 503, rete) si legge la tabella pubblica property_daily_pricing.
   * Lo stato 'kolbed' resta tale: per gli ospiti vale come chiuso (vedi isClosedForGuests in
   * explore.service), l'host lo vede come data riservata KOL&BED.
   * Lancia solo se falliscono entrambe (o se `options.signal` viene annullato: AbortError).
   */
  static async getDailyPricing(
    propertyId: string,
    from: string,
    to: string,
    options: { signal?: AbortSignal } = {}
  ): Promise<PropertyDailyPricingDay[]> {
    const { signal } = options;
    try {
      const res = await apiGet<{ items?: unknown }>(
        '/api/properties/daily-pricing',
        { propertyId, from, to },
        { auth: false, signal }
      );
      if (Array.isArray(res?.items)) {
        return (res.items as Array<Record<string, unknown>>)
          .map((row) => normalizeDailyPricingRow(row))
          .filter((row): row is PropertyDailyPricingDay => row !== null)
          .sort((a, b) => a.date.localeCompare(b.date));
      }
    } catch (err) {
      // Annullata dal chiamante (schermata smontata): nessun ripiego sulla tabella
      if (signal?.aborted) throw err;
      if (isApiError(err) && err.status !== 0 && err.status !== 404 && err.status !== 503) {
        console.warn('[properties] daily-pricing API:', err.status, err.message);
      }
    }

    // Solo lettura (SELECT pubblica): le scritture passano SEMPRE dall'API
    let query = supabase
      .from('property_daily_pricing')
      .select('date, status, price_cents')
      .eq('property_id', propertyId)
      .gte('date', from)
      .lte('date', to)
      .order('date');
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query;
    if (error) throw error;
    return ((data || []) as Array<Record<string, unknown>>)
      .map((row) => normalizeDailyPricingRow(row))
      .filter((row): row is PropertyDailyPricingDay => row !== null);
  }

  /**
   * Calendario prezzi + notti già prenotate (richieste accettate in attesa di pagamento e
   * prenotazioni confermate): GET /api/properties/daily-pricing?includeBookings=1 (SPEC §5.2
   * punto 12). Le notti prenotate arrivano come intervalli [check_in, check_out) e vengono
   * espanse in date. Se la route non le fornisce (o non risponde) → solo il calendario, senza notti
   * prenotate: il server resta l'unica barriera (quote / request rifiutano le sovrapposizioni).
   */
  static async getDailyPricingWithBookings(
    propertyId: string,
    from: string,
    to: string,
    options: { signal?: AbortSignal } = {}
  ): Promise<{ days: PropertyDailyPricingDay[]; bookedNights: string[] }> {
    const { signal } = options;
    try {
      const res = await apiGet<Record<string, unknown> | null>(
        '/api/properties/daily-pricing',
        { propertyId, from, to, includeBookings: 1 },
        { signal }
      );
      if (res && Array.isArray(res.items)) {
        const days = (res.items as Array<Record<string, unknown>>)
          .map((row) => normalizeDailyPricingRow(row))
          .filter((row): row is PropertyDailyPricingDay => row !== null)
          .sort((a, b) => a.date.localeCompare(b.date));
        return { days, bookedNights: bookedNightsFromResponse(res, from, to) };
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
    const days = await this.getDailyPricing(propertyId, from, to, { signal });
    return { days, bookedNights: [] };
  }

  /**
   * Salva stato e prezzo di una o più date con POST /api/properties/daily-pricing
   * (solo il proprietario; il server scrive con il client admin). Ogni voce sostituisce la
   * riga di quella data: va inviato anche il valore che non cambia (stato o prezzo).
   * price_cents null = prezzo base. Errori: ApiError del server; con la funzione non ancora
   * attiva sul sito (503 not_enabled o route assente) ApiError con code DAILY_PRICING_NOT_ENABLED.
   */
  static async saveDailyPricing(propertyId: string, entries: PropertyDailyPricingEntry[]): Promise<void> {
    if (!propertyId || entries.length === 0) return;
    const clean = entries.map((e) => {
      if (!ISO_DATE_RE.test(e.date)) throw new Error(`Data non valida: ${e.date}`);
      const cents = e.price_cents;
      if (cents !== null && (!Number.isInteger(cents) || cents <= 0)) {
        throw new Error('Prezzo non valido.');
      }
      return { date: e.date, status: e.status === 'closed' ? 'closed' : 'available', price_cents: cents };
    });
    try {
      await apiPost('/api/properties/daily-pricing', { propertyId, entries: clean });
    } catch (err) {
      // Route non ancora pubblicata: 404 della piattaforma (pagina HTML, non il JSON della route)
      const routeMissing = isApiError(err) && err.status === 404 && !(err.data && typeof err.data === 'object');
      const notEnabled = isApiError(err) && err.status === 503 && (!err.code || err.code === 'not_enabled');
      if (isApiError(err) && (routeMissing || notEnabled)) {
        throw new ApiError(
          err.status,
          'Il salvataggio del calendario non è ancora attivo. Riprova più tardi.',
          DAILY_PRICING_NOT_ENABLED,
          err.data
        );
      }
      throw err;
    }
  }

  /**
   * Notti occupate da prenotazioni (pending / confirmed / completed) nel periodo, per il
   * calendario host: lettura diretta di `bookings` (RLS: visibili al proprietario).
   * Non lancia: in errore restituisce un insieme vuoto (il server resta l'unica barriera).
   */
  static async getBookedNights(propertyId: string, from: string, to: string): Promise<Set<string>> {
    const nights = new Set<string>();
    try {
      const { data, error } = await supabase
        .from('bookings')
        .select('check_in, check_out, status')
        .eq('property_id', propertyId)
        .in('status', ['pending', 'confirmed', 'completed'])
        .lte('check_in', to)
        .gte('check_out', from);
      if (error) throw error;
      for (const b of (data || []) as Array<{ check_in: string | null; check_out: string | null }>) {
        const checkIn = String(b.check_in ?? '').slice(0, 10);
        const checkOut = String(b.check_out ?? '').slice(0, 10);
        if (!ISO_DATE_RE.test(checkIn) || !ISO_DATE_RE.test(checkOut)) continue;
        // Una notte per ogni giorno tra check_in (incluso) e check_out (escluso), in UTC
        const cursor = new Date(`${checkIn}T00:00:00Z`);
        const end = new Date(`${checkOut}T00:00:00Z`).getTime();
        for (let i = 0; cursor.getTime() < end && i < 400; i++) {
          nights.add(cursor.toISOString().slice(0, 10));
          cursor.setUTCDate(cursor.getUTCDate() + 1);
        }
      }
    } catch (err) {
      console.warn('[properties] prenotazioni per il calendario non lette:', (err as Error)?.message);
    }
    return nights;
  }

  /**
   * Link del feed iCal della struttura (date chiuse e riservate KOL&BED come "Non disponibile"),
   * da importare su Airbnb / Booking.com: GET /api/calendar/ical/<id>.ics del sito.
   */
  static icalExportUrl(propertyId: string): string {
    return `${config.website.baseUrl}/api/calendar/ical/${encodeURIComponent(propertyId)}.ics`;
  }

  /**
   * Fase 2: property_availability è in sola lettura per i client in produzione
   * (nessun upsert dall'app). Il calendario host si salva con saveDailyPricing.
   */
  static async setAvailability(
    _propertyId: string,
    _dates: string[],
    _status: AvailabilityStatus,
    _priceOverride: number | null
  ): Promise<PropertyAvailabilityRow[]> {
    throw new Error(FASE2_MESSAGE);
  }

  /**
   * Salva gli URL iCal per Airbnb e Booking.com (PATCH /api/properties/[id]/calendar-sync;
   * colonne di produzione airbnb_ical_url / booking_ical_url).
   */
  static async updatePropertyCalendarSync(
    propertyId: string,
    sync: { airbnb_ical_import_url?: string | null; booking_ical_import_url?: string | null }
  ): Promise<void> {
    await apiFetch(`/api/properties/${encodeURIComponent(propertyId)}/calendar-sync`, {
      method: 'PATCH',
      body: {
        airbnb_ical_url: sync.airbnb_ical_import_url ?? null,
        booking_ical_url: sync.booking_ical_import_url ?? null,
      },
    });
  }

  /**
   * Importa ora le date occupate dai link iCal salvati (POST /api/calendar/sync/[id], solo
   * proprietario). Il server scarica i calendari di Airbnb / Booking.com e chiude quelle date
   * nel calendario Nomadiqe (non riapre le date che si liberano). Non lancia: in errore
   * { ok: false, error } con il messaggio del server (es. 400 "Nessun URL iCal configurato…").
   */
  static async triggerCalendarSync(propertyId: string): Promise<{ ok: boolean; blockedCount?: number; error?: string }> {
    try {
      const res = await apiPost<{ success?: boolean; blockedCount?: unknown }>(
        `/api/calendar/sync/${encodeURIComponent(propertyId)}`,
        undefined,
        { timeoutMs: CALENDAR_SYNC_TIMEOUT_MS }
      );
      const count = toNumberOrNull(res?.blockedCount);
      return { ok: true, blockedCount: count !== null && count > 0 ? Math.round(count) : 0 };
    } catch (err) {
      if (isApiError(err) && err.status === 0 && err.code === 'timeout') {
        return {
          ok: false,
          error: 'La sincronizzazione sta richiedendo più tempo del previsto. Riprova tra qualche minuto.',
        };
      }
      const msg = (err as { message?: unknown })?.message;
      return { ok: false, error: typeof msg === 'string' && msg.trim() ? msg.trim() : 'Sincronizzazione non riuscita.' };
    }
  }

  /**
   * Sposta il pin della struttura (POST /api/properties/update-location, solo proprietario):
   * aggiorna latitude/longitude e le coordinate in location_data.
   */
  static async updatePropertyLocation(propertyId: string, latitude: number, longitude: number): Promise<void> {
    if (!hasValidCoordinates(latitude, longitude)) throw new Error('Posizione non valida.');
    await apiPost('/api/properties/update-location', { propertyId, latitude, longitude });
  }

  /**
   * Crea un link da condividere per la struttura (POST /api/host/referral-links, solo host
   * proprietario): 'direct_guest' = link personale per un ospite, 'creator' = link referral con
   * la % del creator (minimo deciso dal server). Restituisce l'URL pubblico `${sito}/r/<slug>`.
   */
  static async createPropertyShareLink(input: {
    propertyId: string;
    kind: 'direct_guest' | 'creator';
    creatorId?: string;
    commissionPercent?: number;
  }): Promise<string> {
    const body: Record<string, unknown> = { kind: input.kind, property_id: input.propertyId, quantity: 1 };
    if (input.kind === 'creator') {
      body.creator_id = input.creatorId ?? null;
      body.commission_percent = input.commissionPercent ?? 0;
    }
    const res = await apiPost<{ links?: Array<{ slug?: unknown }> }>('/api/host/referral-links', body);
    const slug = res?.links?.[0]?.slug;
    if (typeof slug !== 'string' || !slug.trim()) throw new Error('Link non creato. Riprova.');
    return `${config.website.baseUrl}/r/${encodeURIComponent(slug.trim())}`;
  }

  /**
   * Creator per username o nome (GET /api/host/search-creators, riservata agli host).
   * Almeno 2 caratteri; i caratteri speciali dei filtri vengono tolti (sanitizeCreatorQuery).
   */
  static async searchReferralCreators(q: string, signal?: AbortSignal): Promise<ReferralCreator[]> {
    const query = sanitizeCreatorQuery(q);
    if (query.length < 2) return [];
    const res = await apiGet<{ creators?: unknown }>('/api/host/search-creators', { q: query }, { signal });
    const list = Array.isArray(res?.creators) ? (res.creators as Array<Record<string, unknown>>) : [];
    return list
      .filter((c) => typeof c?.id === 'string')
      .map((c) => ({
        id: c.id as string,
        username: typeof c.username === 'string' ? c.username : null,
        full_name: typeof c.full_name === 'string' ? c.full_name : null,
        avatar_url: typeof c.avatar_url === 'string' ? c.avatar_url : null,
      }));
  }
}
