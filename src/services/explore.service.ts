/**
 * Explore Service - mappa Esplora e scheda struttura (lettura).
 *
 * Fonti (backend di produzione del sito):
 * - Elenco strutture: GET /api/properties/explore (pubblica, client admin lato server)
 *   → { properties: righe `properties` attive, todayPrices: { [propertyId]: € di oggi } }
 *   (app/api/properties/explore/route.ts del sito).
 * - Scheda: select su `properties` (RLS: strutture attive oppure proprie) con normalizeProperty.
 * - Prezzi/disponibilità per data: helper unico PropertiesService.getDailyPricing
 *   (GET /api/properties/daily-pricing con ripiego sulla tabella pubblica property_daily_pricing).
 *   Stati: 'available' | 'closed' | 'kolbed'; per gli ospiti 'closed' e 'kolbed' sono entrambi
 *   non prenotabili (isClosedForGuests). Se nessuna delle due fonti risponde si usa il prezzo
 *   base: la scheda non si rompe mai.
 *
 * Foto: come la pagina struttura del sito, quelle non ancora approvate dall'admin
 * (media_approval_status 'pending' / 'rejected') si mostrano solo al proprietario.
 * Gli URL Vercel Blob legacy passano dal proxy del sito (/api/media/legacy), come resolveMediaUrl.
 */

import { supabase } from './supabase';
import { apiGet } from './api';
import { config } from '../constants/config';
import {
  PropertiesService,
  normalizeProperty,
  propertyDisplayName,
  type ProductionProperty,
  type PropertyDailyPricingStatus,
} from './properties.service';

// ── Utilità ────────────────────────────────────────────────────────────────

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
}

/** Corregge il "Â·" (punto centrale salvato con encoding sbagliato), come normalizePropertyDisplayName del sito. */
export function normalizeDisplayName(name: string | null | undefined): string {
  return (name ?? '').replace(/Â·/g, '·').trim();
}

function isVercelBlobUrl(url: string): boolean {
  return url.toLowerCase().includes('vercel-storage.com');
}

/**
 * URL media da mostrare nell'app (porting di lib/media-url.ts → resolveMediaUrl):
 * Vercel Blob legacy → proxy del sito; path relativi → dominio del sito; altrimenti invariato.
 */
export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url || typeof url !== 'string') return '';
  const base = config.website.baseUrl;
  if (isVercelBlobUrl(url)) {
    let clean = url;
    try {
      const parsed = new URL(url);
      parsed.searchParams.delete('t');
      parsed.searchParams.delete('v');
      clean = parsed.toString();
    } catch {
      // URL non parsabile: si passa così com'è
    }
    return `${base}/api/media/legacy?url=${encodeURIComponent(clean)}`;
  }
  if (url.startsWith('/') && !url.startsWith('//')) return `${base}${url}`;
  return url;
}

/**
 * true se la data NON è prenotabile da un ospite: chiusa dall'host ('closed') oppure riservata
 * al programma KOL&BED ('kolbed', come l'export iCal del sito che le segna "Non disponibile").
 */
export function isClosedForGuests(status: string | null | undefined): boolean {
  const s = String(status ?? '').trim().toLowerCase();
  return s === 'closed' || s === 'kolbed';
}

/** Le foto della struttura sono visibili a chi guarda? (approvate, senza stato, oppure proprietario) */
export function canSeePropertyMedia(
  row: { media_approval_status?: string | null; owner_id?: string | null },
  viewerId?: string | null
): boolean {
  const status = row.media_approval_status;
  if (!status || status === 'approved') return true;
  return !!viewerId && !!row.owner_id && row.owner_id === viewerId;
}

/**
 * Foto della struttura da mostrare a chi guarda: [] se non ancora approvate (e non è il
 * proprietario), altrimenti gli URL validi passati da resolveMediaUrl.
 * Usata da Esplora, scheda struttura e prenotazioni.
 */
export function visiblePropertyImages(
  row: { images?: unknown; media_approval_status?: string | null; owner_id?: string | null },
  viewerId?: string | null
): string[] {
  if (!canSeePropertyMedia(row, viewerId)) return [];
  const list = Array.isArray(row.images) ? (row.images as unknown[]) : [];
  return list
    .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    .map(resolveMediaUrl)
    .filter(Boolean);
}

/** Prezzo in euro in formato italiano: €69, €72,50 */
export function formatEuro(value: number | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '€0';
  if (Number.isInteger(n)) return `€${n}`;
  return `€${n.toFixed(2).replace('.', ',')}`;
}

/** Data locale in formato YYYY-MM-DD (come "oggi" della route explore del sito). */
export function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Prossimi `count` giorni a partire da oggi (date locali YYYY-MM-DD). */
export function nextDays(count: number, from: Date = new Date()): string[] {
  const out: string[] = [];
  const cursor = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  for (let i = 0; i < count; i++) {
    out.push(toLocalIsoDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  apartment: 'Appartamento',
  house: 'Casa',
  villa: 'Villa',
  'b&b': 'B&B',
  hotel: 'Hotel',
  other: 'Altro',
};

/** Etichetta italiana del tipo (enum property_type del sito); null se sconosciuto. */
export function propertyTypeLabel(type?: string | null): string | null {
  if (!type) return null;
  return PROPERTY_TYPE_LABELS[type] ?? null;
}

/** Struttura intera o camere con spazi in comune (lib/property-kind.ts → resolveStructureKind). */
export function structureKindLabel(p: { structure_kind?: string | null; property_type?: string | null }): string {
  const kind =
    p.structure_kind === 'entire' || p.structure_kind === 'rooms_shared'
      ? p.structure_kind
      : p.property_type === 'b&b' || p.property_type === 'hotel'
        ? 'rooms_shared'
        : 'entire';
  return kind === 'entire' ? 'Struttura intera' : 'Camere con spazi in comune';
}

// ── Tipi ───────────────────────────────────────────────────────────────────

/** Struttura come serve alla mappa / lista di Esplora. */
export interface ExploreProperty {
  id: string;
  name: string;
  city: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  /** Prezzo base per notte (€) */
  pricePerNight: number;
  /** Prezzo di oggi dal calendario dell'host (€), se impostato */
  todayPrice: number | null;
  /** Foto visibili a chi guarda (già risolte) */
  images: string[];
  maxGuests: number | null;
  rating: number | null;
  reviewCount: number;
  propertyType: string | null;
  kindLabel: string;
  ownerId: string | null;
  /** Foto della struttura approvate dall'admin (media_approval_status = 'approved') */
  mediaApproved: boolean;
}

/**
 * Struttura mostrabile in Esplora (lista e mappa), per tutti, proprietario e admin compresi:
 * solo se approvata dall'admin (media_approval_status = 'approved') e con almeno una foto valida.
 * Stessa regola dei profili in KOL&BED (approvati e con foto).
 */
export function isExplorePropertyPublic(p: Pick<ExploreProperty, 'mediaApproved' | 'images'>): boolean {
  return p.mediaApproved && p.images.length > 0;
}

/** Scheda struttura: riga normalizzata + campi calcolati per la UI. */
export type PropertyDetail = ProductionProperty & {
  rating?: number | null;
  review_count?: number | null;
  /** Nome pulito da mostrare */
  displayName: string;
  /** Foto visibili a chi guarda (già risolte) */
  visibleImages: string[];
  /** true se ci sono foto nascoste perché in attesa di approvazione */
  mediaPending: boolean;
  /** Totale letti (somma di rooms[].beds), se noto */
  bedsCount: number | null;
};

export interface DailyPricingDay {
  date: string;
  /** 'closed' e 'kolbed' non sono prenotabili dagli ospiti (isClosedForGuests) */
  status: PropertyDailyPricingStatus;
  /** Prezzo override in centesimi (null = prezzo base) */
  priceCents: number | null;
}

export interface DailyPricingResult {
  /** Righe per data (solo le date con un'impostazione dell'host) */
  byDate: Record<string, DailyPricingDay>;
  /** false se né l'API né la tabella rispondono: si usa solo il prezzo base */
  available: boolean;
}

interface ExploreApiResponse {
  properties?: Record<string, unknown>[];
  todayPrices?: Record<string, number>;
}

// ── Servizio ───────────────────────────────────────────────────────────────

export class ExploreService {
  /**
   * Strutture attive per Esplora (GET /api/properties/explore): SOLO quelle approvate e con almeno
   * una foto (isExplorePropertyPublic), così lista, ricerca, conteggi e mappa coincidono.
   * Le strutture in attesa, rifiutate o senza foto non compaiono, nemmeno al proprietario.
   */
  static async getExploreProperties(viewerId?: string | null, signal?: AbortSignal): Promise<ExploreProperty[]> {
    const res = await apiGet<ExploreApiResponse>('/api/properties/explore', undefined, { auth: false, signal });
    const rows = Array.isArray(res?.properties) ? res.properties : [];
    const todayPrices = res?.todayPrices && typeof res.todayPrices === 'object' ? res.todayPrices : {};

    return rows
      .filter((r) => typeof r?.id === 'string')
      .map((r) => {
        const id = r.id as string;
        const lat = toNumberOrNull(r.latitude);
        const lng = toNumberOrNull(r.longitude);
        const validCoords =
          lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
        const today = toNumberOrNull(todayPrices[id]);
        const row = r as { media_approval_status?: string | null; owner_id?: string | null; images?: unknown };
        return {
          id,
          name: normalizeDisplayName(propertyDisplayName(r as { name?: string | null; title?: string | null })),
          city: String(r.city ?? '').trim(),
          country: String(r.country ?? '').trim(),
          latitude: validCoords ? lat : null,
          longitude: validCoords ? lng : null,
          pricePerNight: toNumberOrNull(r.price_per_night) ?? 0,
          todayPrice: today !== null && today > 0 ? today : null,
          images: visiblePropertyImages(row, viewerId),
          maxGuests: toNumberOrNull(r.max_guests),
          rating: toNumberOrNull(r.rating),
          reviewCount: toNumberOrNull(r.review_count) ?? 0,
          propertyType: typeof r.property_type === 'string' ? r.property_type : null,
          kindLabel: structureKindLabel(r as { structure_kind?: string | null; property_type?: string | null }),
          ownerId: typeof r.owner_id === 'string' ? r.owner_id : null,
          mediaApproved: String(row.media_approval_status ?? '').trim().toLowerCase() === 'approved',
        };
      })
      .filter(isExplorePropertyPublic);
  }

  /**
   * Scheda struttura. null se non esiste o non è visibile (disattivata e non propria).
   * Lancia in caso di errore di rete/server (per mostrare "Riprova").
   */
  static async getPropertyDetail(propertyId: string, viewerId?: string | null): Promise<PropertyDetail | null> {
    const { data, error } = await supabase.from('properties').select('*').eq('id', propertyId).maybeSingle();
    if (error) {
      // id non valido (non uuid) → come "non trovata"
      if (error.code === '22P02' || error.code === 'PGRST116') return null;
      throw error;
    }
    if (!data) return null;
    const row = data as Record<string, unknown>;
    const normalized = normalizeProperty(row);
    const images = visiblePropertyImages(row as { images?: unknown; media_approval_status?: string | null; owner_id?: string | null }, viewerId);
    const rawImages = Array.isArray(row.images) ? (row.images as unknown[]).filter(Boolean) : [];

    const rooms = Array.isArray(normalized.rooms) ? normalized.rooms : [];
    const bedsFromRooms = rooms.reduce((sum, room) => sum + (toNumberOrNull(room?.beds) ?? 0), 0);
    const bedsColumn = toNumberOrNull((row as { beds?: unknown }).beds);

    return {
      ...normalized,
      rating: toNumberOrNull(row.rating),
      review_count: toNumberOrNull(row.review_count),
      displayName: normalizeDisplayName(propertyDisplayName(normalized)),
      visibleImages: images,
      mediaPending: images.length === 0 && rawImages.length > 0,
      bedsCount: bedsFromRooms > 0 ? bedsFromRooms : bedsColumn && bedsColumn > 0 ? bedsColumn : null,
    };
  }

  /**
   * Prezzi e chiusure per data, in mappa per data (PropertiesService.getDailyPricing: API del sito
   * con ripiego sulla tabella pubblica). Non lancia mai, tranne AbortError se `signal` viene
   * annullato: se nessuna fonte risponde restituisce { available: false } e si usa il prezzo base.
   */
  static async getDailyPricing(
    propertyId: string,
    from: string,
    to: string,
    signal?: AbortSignal
  ): Promise<DailyPricingResult> {
    try {
      const days = await PropertiesService.getDailyPricing(propertyId, from, to, { signal });
      const byDate: Record<string, DailyPricingDay> = {};
      for (const d of days) {
        byDate[d.date] = { date: d.date, status: d.status, priceCents: d.price_cents };
      }
      return { byDate, available: true };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn('[ExploreService] calendario prezzi non disponibile:', (err as Error)?.message);
      return { byDate: {}, available: false };
    }
  }

  /** Link pubblico della struttura sul sito (condivisione). */
  static propertyShareUrl(propertyId: string): string {
    return `${config.website.baseUrl}/properties/${encodeURIComponent(propertyId)}`;
  }
}
