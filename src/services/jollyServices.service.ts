/**
 * Jolly Services Service — gestione nativa dei servizi del jolly (porting di
 * app/dashboard/jolly/** e app/dashboard/manager/services/** del sito).
 *
 * Tutto passa dalle API del sito con il Bearer Supabase (services/api.ts): l'app non scrive
 * MAI direttamente manager_services / supplier_products (le pagine web lo fanno dal browser,
 * ma le policy aperte della migration 169 vanno chiuse in futuro).
 *
 *   GET    /api/jolly/services                         → servizi + pacchetti + stato approvazione
 *   GET    /api/jolly/services/[id]                    → dettaglio (esperienza, pacchetti, menu, shuttle)
 *   DELETE /api/jolly/services/[id]                    → elimina (solo proprietario)
 *   POST   /api/jolly/create-service                   → crea (tutti i tipi)
 *   POST   /api/jolly/update-service                   → modifica (campi presenti nel body)
 *   POST   /api/jolly/upload-service-photo             → foto (multipart "file") → { url }
 *   GET/POST/PATCH/DELETE /api/jolly/services/[id]/products[/productId] → catalogo prodotti
 *   GET    /api/service-requests/mine                  → richieste ricevute + completate per servizio
 *   GET    /api/jolly/inbox                            → prenotazioni servizi + collaborazioni
 *   GET    /api/jolly/bookings/[id]                    → dettaglio prenotazione pagata
 *   GET    /api/jolly/hosts-in-area?service_id=        → host nel raggio del servizio
 *   GET    /api/services/[id]/availability             → date occupate (pubblica; include le chiuse)
 *   GET/POST /api/services/[id]/blocked-dates          → date chiuse (GET pubblica)
 *   GET/POST /api/jolly/links, DELETE /api/jolly/links/[id], GET /api/jolly/search-creators
 *   GET    /api/profile/me + POST /api/stripe/check-onboarding | create-connect-account → pagamenti
 *
 * I link /j/<slug> sono link da condividere con altre persone (unica URL del sito usata qui).
 */

import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

import { apiFetch, apiGet, apiPost, isApiError } from './api';
import { supabase } from './supabase';
import { config } from '../constants/config';

// ──────────────────────────────────────────────────────────────────────────
// Costanti (stesse delle pagine del sito)
// ──────────────────────────────────────────────────────────────────────────

export const SERVICE_TYPES = [
  'cleaning',
  'property_management',
  'photography',
  'videography',
  'social_media',
  'maintenance',
  'concierge',
  'cooking',
  'driver',
  'translation',
  'supplier',
  'pharmacist',
  'experiences',
] as const;

export type JollyServiceType = (typeof SERVICE_TYPES)[number];

export const SERVICE_TYPE_LABELS: Record<string, string> = {
  cleaning: 'Pulizie',
  property_management: 'Gestione proprietà',
  photography: 'Fotografia',
  videography: 'Video',
  social_media: 'Social Media',
  maintenance: 'Manutenzione',
  concierge: 'Concierge',
  cooking: 'Ristorazione',
  driver: 'Shuttle Service',
  translation: 'Traduzione',
  supplier: 'Fornitore',
  pharmacist: 'Farmacista in zona',
  experiences: 'Esperienze (barca/quad)',
};

export function serviceTypeLabel(type: string | null | undefined): string {
  if (!type) return 'Servizio';
  return SERVICE_TYPE_LABELS[type] || type.replace(/_/g, ' ');
}

/** Tipi con prezzo orario / per servizio liberi (gli altri hanno prezzi dedicati). */
export const STANDARD_PRICE_TYPES = new Set<string>([
  'photography',
  'videography',
  'social_media',
  'maintenance',
  'concierge',
  'translation',
]);

/** Tipi con catalogo prodotti. */
export const CATALOG_TYPES = new Set<string>(['supplier', 'pharmacist']);

export type AvailabilityType = 'flexible' | 'seasonal' | 'full-time';

export const AVAILABILITY_OPTIONS: { value: AvailabilityType; label: string }[] = [
  { value: 'flexible', label: 'Flessibile' },
  { value: 'seasonal', label: 'Stagionale' },
  { value: 'full-time', label: 'Tempo pieno' },
];

/** Pulizie: prezzo fisso piattaforma (€35 minimo per 2 ore), non modificabile dal jolly. */
export const CLEANING_PLATFORM_MIN_EUR = 35;
export const CLEANING_MIN_HOURS = 2;
export const CLEANING_PRICE_PER_HOUR = CLEANING_PLATFORM_MIN_EUR / CLEANING_MIN_HOURS;

export const PROPERTY_MANAGEMENT_SKILLS = [
  'Gestione prenotazioni',
  'Pulizie e manutenzione',
  'Check-in/Check-out',
  'Comunicazione ospiti',
  'Marketing e promozione',
  'Contabilità e fatturazione',
  'Gestione emergenze',
  'Rapporti con fornitori',
  'Manutenzione preventiva',
  'Gestione recensioni',
] as const;

export const VEHICLE_TYPES = ['Auto', 'Furgone', 'Minivan', 'SUV', 'Motocicletta', 'Bicicletta'] as const;

export const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type DayKey = (typeof DAY_KEYS)[number];

export const DAY_LABELS: Record<DayKey, string> = {
  monday: 'Lunedì',
  tuesday: 'Martedì',
  wednesday: 'Mercoledì',
  thursday: 'Giovedì',
  friday: 'Venerdì',
  saturday: 'Sabato',
  sunday: 'Domenica',
};

/** Giorni shuttle: 1 = lunedì … 7 = domenica. */
export const WORK_DAY_SHORT = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'] as const;

export const MAX_GALLERY_PHOTOS = 20;
export const MAX_PACKAGE_PHOTOS = 6;

/** Link pubblico /j/<slug> da condividere (unico URL del sito usato dalla gestione servizi). */
export function shareLinkUrl(slug: string): string {
  return `${config.website.baseUrl}/j/${encodeURIComponent(slug)}`;
}

// ──────────────────────────────────────────────────────────────────────────
// Tipi
// ──────────────────────────────────────────────────────────────────────────

export interface OperatingHoursDay {
  open: string;
  close: string;
  closed: boolean;
}

export type OperatingHours = Partial<Record<DayKey, OperatingHoursDay>>;

export interface JollyServiceRow {
  id: string;
  service_type: string;
  title: string;
  description: string | null;
  price_per_hour: number | null;
  price_per_service: number | null;
  percentage_commission: number | null;
  is_active: boolean;
  availability_type: AvailabilityType;
  operating_cities: string[];
  operating_countries: string[];
  skills: string[];
  location_country: string | null;
  location_city: string | null;
  location_address: string | null;
  location_latitude: number | null;
  location_longitude: number | null;
  service_area_radius_km: number | null;
  operating_hours: OperatingHours | null;
  experience_years: number | null;
  delivery_areas: string | null;
  whatsapp_number: string | null;
  vehicle_type: string | null;
  cover_image_url: string | null;
  portfolio_images: string[];
  created_at: string;
}

export interface JollyPackageSummary {
  id: string;
  title: string;
  service_id: string;
  is_published: boolean;
}

export interface JollyServicesList {
  services: JollyServiceRow[];
  packages: JollyPackageSummary[];
  /** profiles.jolly_approval_status: 'pending' | 'rejected' | 'approved' | null */
  approvalStatus: string | null;
}

export interface PriceTier {
  guests: number;
  price: number;
}

export interface ExperiencePackage {
  id: string | null;
  title: string;
  description: string | null;
  package_type: 'standard' | 'custom';
  price: number;
  time_slots: string | null;
  max_participants: number | null;
  price_tiers: PriceTier[];
  photo_urls: string[];
  is_published: boolean;
  sort_order: number;
}

export interface ExperienceData {
  experience_subtype: 'boat' | 'quad';
  price_per_day: number | null;
  currency: string;
  available_time_slots: string | null;
}

export interface MenuItem {
  id?: string;
  name: string;
  description: string | null;
  image_url: string | null;
  price: number;
}

export interface MenuCategory {
  id?: string;
  name: string;
  items: MenuItem[];
}

export interface TimeSlot {
  start: string;
  end: string;
}

export interface ShuttleRoute {
  from: string;
  to: string;
}

export interface ShuttleOptions {
  work_time_slots: TimeSlot[];
  work_days: number[];
  routes: ShuttleRoute[];
  price_per_10_km: number | null;
  price_per_10_min_waiting: number | null;
  car_photo_url: string | null;
  driver_display_name: string | null;
  whatsapp_number: string | null;
  id_document_url: string | null;
  driver_license_url: string | null;
  terms_accepted_at: string | null;
  privacy_accepted_at: string | null;
  admin_review_status: string | null;
}

export interface JollyServiceDetail {
  service: JollyServiceRow;
  experience: ExperienceData | null;
  packages: ExperiencePackage[];
  menu_categories: MenuCategory[];
  shuttle: ShuttleOptions | null;
}

/** Payload per create-service / update-service (le chiavi assenti non vengono toccate in modifica). */
export type ServicePayload = Record<string, unknown>;

export interface PersonSummary {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

export interface JollyServiceRequest {
  id: string;
  host_id: string | null;
  service_id: string | null;
  description: string | null;
  requested_date: string | null;
  status: string;
  price: number | null;
  created_at: string;
  host: PersonSummary | null;
}

export interface JollyServiceRequestsResult {
  requests: JollyServiceRequest[];
  /** Richieste completate per servizio (service_id → numero) */
  completedCounts: Record<string, number>;
}

/** Prenotazione servizio (lib/jolly-bookings.ts → JollyBookingView del sito). */
export interface JollyInboxBooking {
  id: string;
  status: string;
  created_at: string;
  requested_start_date: string | null;
  requested_end_date: string | null;
  service_label: string;
  service_id: string | null;
  amount: number | null;
  currency: string;
  customer_name: string;
  customer_role: string | null;
  package_title: string | null;
  link_slug: string | null;
  payment_status: 'paid' | 'unpaid';
  transaction_id: string | null;
}

export interface JollyInboxCollaboration {
  id: string;
  status: string;
  direction: string | null;
  goal: string | null;
  created_at: string;
  current_step: number;
  counterpart_name: string;
  counterpart_role: string | null;
  viewer_role: 'initiator' | 'target';
}

export interface JollyInboxData {
  bookings: JollyInboxBooking[];
  collaborations: JollyInboxCollaboration[];
  stats: {
    bookings_total: number;
    bookings_paid: number;
    bookings_pending: number;
    collaborations_total: number;
    collaborations_pending: number;
  };
}

export interface JollyPaidBooking {
  id: string;
  amount: number | null;
  currency: string;
  created_at: string;
  service_label: string;
  booking_date: string | null;
  guests: string | null;
  link_slug: string | null;
  customer_name: string;
  customer_id: string | null;
}

export interface HostInArea {
  property_id: string;
  host_id: string;
  property_name: string;
  property_city: string;
  property_country: string;
  distance_km: number;
}

export interface BlockedDateEntry {
  date: string;
  /** null = chiusura di tutto il servizio */
  package_id: string | null;
}

export interface JollyLink {
  id: string;
  slug: string;
  link_type: 'share' | 'referral';
  service_id: string | null;
  package_id: string | null;
  creator_id: string | null;
  commission_percent: number | null;
  custom_price: number | null;
  custom_price_currency: string | null;
  click_count: number;
  booking_count: number;
  is_active: boolean;
  created_at: string;
  service: { id: string; title: string } | null;
  package: { id: string; title: string } | null;
  creator: PersonSummary | null;
}

export interface SupplierProduct {
  id: string;
  service_id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  price: number;
  quantity: number;
  delivery_time_days: number | null;
  minimum_order: number;
  is_active: boolean;
  publish_to_feed: boolean;
}

export interface ProductInput {
  name: string;
  price: number;
  description: string | null;
  quantity: number;
  delivery_time_days: number | null;
  minimum_order: number;
  image_url: string | null;
  publish_to_feed: boolean;
}

export interface PayoutStatus {
  hasAccount: boolean;
  onboardingComplete: boolean;
}

// ──────────────────────────────────────────────────────────────────────────
// Helper
// ──────────────────────────────────────────────────────────────────────────

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
}

function toNumber(value: unknown, fallback = 0): number {
  return toNumberOrNull(value) ?? fallback;
}

function toStr(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : [];
}

/** Numero digitato dall'utente ("12,50" o "12.50"); null se vuoto o non valido. */
export function parseDecimalInput(raw: string): number | null {
  const s = String(raw ?? '').trim().replace(',', '.');
  if (!s) return null;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/** Intero digitato dall'utente; null se vuoto o non valido. */
export function parseIntInput(raw: string): number | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (!/^\d+$/.test(s)) return null;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}

/** Numero → testo per i campi del form ("12.5" → "12,5"). */
export function numberToInput(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return String(value).replace('.', ',');
}

/** Listino per numero di persone (porting di lib/experience-price-tiers.ts). */
export function normalizePriceTiers(raw: unknown): PriceTier[] {
  if (!Array.isArray(raw)) return [];
  const byGuests = new Map<number, number>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { guests, price } = item as { guests?: unknown; price?: unknown };
    const g = Math.floor(Number(guests));
    const p = Number(typeof price === 'string' ? price.replace(',', '.') : price);
    if (!Number.isFinite(g) || g < 1 || g > 500) continue;
    if (!Number.isFinite(p) || p <= 0) continue;
    byGuests.set(g, Math.round(p * 100) / 100);
  }
  return Array.from(byGuests.entries())
    .map(([guests, price]) => ({ guests, price }))
    .sort((a, b) => a.guests - b.guests);
}

export function minTierPrice(tiers: PriceTier[]): number | null {
  return tiers.length ? Math.min(...tiers.map((t) => t.price)) : null;
}

/** Messaggio d'errore leggibile (come bookingErrorMessage). */
export function jollyErrorMessage(err: unknown, fallback: string): string {
  if (isApiError(err)) {
    if (err.status === 0) return 'Connessione assente o lenta. Riprova.';
    if (err.status === 401) return 'Sessione scaduta: esci e accedi di nuovo.';
    return err.message || fallback;
  }
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message || '') : '';
  return msg || fallback;
}

function toServiceRow(raw: Record<string, unknown>): JollyServiceRow {
  const availability = String(raw.availability_type ?? 'flexible');
  const hours = raw.operating_hours;
  return {
    id: String(raw.id),
    service_type: String(raw.service_type ?? ''),
    title: String(raw.title ?? '').trim() || 'Servizio',
    description: toStr(raw.description),
    price_per_hour: toNumberOrNull(raw.price_per_hour),
    price_per_service: toNumberOrNull(raw.price_per_service),
    percentage_commission: toNumberOrNull(raw.percentage_commission),
    is_active: raw.is_active !== false,
    availability_type: availability === 'seasonal' || availability === 'full-time' ? availability : 'flexible',
    operating_cities: toStringArray(raw.operating_cities),
    operating_countries: toStringArray(raw.operating_countries),
    skills: toStringArray(raw.skills),
    location_country: toStr(raw.location_country),
    location_city: toStr(raw.location_city),
    location_address: toStr(raw.location_address),
    location_latitude: toNumberOrNull(raw.location_latitude),
    location_longitude: toNumberOrNull(raw.location_longitude),
    service_area_radius_km: toNumberOrNull(raw.service_area_radius_km),
    operating_hours: hours && typeof hours === 'object' && !Array.isArray(hours) ? (hours as OperatingHours) : null,
    experience_years: toNumberOrNull(raw.experience_years),
    delivery_areas: toStr(raw.delivery_areas),
    whatsapp_number: toStr(raw.whatsapp_number),
    vehicle_type: toStr(raw.vehicle_type),
    cover_image_url: toStr(raw.cover_image_url),
    portfolio_images: toStringArray(raw.portfolio_images),
    created_at: String(raw.created_at ?? ''),
  };
}

function toPackage(raw: Record<string, unknown>, idx: number): ExperiencePackage {
  return {
    id: toStr(raw.id),
    title: String(raw.title ?? ''),
    description: toStr(raw.description),
    package_type: raw.package_type === 'custom' ? 'custom' : 'standard',
    price: toNumber(raw.price, 0),
    time_slots: toStr(raw.time_slots),
    max_participants: toNumberOrNull(raw.max_participants),
    price_tiers: normalizePriceTiers(raw.price_tiers),
    photo_urls: toStringArray(raw.photo_urls),
    is_published: raw.is_published !== false,
    sort_order: toNumber(raw.sort_order, idx),
  };
}

function toTimeSlots(raw: unknown): TimeSlot[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is { start: unknown; end: unknown } => !!s && typeof s === 'object')
    .map((s) => ({ start: String(s.start ?? ''), end: String(s.end ?? '') }))
    .filter((s) => s.start && s.end);
}

function toRoutes(raw: unknown): ShuttleRoute[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is { from: unknown; to: unknown } => !!r && typeof r === 'object')
    .map((r) => ({ from: String(r.from ?? ''), to: String(r.to ?? '') }))
    .filter((r) => r.from || r.to);
}

function toShuttle(raw: Record<string, unknown> | null | undefined): ShuttleOptions | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    work_time_slots: toTimeSlots(raw.work_time_slots),
    work_days: Array.isArray(raw.work_days)
      ? raw.work_days.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
      : [],
    routes: toRoutes(raw.routes),
    price_per_10_km: toNumberOrNull(raw.price_per_10_km),
    price_per_10_min_waiting: toNumberOrNull(raw.price_per_10_min_waiting),
    car_photo_url: toStr(raw.car_photo_url),
    driver_display_name: toStr(raw.driver_display_name),
    whatsapp_number: toStr(raw.whatsapp_number),
    id_document_url: toStr(raw.id_document_url),
    driver_license_url: toStr(raw.driver_license_url),
    terms_accepted_at: toStr(raw.terms_accepted_at),
    privacy_accepted_at: toStr(raw.privacy_accepted_at),
    admin_review_status: toStr(raw.admin_review_status),
  };
}

function toPerson(raw: unknown): PersonSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (!p.id) return null;
  return {
    id: String(p.id),
    full_name: toStr(p.full_name),
    username: toStr(p.username),
    avatar_url: toStr(p.avatar_url),
  };
}

function toProduct(raw: Record<string, unknown>): SupplierProduct {
  return {
    id: String(raw.id),
    service_id: String(raw.service_id ?? ''),
    name: String(raw.name ?? ''),
    description: toStr(raw.description),
    image_url: toStr(raw.image_url),
    price: toNumber(raw.price, 0),
    quantity: toNumber(raw.quantity, 0),
    delivery_time_days: toNumberOrNull(raw.delivery_time_days),
    minimum_order: toNumber(raw.minimum_order, 1),
    is_active: raw.is_active !== false,
    publish_to_feed: raw.publish_to_feed === true,
  };
}

/** Lato lungo massimo delle foto caricate (resta sotto il limite di ~4,5 MB per richiesta di Vercel). */
const UPLOAD_MAX_SIDE = 2048;

/**
 * Prepara la foto per l'upload (come ManagedImageGrid): lato lungo ≤ 2048 px e sempre JPEG.
 * Se la conversione fallisce usa il file scelto (già JPEG grazie alla modalità Compatible).
 */
async function prepareUploadFile(
  asset: ImagePicker.ImagePickerAsset
): Promise<{ uri: string; name: string; type: string }> {
  const name = `jolly-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
  try {
    const width = asset.width || 0;
    const height = asset.height || 0;
    const actions: ImageManipulator.Action[] = [];
    if (width > UPLOAD_MAX_SIDE || height > UPLOAD_MAX_SIDE) {
      actions.push({ resize: width >= height ? { width: UPLOAD_MAX_SIDE } : { height: UPLOAD_MAX_SIDE } });
    }
    const result = await ImageManipulator.manipulateAsync(asset.uri, actions, {
      compress: 0.82,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return { uri: result.uri, name, type: 'image/jpeg' };
  } catch {
    const mime = asset.mimeType || 'image/jpeg';
    const ext = (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    return { uri: asset.uri, name: asset.fileName || `jolly-${Date.now()}.${ext}`, type: mime };
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Service
// ──────────────────────────────────────────────────────────────────────────

export class JollyServicesService {
  // ── Servizi ──────────────────────────────────────────────────────────────

  static async listMyServices(): Promise<JollyServicesList> {
    const res = await apiGet<{
      services?: Record<string, unknown>[];
      packages?: Record<string, unknown>[];
      approvalStatus?: string | null;
    }>('/api/jolly/services');
    return {
      services: (res?.services || []).map(toServiceRow),
      packages: (res?.packages || [])
        .filter((p) => p && p.id && p.service_id)
        .map((p) => ({
          id: String(p.id),
          title: String(p.title ?? '').trim() || 'Pacchetto',
          service_id: String(p.service_id),
          is_published: p.is_published !== false,
        })),
      approvalStatus: toStr(res?.approvalStatus) ?? null,
    };
  }

  static async getService(serviceId: string): Promise<JollyServiceDetail> {
    const res = await apiGet<{
      service?: Record<string, unknown>;
      experience?: Record<string, unknown> | null;
      packages?: Record<string, unknown>[];
      menu_categories?: { id?: string; name?: string; items?: Record<string, unknown>[] }[];
      shuttle?: Record<string, unknown> | null;
    }>(`/api/jolly/services/${encodeURIComponent(serviceId)}`);
    if (!res?.service) throw new Error('Servizio non trovato');
    const exp = res.experience;
    return {
      service: toServiceRow(res.service),
      experience: exp
        ? {
            experience_subtype: exp.experience_subtype === 'quad' ? 'quad' : 'boat',
            price_per_day: toNumberOrNull(exp.price_per_day),
            currency: toStr(exp.currency) || 'EUR',
            available_time_slots: toStr(exp.available_time_slots),
          }
        : null,
      packages: (res.packages || []).map(toPackage),
      menu_categories: (res.menu_categories || []).map((c) => ({
        id: c.id ? String(c.id) : undefined,
        name: String(c.name ?? ''),
        items: (c.items || []).map((i) => ({
          id: i.id ? String(i.id) : undefined,
          name: String(i.name ?? ''),
          description: toStr(i.description),
          image_url: toStr(i.image_url),
          price: toNumber(i.price, 0),
        })),
      })),
      shuttle: toShuttle(res.shuttle),
    };
  }

  /** Crea il servizio; restituisce l'id. */
  static async createService(payload: ServicePayload): Promise<string> {
    const res = await apiPost<{ serviceId?: string }>('/api/jolly/create-service', payload);
    if (!res?.serviceId) throw new Error('Servizio non creato');
    return String(res.serviceId);
  }

  /** Aggiorna il servizio; restituisce l'eventuale avviso del server (migration mancanti). */
  static async updateService(serviceId: string, payload: ServicePayload): Promise<{ warning?: string }> {
    const res = await apiPost<{ success?: boolean; warning?: string }>('/api/jolly/update-service', {
      ...payload,
      serviceId,
    });
    return { warning: toStr(res?.warning) ?? undefined };
  }

  static async deleteService(serviceId: string): Promise<void> {
    await apiFetch(`/api/jolly/services/${encodeURIComponent(serviceId)}`, { method: 'DELETE' });
  }

  // ── Foto ─────────────────────────────────────────────────────────────────

  /**
   * Apre la galleria (formato compatibile JPEG su iOS). `limit` > 1 = selezione multipla.
   * Restituisce [] se l'utente annulla; lancia un errore se la galleria non si apre.
   */
  static async pickImages(limit = 1): Promise<ImagePicker.ImagePickerAsset[]> {
    const max = Math.max(1, Math.floor(limit));
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      allowsMultipleSelection: max > 1,
      selectionLimit: max > 1 ? max : 1,
      quality: 0.85,
      // iOS: esporta in un formato compatibile (JPEG) invece di restituire l'HEIC originale
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (result.canceled) return [];
    return result.assets.slice(0, max);
  }

  /** Carica una foto del servizio (POST /api/jolly/upload-service-photo) e restituisce l'URL pubblico. */
  static async uploadServicePhoto(asset: ImagePicker.ImagePickerAsset): Promise<string> {
    const file = await prepareUploadFile(asset);
    const form = new FormData();
    // React Native: file come { uri, name, type }
    form.append('file', file);
    const res = await apiPost<{ url?: string }>('/api/jolly/upload-service-photo', form, { timeoutMs: 60000 });
    if (!res?.url) throw new Error('Caricamento non riuscito');
    return String(res.url);
  }

  // ── Richieste, inbox, prenotazioni ──────────────────────────────────────

  static async getServiceRequests(): Promise<JollyServiceRequestsResult> {
    const res = await apiGet<{
      requests?: Record<string, unknown>[];
      completedCounts?: Record<string, unknown>;
    }>('/api/service-requests/mine');
    const requests: JollyServiceRequest[] = (res?.requests || []).map((r) => ({
      id: String(r.id),
      host_id: toStr(r.host_id),
      service_id: toStr(r.service_id),
      description: toStr(r.description),
      requested_date: toStr(r.requested_date),
      status: String(r.status ?? 'pending'),
      price: toNumberOrNull(r.price),
      created_at: String(r.created_at ?? ''),
      host: null,
    }));
    const completedCounts: Record<string, number> = {};
    Object.entries(res?.completedCounts || {}).forEach(([k, v]) => {
      completedCounts[k] = toNumber(v, 0);
    });
    // Nomi degli host: colonne pubbliche di profiles (come il sito)
    const hostIds = Array.from(new Set(requests.map((r) => r.host_id).filter((id): id is string => !!id)));
    if (hostIds.length > 0) {
      try {
        const { data } = await supabase.from('profiles').select('id, full_name, username, avatar_url').in('id', hostIds);
        const map: Record<string, PersonSummary> = {};
        (data || []).forEach((p) => {
          const person = toPerson(p);
          if (person) map[person.id] = person;
        });
        requests.forEach((r) => {
          r.host = r.host_id ? map[r.host_id] ?? null : null;
        });
      } catch {
        // nomi non disponibili: la lista resta valida
      }
    }
    return { requests, completedCounts };
  }

  static async getInbox(): Promise<JollyInboxData> {
    const res = await apiGet<{
      bookings?: Record<string, unknown>[];
      collaborations?: Record<string, unknown>[];
      stats?: Record<string, unknown>;
    }>('/api/jolly/inbox', { limit: 50 });
    const bookings: JollyInboxBooking[] = (res?.bookings || []).map((b) => ({
      id: String(b.id),
      status: String(b.status ?? ''),
      created_at: String(b.created_at ?? ''),
      requested_start_date: toStr(b.requested_start_date),
      requested_end_date: toStr(b.requested_end_date),
      service_label: String(b.service_label ?? '') || 'Servizio',
      service_id: toStr(b.service_id),
      amount: toNumberOrNull(b.amount),
      currency: toStr(b.currency) || 'EUR',
      customer_name: String(b.customer_name ?? '') || '—',
      customer_role: toStr(b.customer_role),
      package_title: toStr(b.package_title),
      link_slug: toStr(b.link_slug),
      payment_status: b.payment_status === 'paid' ? 'paid' : 'unpaid',
      transaction_id: toStr(b.transaction_id),
    }));
    const collaborations: JollyInboxCollaboration[] = (res?.collaborations || []).map((c) => ({
      id: String(c.id),
      status: String(c.status ?? ''),
      direction: toStr(c.direction),
      goal: toStr(c.goal),
      created_at: String(c.created_at ?? ''),
      current_step: toNumber(c.current_step, 1),
      counterpart_name: String(c.counterpart_name ?? '') || '—',
      counterpart_role: toStr(c.counterpart_role),
      viewer_role: c.viewer_role === 'initiator' ? 'initiator' : 'target',
    }));
    const s = res?.stats || {};
    return {
      bookings,
      collaborations,
      stats: {
        bookings_total: toNumber(s.bookings_total, bookings.length),
        bookings_paid: toNumber(s.bookings_paid, 0),
        bookings_pending: toNumber(s.bookings_pending, 0),
        collaborations_total: toNumber(s.collaborations_total, collaborations.length),
        collaborations_pending: toNumber(s.collaborations_pending, 0),
      },
    };
  }

  static async getPaidBooking(transactionId: string): Promise<JollyPaidBooking> {
    const res = await apiGet<{ booking?: Record<string, unknown> }>(
      `/api/jolly/bookings/${encodeURIComponent(transactionId)}`
    );
    const b = res?.booking;
    if (!b) throw new Error('Prenotazione non trovata');
    return {
      id: String(b.id),
      amount: toNumberOrNull(b.amount),
      currency: toStr(b.currency) || 'EUR',
      created_at: String(b.created_at ?? ''),
      service_label: String(b.service_label ?? '') || 'Servizio',
      booking_date: toStr(b.booking_date),
      guests: b.guests != null && b.guests !== '' ? String(b.guests) : null,
      link_slug: toStr(b.link_slug),
      customer_name: String(b.customer_name ?? '') || '—',
      customer_id: toStr(b.customer_id),
    };
  }

  static async getHostsInArea(serviceId: string): Promise<HostInArea[]> {
    const res = await apiGet<{ hosts?: Record<string, unknown>[] }>('/api/jolly/hosts-in-area', {
      service_id: serviceId,
    });
    return (res?.hosts || [])
      .filter((h) => h && h.host_id)
      .map((h) => ({
        property_id: String(h.property_id ?? ''),
        host_id: String(h.host_id),
        property_name: String(h.property_name ?? '') || 'Struttura',
        property_city: String(h.property_city ?? ''),
        property_country: String(h.property_country ?? ''),
        distance_km: toNumber(h.distance_km, 0),
      }));
  }

  // ── Disponibilità ───────────────────────────────────────────────────────

  /**
   * Date occupate del servizio (pubblica). Attenzione: il sito unisce qui anche le date chiuse,
   * quindi chi la usa deve togliere quelle di getBlockedDates. Servizio disattivato → 404 → [].
   */
  static async getAvailability(serviceId: string): Promise<string[]> {
    try {
      const res = await apiGet<{ bookedDates?: unknown }>(
        `/api/services/${encodeURIComponent(serviceId)}/availability`,
        undefined,
        { auth: false }
      );
      return toStringArray(res?.bookedDates).map((d) => d.slice(0, 10));
    } catch (err) {
      if (isApiError(err) && err.status === 404) return [];
      throw err;
    }
  }

  /** Date chiuse da oggi in poi, con il pacchetto (null = tutto il servizio). */
  static async getBlockedDates(serviceId: string): Promise<BlockedDateEntry[]> {
    const res = await apiGet<{ blockedDates?: unknown; entries?: unknown }>(
      `/api/services/${encodeURIComponent(serviceId)}/blocked-dates`,
      undefined,
      { auth: false }
    );
    if (Array.isArray(res?.entries)) {
      return (res.entries as Record<string, unknown>[])
        .filter((e) => e && typeof e.date === 'string')
        .map((e) => ({ date: String(e.date).slice(0, 10), package_id: toStr(e.package_id) }));
    }
    // Server senza "entries": tutte considerate chiusure del servizio
    return toStringArray(res?.blockedDates).map((d) => ({ date: d.slice(0, 10), package_id: null }));
  }

  static async setBlockedDate(serviceId: string, date: string, blocked: boolean, packageId?: string | null): Promise<void> {
    await apiPost(`/api/services/${encodeURIComponent(serviceId)}/blocked-dates`, {
      date,
      blocked,
      packageId: packageId || null,
    });
  }

  // ── Link tracciati ──────────────────────────────────────────────────────

  static async listLinks(): Promise<{ links: JollyLink[]; migrationMissing: boolean }> {
    const res = await apiGet<{ links?: Record<string, unknown>[]; migrationMissing?: boolean }>('/api/jolly/links');
    const links: JollyLink[] = (res?.links || []).map((l) => {
      const svc = l.service as Record<string, unknown> | null | undefined;
      const pkg = l.package as Record<string, unknown> | null | undefined;
      return {
        id: String(l.id),
        slug: String(l.slug ?? ''),
        link_type: l.link_type === 'referral' ? 'referral' : 'share',
        service_id: toStr(l.service_id),
        package_id: toStr(l.package_id),
        creator_id: toStr(l.creator_id),
        commission_percent: toNumberOrNull(l.commission_percent),
        custom_price: toNumberOrNull(l.custom_price),
        custom_price_currency: toStr(l.custom_price_currency),
        click_count: toNumber(l.click_count, 0),
        booking_count: toNumber(l.booking_count, 0),
        is_active: l.is_active !== false,
        created_at: String(l.created_at ?? ''),
        service: svc && svc.id ? { id: String(svc.id), title: String(svc.title ?? '') || 'Servizio' } : null,
        package: pkg && pkg.id ? { id: String(pkg.id), title: String(pkg.title ?? '') || 'Pacchetto' } : null,
        creator: toPerson(l.creator),
      };
    });
    return { links, migrationMissing: res?.migrationMissing === true };
  }

  static async createShareLink(input: {
    serviceId: string | null;
    packageId: string | null;
    customPrice: number | null;
  }): Promise<{ id: string; slug: string }> {
    const body: Record<string, unknown> = {
      serviceId: input.serviceId || null,
      packageId: input.packageId || null,
      linkType: 'share',
    };
    if (input.customPrice != null && input.serviceId) {
      body.customPrice = input.customPrice;
      body.customPriceCurrency = 'EUR';
    }
    const res = await apiPost<{ id?: string; slug?: string }>('/api/jolly/links', body);
    if (!res?.slug) throw new Error('Impossibile generare il link');
    return { id: String(res.id ?? ''), slug: String(res.slug) };
  }

  static async createReferralLink(input: {
    creatorId: string;
    serviceId: string | null;
    commissionPercent: number;
  }): Promise<{ id: string; slug: string }> {
    const res = await apiPost<{ id?: string; slug?: string }>('/api/jolly/links', {
      serviceId: input.serviceId || null,
      linkType: 'referral',
      creatorId: input.creatorId,
      commissionPercent: input.commissionPercent,
    });
    if (!res?.slug) throw new Error('Impossibile generare il link');
    return { id: String(res.id ?? ''), slug: String(res.slug) };
  }

  static async deleteLink(linkId: string): Promise<void> {
    await apiFetch(`/api/jolly/links/${encodeURIComponent(linkId)}`, { method: 'DELETE' });
  }

  static async searchCreators(q: string, signal?: AbortSignal): Promise<PersonSummary[]> {
    const res = await apiGet<{ creators?: unknown[] }>('/api/jolly/search-creators', { q: q.trim() }, { signal });
    return (res?.creators || []).map(toPerson).filter((p): p is PersonSummary => !!p);
  }

  // ── Catalogo prodotti ───────────────────────────────────────────────────

  static async listProducts(serviceId: string): Promise<SupplierProduct[]> {
    const res = await apiGet<{ products?: Record<string, unknown>[] }>(
      `/api/jolly/services/${encodeURIComponent(serviceId)}/products`
    );
    return (res?.products || []).map(toProduct);
  }

  static async createProduct(serviceId: string, input: ProductInput): Promise<SupplierProduct> {
    const res = await apiPost<{ product?: Record<string, unknown> }>(
      `/api/jolly/services/${encodeURIComponent(serviceId)}/products`,
      input
    );
    if (!res?.product) throw new Error('Prodotto non salvato');
    return toProduct(res.product);
  }

  static async updateProduct(
    serviceId: string,
    productId: string,
    patch: Partial<ProductInput> & { is_active?: boolean }
  ): Promise<SupplierProduct> {
    const res = await apiFetch<{ product?: Record<string, unknown> }>(
      `/api/jolly/services/${encodeURIComponent(serviceId)}/products/${encodeURIComponent(productId)}`,
      { method: 'PATCH', body: patch }
    );
    if (!res?.product) throw new Error('Prodotto non salvato');
    return toProduct(res.product);
  }

  static async deleteProduct(serviceId: string, productId: string): Promise<void> {
    await apiFetch(
      `/api/jolly/services/${encodeURIComponent(serviceId)}/products/${encodeURIComponent(productId)}`,
      { method: 'DELETE' }
    );
  }

  // ── Pagamenti (Stripe Connect) ──────────────────────────────────────────

  /** Stato dal proprio profilo (GET /api/profile/me, colonne non leggibili con la chiave pubblica). */
  static async getPayoutStatus(): Promise<PayoutStatus> {
    const res = await apiGet<{ stripe_account_id?: string | null; stripe_onboarding_complete?: boolean | null }>(
      '/api/profile/me'
    );
    return {
      hasAccount: !!res?.stripe_account_id,
      onboardingComplete: res?.stripe_onboarding_complete === true,
    };
  }

  /** Riverifica con Stripe dopo l'onboarding (aggiorna stripe_onboarding_complete sul profilo). */
  static async checkPayoutOnboarding(): Promise<boolean> {
    const res = await apiPost<{ stripeOnboardingComplete?: boolean }>('/api/stripe/check-onboarding', {});
    return res?.stripeOnboardingComplete === true;
  }

  /** Link di onboarding Stripe (pagina di Stripe, da aprire nel browser in-app). */
  static async createPayoutOnboardingLink(): Promise<string> {
    const res = await apiPost<{ url?: string }>('/api/stripe/create-connect-account', {});
    if (!res?.url) throw new Error('Link di configurazione non disponibile');
    return String(res.url);
  }
}

export default JollyServicesService;
