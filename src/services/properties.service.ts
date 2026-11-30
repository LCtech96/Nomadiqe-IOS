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
 * - Fase 2: `property_media`, bucket "properties", RPC *_property_media e l'edge function
 *   sync-property-calendar non esistono (o non sono verificate) in produzione;
 *   `property_availability` è in sola lettura (colonne: date, available, price_override).
 *   I metodi relativi restano per compatibilità ma non toccano il database.
 */

import * as ImageManipulator from 'expo-image-manipulator';
import { supabase } from './supabase';
import { apiFetch, apiPost } from './api';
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
   * Disponibilità per un periodo (sola lettura). `status` è derivato da `available`.
   */
  static async getAvailability(
    propertyId: string,
    startDate: string,
    endDate: string
  ): Promise<PropertyAvailabilityRow[]> {
    const { data, error } = await supabase
      .from('property_availability')
      .select('id, property_id, date, available, price_override')
      .eq('property_id', propertyId)
      .gte('date', startDate)
      .lte('date', endDate)
      .order('date');

    if (error) throw error;
    return ((data || []) as Array<{
      id: string;
      property_id: string;
      date: string;
      available: boolean | null;
      price_override: number | string | null;
    }>).map((r) => ({
      id: r.id,
      property_id: r.property_id,
      date: r.date,
      available: r.available,
      status: r.available === false ? 'occupied' : 'available',
      price_override: toNumberOrNull(r.price_override),
    }));
  }

  /**
   * Fase 2: property_availability è in sola lettura per i client in produzione
   * (nessun upsert dall'app): calendario e prezzi per data si gestiscono dal sito.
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
