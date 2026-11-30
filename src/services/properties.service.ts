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
 * - Scritture SOLO tramite API del sito (Bearer Supabase, services/api.ts):
 *   creazione  → POST /api/properties/create (OnboardingService.createProperty)
 *   modifica   → POST /api/properties/update (invia TUTTI i campi correnti: la route
 *                azzera quelli non inviati, es. rooms, pet_allowed, cleaning_fee)
 *   eliminazione → DELETE /api/properties/delete?id=
 *   foto       → upload Cloudinary (OnboardingService.uploadImage) + `images` via /update
 *                (il server rimette media_approval_status = 'pending' → moderazione admin)
 *   link iCal  → PATCH /api/properties/[id]/calendar-sync
 * - Calendario e prezzi per data (Fase 2, tabella `property_daily_pricing`, come il calendario
 *   host del sito):
 *   lettura   → GET  /api/properties/daily-pricing?propertyId=&from=&to= (pubblica); se la route
 *               non risponde, lettura diretta della tabella (SELECT pubblica)
 *   scrittura → POST /api/properties/daily-pricing (solo proprietario, il server scrive con il
 *               client admin). MAI scritture dirette su property_daily_pricing dal client.
 *   export    → feed iCal pubblico /api/calendar/ical/<id>.ics (date chiuse / riservate KOL&BED)
 * - Fase 2: `property_media`, bucket "properties", RPC *_property_media e l'edge function
 *   sync-property-calendar non esistono (o non sono verificate) in produzione;
 *   `property_availability` è in sola lettura (colonne: date, available, price_override).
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

/** Messaggio per le funzioni non ancora disponibili nell'app (Fase 2) */
const FASE2_MESSAGE = 'Funzione non ancora disponibile nell\'app: gestiscila dal sito Nomadiqe.';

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
  rooms?: Array<{ name: string; beds?: number; type?: string }> | null;
  shared_zones?: string[] | null;
  structure_kind?: string | null;
  airbnb_ical_url?: string | null;
  booking_ical_url?: string | null;
};

/** Campi modificabili dall'app con POST /api/properties/update (gli altri restano invariati). */
export interface PropertyUpdateChanges {
  name?: string;
  description?: string | null;
  address?: string;
  city?: string;
  country?: string;
  price_per_night?: number;
  max_guests?: number;
  bedrooms?: number | null;
  bathrooms?: number | null;
  amenities?: string[];
  is_active?: boolean;
  images?: string[];
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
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
  static async createProperty(payload: CreatePropertyPayload): Promise<ProductionProperty> {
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

    const payload: Record<string, unknown> = {
      propertyId,
      name: changes.name ?? row.name ?? row.title ?? '',
      description: changes.description !== undefined ? changes.description : (row.description ?? null),
      property_type: row.property_type ?? 'other',
      address: changes.address ?? row.address ?? '',
      city: changes.city ?? row.city ?? '',
      country: changes.country ?? row.country ?? '',
      nearest_airport_iata: row.nearest_airport_iata ?? null,
      latitude: row.latitude ?? null,
      longitude: row.longitude ?? null,
      price_per_night: changes.price_per_night ?? toNumberOrNull(row.price_per_night) ?? 0,
      max_guests: changes.max_guests ?? (Number(row.max_guests) || 1),
      bedrooms: changes.bedrooms !== undefined ? changes.bedrooms : (row.bedrooms ?? null),
      bathrooms: changes.bathrooms !== undefined ? changes.bathrooms : (row.bathrooms ?? null),
      amenities: changes.amenities ?? (Array.isArray(row.amenities) ? row.amenities : []),
      is_active: changes.is_active ?? (row.is_active === false ? false : true),
      video_url: row.video_url ?? null,
      pet_allowed: row.pet_allowed ?? false,
      pet_price: row.pet_price ?? null,
      cleaning_fee: row.cleaning_fee ?? null,
      cleaning_frequency_days: row.cleaning_frequency_days ?? null,
      rooms: Array.isArray(row.rooms) ? row.rooms : [],
      shared_zones: Array.isArray(row.shared_zones) ? row.shared_zones : [],
    };
    if (row.location_data && typeof row.location_data === 'object') payload.location_data = row.location_data;
    if (row.structure_kind === 'entire' || row.structure_kind === 'rooms_shared') {
      payload.structure_kind = row.structure_kind;
    }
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
   * Fase 2: RPC approve_property_media assente in produzione (si modera dal sito).
   */
  static async approvePropertyMedia(_mediaId: string, _reviewedBy?: string): Promise<void> {
    throw new Error(FASE2_MESSAGE);
  }

  /**
   * Fase 2: RPC reject_property_media assente in produzione (si modera dal sito).
   */
  static async rejectPropertyMedia(_mediaId: string, _reviewedBy?: string): Promise<void> {
    throw new Error(FASE2_MESSAGE);
  }

  /**
   * Disponibilità per un periodo (sola lettura, usata dal calendario della richiesta di
   * collaborazione). Unisce `property_availability` (available=false → occupied) e il
   * calendario host `property_daily_pricing` che l'host gestisce dal sito o dall'app:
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
          'Il salvataggio del calendario dall\'app non è ancora attivo. Riprova più tardi o usa il sito Nomadiqe.',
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
   * Fase 2: l'edge function sync-property-calendar non è verificata in produzione:
   * nessuna chiamata, la sincronizzazione si avvia dal sito.
   */
  static async triggerCalendarSync(_propertyId: string): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: FASE2_MESSAGE };
  }

  /** Pagina di gestione della struttura sul sito (foto, video, calendario, iCal). */
  static websiteManageUrl(propertyId?: string | null): string {
    const base = config.website.baseUrl;
    return propertyId ? `${base}/properties/${encodeURIComponent(propertyId)}/manage` : `${base}/dashboard/host`;
  }
}
