/**
 * Bookings Service
 * Prenotazioni di strutture (viaggiatore e host) + dati in sola lettura della dashboard jolly.
 *
 * Fase 2 (backend di produzione, stesse API del sito con il Bearer Supabase, vedi services/api.ts):
 * - Prezzi/disponibilità per data: GET /api/properties/daily-pricing (pubblica).
 *   Se la route non è ancora pubblicata si legge `property_daily_pricing` (SELECT pubblica)
 *   con la stessa logica di lib/property-pricing.ts del sito (computeStayTotal):
 *   una notte per ogni giorno tra check-in (incluso) e check-out (escluso);
 *   price_cents > 0 → prezzo di quella notte, altrimenti prezzo base della struttura.
 *   status 'closed' / 'kolbed' → notte non prenotabile (come l'export iCal del sito).
 * - Tipo di prenotazione: profilo dell'host `booking_type` ('request' → richiesta, altrimenti immediata),
 *   come app/properties/[id]/page.tsx del sito.
 * - Richiesta: POST /api/messages { receiverId, content, bookingRequestData } + POST /api/booking/notify-request.
 * - Immediata: POST /api/booking/guest-checkout → { url } (Stripe Checkout, aperto nel browser di sistema).
 *   Il webhook salva il pagamento in pending_guest_bookings; POST /api/booking/link-guest lo collega
 *   all'account (stessa email verificata usata nel checkout).
 * - Host: GET /api/messages?view=booking-requests + POST /api/bookings/accept | /api/bookings/reject.
 * - Elenchi: select su `bookings` (RLS: viaggiatore o proprietario della struttura).
 *   Colonne verificate in produzione: id, property_id, traveler_id, check_in, check_out, guests,
 *   total_price, status, commission_percentage, creator_id, booking_request_message_id.
 * - Jolly: GET /api/jolly/inbox e GET /api/service-requests/mine (sola lettura).
 */

import { supabase } from './supabase';
import { apiGet, apiPost, isApiError } from './api';
import { config } from '../constants/config';

// ──────────────────────────────────────────────────────────────────────────
// Tipi
// ──────────────────────────────────────────────────────────────────────────

/** Stati di `bookings.status` (enum booking_status). */
export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed';

/** Tipo di prenotazione dell'host (profiles.booking_type). */
export type HostBookingType = 'immediate' | 'request';

export interface DailyPriceItem {
  date: string;
  status: string;
  price_cents: number | null;
}

/** Struttura essenziale collegata a una prenotazione (null se non leggibile, es. disattivata). */
export interface BookingProperty {
  id: string;
  name: string;
  images: string[];
  city: string | null;
  country: string | null;
  owner_id: string | null;
}

/** Profilo pubblico essenziale (colonne leggibili con la anon key). */
export interface BookingPerson {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

export interface Booking {
  id: string;
  property_id: string;
  traveler_id: string | null;
  check_in: string;
  check_out: string;
  guests: number;
  total_price: number;
  status: BookingStatus | string;
  booking_request_message_id: string | null;
  property: BookingProperty | null;
  /** Solo nelle liste host / dettaglio: chi ha prenotato */
  traveler?: BookingPerson | null;
}

/** Dati di una richiesta di prenotazione (messages.booking_request_data, stesso formato del sito). */
export interface BookingRequestData {
  property_id: string;
  property_name?: string;
  check_in: string;
  check_out: string;
  guests: number;
  total_price: number;
  nights?: number;
}

export type BookingRequestStatus = 'pending' | 'accepted' | 'rejected';

export interface BookingRequestMessage {
  id: string;
  sender_id: string | null;
  receiver_id: string | null;
  created_at: string;
  status: BookingRequestStatus;
  data: BookingRequestData;
  /** Ospite (richieste ricevute) */
  sender?: { full_name?: string | null; username?: string | null; avatar_url?: string | null } | null;
  /** Host (richieste inviate) */
  receiver?: { id?: string; full_name?: string | null; username?: string | null; avatar_url?: string | null } | null;
}

/** Host della struttura: campi che decidono come si prenota. */
export interface BookingHost extends BookingPerson {
  booking_type: HostBookingType;
  profile_hidden: boolean;
}

export interface StayNight {
  date: string;
  priceCents: number;
  override: boolean;
}

export interface StayQuote {
  nights: StayNight[];
  totalCents: number;
  hasOverrides: boolean;
}

export type AcceptResult = { paymentFlow: 'stripe' | 'manual' };

/** Prenotazione servizio jolly (lib/jolly-bookings.ts → JollyBookingView). */
export interface JollyBookingView {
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
  payment_status: 'paid' | 'unpaid';
}

/** Collaborazione B2B del jolly (lib/jolly-bookings.ts → JollyCollaborationView). */
export interface JollyCollaborationView {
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

export interface JollyInbox {
  bookings: JollyBookingView[];
  collaborations: JollyCollaborationView[];
  stats: {
    bookings_total: number;
    bookings_paid: number;
    bookings_pending: number;
    collaborations_total: number;
    collaborations_pending: number;
  };
}

/** Esito di /api/jolly/inbox: 'unavailable' se la route non accetta il login dell'app (401/403). */
export type JollyInboxResult = { status: 'ok'; inbox: JollyInbox } | { status: 'unavailable'; message: string };

export interface ServiceRequest {
  id: string;
  host_id: string | null;
  service_id: string | null;
  description: string | null;
  requested_date: string | null;
  status: string;
  price: number | null;
  created_at: string;
  host?: BookingPerson | null;
}

// ──────────────────────────────────────────────────────────────────────────
// Costanti e helper date (YYYY-MM-DD, calcoli in UTC come lib/property-pricing.ts)
// ──────────────────────────────────────────────────────────────────────────

/** Versione dei termini inviata dal sito al checkout (terms_version). */
export const BOOKING_TERMS_VERSION = '1.0';

/** Pagine legali del sito mostrate prima di prenotare. */
export const BOOKING_LEGAL_URLS = {
  terms: `${config.website.baseUrl}/legal/terms`,
  cancellation: `${config.website.baseUrl}/legal/cancellation`,
} as const;

/** Notti non prenotabili (stati del calendario host). */
const BLOCKED_STATUSES = new Set(['closed', 'kolbed']);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const BOOKING_COLUMNS =
  'id, property_id, traveler_id, check_in, check_out, guests, total_price, status, booking_request_message_id';

const PROPERTY_JOIN = 'property:properties(id, name, title, images, city, country, owner_id)';

const PERSON_COLUMNS = 'id, full_name, username, avatar_url';

/** Data locale di oggi in formato YYYY-MM-DD. */
export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Aggiunge giorni a una data YYYY-MM-DD restando in UTC. */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/** Notti tra check-in (incluso) e check-out (escluso). */
export function countNights(checkInIso: string, checkOutIso: string): number {
  if (!DATE_RE.test(checkInIso) || !DATE_RE.test(checkOutIso)) return 0;
  const toMs = (iso: string) =>
    Date.UTC(parseInt(iso.slice(0, 4), 10), parseInt(iso.slice(5, 7), 10) - 1, parseInt(iso.slice(8, 10), 10));
  return Math.max(0, Math.round((toMs(checkOutIso) - toMs(checkInIso)) / 86400000));
}

/** Elenco delle notti da pagare: [check-in, ..., check-out - 1]. */
export function stayNightDates(checkInIso: string, checkOutIso: string): string[] {
  const n = countNights(checkInIso, checkOutIso);
  const out: string[] = [];
  let cursor = checkInIso;
  for (let i = 0; i < n; i++) {
    out.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }
  return out;
}

const MONTHS_SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

/** "12 gen 2027" da una data YYYY-MM-DD (senza conversioni di fuso). */
export function formatDateIt(iso: string | null | undefined): string {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  if (!DATE_RE.test(s)) return String(iso);
  const [y, m, d] = s.split('-').map((n) => parseInt(n, 10));
  return `${d} ${MONTHS_SHORT[m - 1] ?? ''} ${y}`;
}

/** Importo in euro con due decimali ("€ 120,00"). */
export function formatEuro(amount: number | null | undefined): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  try {
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(n);
  } catch {
    return `€${n.toFixed(2)}`;
  }
}

/** true se la notte è chiusa dall'host (non prenotabile). */
export function isBlockedStatus(status: string | null | undefined): boolean {
  return BLOCKED_STATUSES.has(String(status ?? '').toLowerCase());
}

/**
 * Preventivo del soggiorno (stessa logica di computeStayTotal del sito):
 * per ogni notte price_cents > 0 dal calendario dell'host, altrimenti il prezzo base.
 */
export function computeStayQuote(
  checkInIso: string,
  checkOutIso: string,
  basePricePerNightEur: number,
  pricingByDate: Record<string, DailyPriceItem>
): StayQuote {
  const baseCents = Math.round((Number(basePricePerNightEur) || 0) * 100);
  const nights = stayNightDates(checkInIso, checkOutIso).map((date) => {
    const pc = pricingByDate[date]?.price_cents;
    if (typeof pc === 'number' && pc > 0) return { date, priceCents: pc, override: true };
    return { date, priceCents: baseCents, override: false };
  });
  return {
    nights,
    totalCents: nights.reduce((sum, n) => sum + n.priceCents, 0),
    hasOverrides: nights.some((n) => n.override),
  };
}

function toNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  return Number.isFinite(n) ? n : fallback;
}

function single<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function toBookingProperty(raw: unknown): BookingProperty | null {
  const p = single(raw as Record<string, unknown> | Record<string, unknown>[] | null);
  if (!p || typeof p !== 'object' || !p.id) return null;
  return {
    id: String(p.id),
    name: String(p.name || p.title || '').trim() || 'Struttura',
    images: Array.isArray(p.images) ? (p.images as unknown[]).filter((u): u is string => typeof u === 'string') : [],
    city: (p.city as string | null) ?? null,
    country: (p.country as string | null) ?? null,
    owner_id: (p.owner_id as string | null) ?? null,
  };
}

function toBooking(row: Record<string, unknown>): Booking {
  return {
    id: String(row.id),
    property_id: String(row.property_id ?? ''),
    traveler_id: (row.traveler_id as string | null) ?? null,
    check_in: String(row.check_in ?? '').slice(0, 10),
    check_out: String(row.check_out ?? '').slice(0, 10),
    guests: toNumber(row.guests, 1),
    total_price: toNumber(row.total_price, 0),
    status: String(row.status ?? 'pending'),
    booking_request_message_id: (row.booking_request_message_id as string | null) ?? null,
    property: toBookingProperty(row.property),
  };
}

function toRequestData(raw: unknown): BookingRequestData | null {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  const d = value as Record<string, unknown>;
  if (!d.check_in || !d.check_out) return null;
  return {
    property_id: String(d.property_id ?? ''),
    property_name: d.property_name ? String(d.property_name) : undefined,
    check_in: String(d.check_in).slice(0, 10),
    check_out: String(d.check_out).slice(0, 10),
    guests: toNumber(d.guests, 1),
    total_price: toNumber(d.total_price, 0),
    nights: d.nights != null ? toNumber(d.nights, 0) : undefined,
  };
}

function toRequestStatus(raw: unknown): BookingRequestStatus {
  const s = String(raw ?? '').toLowerCase();
  return s === 'accepted' || s === 'rejected' ? s : 'pending';
}

/** Ordina le prenotazioni: prossime prima (per check-in), poi le passate dalla più recente. */
function sortBookings(list: Booking[]): Booking[] {
  const today = todayIso();
  const upcoming = list.filter((b) => b.check_out >= today).sort((a, b) => a.check_in.localeCompare(b.check_in));
  const past = list.filter((b) => b.check_out < today).sort((a, b) => b.check_in.localeCompare(a.check_in));
  return [...upcoming, ...past];
}

async function getPeople(ids: string[]): Promise<Record<string, BookingPerson>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return {};
  const { data, error } = await supabase.from('profiles').select(PERSON_COLUMNS).in('id', unique);
  if (error || !data) return {};
  const map: Record<string, BookingPerson> = {};
  (data as BookingPerson[]).forEach((p) => {
    map[p.id] = p;
  });
  return map;
}

/** Messaggio d'errore leggibile da mostrare all'utente. */
export function bookingErrorMessage(err: unknown, fallback: string): string {
  if (isApiError(err)) {
    if (err.status === 0) return 'Connessione assente o lenta. Riprova.';
    if (err.status === 401) return 'Sessione scaduta: esci e accedi di nuovo.';
    return err.message || fallback;
  }
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message || '') : '';
  return msg || fallback;
}

/** Serializza link-guest: due chiamate contemporanee creerebbero prenotazioni doppie. */
let linkGuestInFlight: Promise<number> | null = null;

// ──────────────────────────────────────────────────────────────────────────
// Service
// ──────────────────────────────────────────────────────────────────────────

export class BookingsService {
  /** Link della dashboard jolly sul sito (gestione servizi). */
  static jollyWebsiteUrl(): string {
    return `${config.website.baseUrl}/dashboard/jolly`;
  }

  /** Pagina pubblica della struttura sul sito. */
  static propertyWebsiteUrl(propertyId: string): string {
    return `${config.website.baseUrl}/properties/${encodeURIComponent(propertyId)}`;
  }

  /**
   * Prezzi e chiusure per data (from/to inclusi).
   * API del sito; se non disponibile (route non ancora pubblicata, rete) lettura diretta
   * della tabella pubblica property_daily_pricing. Lancia solo se falliscono entrambe.
   */
  static async getDailyPricing(propertyId: string, from: string, to: string): Promise<DailyPriceItem[]> {
    try {
      const res = await apiGet<{ items?: DailyPriceItem[] }>(
        '/api/properties/daily-pricing',
        { propertyId, from, to },
        { auth: false }
      );
      if (Array.isArray(res?.items)) {
        return res.items
          .filter((i) => i && typeof i.date === 'string')
          .map((i) => ({
            date: i.date.slice(0, 10),
            status: String(i.status ?? 'available'),
            price_cents: typeof i.price_cents === 'number' ? i.price_cents : null,
          }));
      }
    } catch (err) {
      console.warn('[bookings] daily-pricing API non disponibile, uso la tabella:', (err as Error)?.message);
    }

    const { data, error } = await supabase
      .from('property_daily_pricing')
      .select('date, status, price_cents')
      .eq('property_id', propertyId)
      .gte('date', from)
      .lte('date', to)
      .order('date');
    if (error) throw error;
    return ((data || []) as Array<{ date: string; status: string | null; price_cents: number | string | null }>).map(
      (r) => ({
        date: String(r.date).slice(0, 10),
        status: String(r.status ?? 'available'),
        price_cents: r.price_cents == null ? null : toNumber(r.price_cents, 0),
      })
    );
  }

  /** Host della struttura (colonne pubbliche): tipo di prenotazione e visibilità. */
  static async getBookingHost(ownerId: string): Promise<BookingHost | null> {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, username, avatar_url, booking_type, profile_hidden')
      .eq('id', ownerId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const row = data as BookingPerson & { booking_type?: string | null; profile_hidden?: boolean | null };
    return {
      id: row.id,
      full_name: row.full_name,
      username: row.username,
      avatar_url: row.avatar_url,
      booking_type: row.booking_type === 'request' ? 'request' : 'immediate',
      profile_hidden: !!row.profile_hidden,
    };
  }

  /**
   * Richiesta di prenotazione all'host (flusso 'request' del sito): messaggio con
   * booking_request_data + email a host/ospite/admin (best effort). Restituisce l'id del messaggio.
   */
  static async sendBookingRequest(params: {
    ownerId: string;
    propertyId: string;
    propertyName: string;
    checkIn: string;
    checkOut: string;
    guests: number;
    totalPrice: number;
  }): Promise<string> {
    const nights = countNights(params.checkIn, params.checkOut);
    const bookingRequestData: BookingRequestData = {
      property_id: params.propertyId,
      property_name: params.propertyName,
      check_in: params.checkIn,
      check_out: params.checkOut,
      guests: params.guests,
      total_price: Math.round(params.totalPrice * 100) / 100,
      nights,
    };
    // Stesso testo del sito (app/properties/[id]/page.tsx)
    const content = `Nuova richiesta di prenotazione per "${params.propertyName}"

Check-in: ${formatDateIt(params.checkIn)}
Check-out: ${formatDateIt(params.checkOut)}
Notti: ${nights}
Ospiti: ${params.guests}
Totale: €${bookingRequestData.total_price.toFixed(2)}

Clicca su "Accetta" o "Rifiuta" per rispondere alla richiesta.`;

    const res = await apiPost<{ message?: { id?: string } }>('/api/messages', {
      receiverId: params.ownerId,
      content,
      bookingRequestData,
      bookingReferralSlug: null,
    });
    const messageId = res?.message?.id;
    if (!messageId) throw new Error('Richiesta non inviata: risposta del server non valida.');

    try {
      await apiPost('/api/booking/notify-request', { messageId });
    } catch (err) {
      console.warn('[bookings] notify-request non riuscita:', (err as Error)?.message);
    }
    return messageId;
  }

  /**
   * Prenotazione immediata: crea la sessione Stripe Checkout (prezzi calcolati dal server)
   * e restituisce l'URL da aprire nel browser di sistema.
   */
  static async createCheckout(params: {
    propertyId: string;
    checkIn: string;
    checkOut: string;
    guests: number;
  }): Promise<string> {
    const res = await apiPost<{ url?: string }>('/api/booking/guest-checkout', {
      property_id: params.propertyId,
      check_in: params.checkIn,
      check_out: params.checkOut,
      guests: params.guests,
      terms_accepted: true,
      terms_version: BOOKING_TERMS_VERSION,
    });
    const url = res?.url;
    if (!url || !/^https:\/\//i.test(url)) throw new Error('Link di pagamento non disponibile. Riprova.');
    return url;
  }

  /**
   * Collega all'account le prenotazioni pagate con il checkout (stessa email verificata).
   * Restituisce quante ne ha collegate; mai in errore (0 se non riesce).
   */
  static linkGuestBookings(): Promise<number> {
    if (!linkGuestInFlight) {
      linkGuestInFlight = (async () => {
        try {
          const res = await apiPost<{ linked?: number }>('/api/booking/link-guest', {});
          return toNumber(res?.linked, 0);
        } catch (err) {
          console.warn('[bookings] link-guest non riuscita:', (err as Error)?.message);
          return 0;
        } finally {
          linkGuestInFlight = null;
        }
      })();
    }
    return linkGuestInFlight;
  }

  /** Prenotazioni del viaggiatore (RLS: traveler_id = utente). */
  static async getMyBookings(userId: string): Promise<Booking[]> {
    const { data, error } = await supabase
      .from('bookings')
      .select(`${BOOKING_COLUMNS}, ${PROPERTY_JOIN}`)
      .eq('traveler_id', userId)
      .order('check_in', { ascending: false })
      .limit(200);
    if (error) throw error;
    return sortBookings(((data || []) as Record<string, unknown>[]).map(toBooking));
  }

  /**
   * Richieste di prenotazione inviate dall'utente (messaggi con booking_request_data),
   * per mostrare lo stato (in attesa / accettata / rifiutata).
   */
  static async getMySentRequests(userId: string): Promise<BookingRequestMessage[]> {
    const res = await apiGet<{ messages?: Array<Record<string, unknown>> }>('/api/messages', {
      view: 'conversations',
    });
    const out: BookingRequestMessage[] = [];
    for (const m of res?.messages || []) {
      if (m.sender_id !== userId || !m.booking_request_data) continue;
      const data = toRequestData(m.booking_request_data);
      if (!data) continue;
      out.push({
        id: String(m.id),
        sender_id: (m.sender_id as string | null) ?? null,
        receiver_id: (m.receiver_id as string | null) ?? null,
        created_at: String(m.created_at ?? ''),
        status: toRequestStatus(m.booking_request_status),
        data,
        receiver: single(m.receiver as BookingRequestMessage['receiver'] | BookingRequestMessage['receiver'][]),
      });
    }
    return out.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  /** Prenotazioni delle strutture dell'host (RLS: proprietario), con l'ospite. */
  static async getHostBookings(hostId: string): Promise<Booking[]> {
    const { data: props, error: propsError } = await supabase
      .from('properties')
      .select('id')
      .eq('owner_id', hostId);
    if (propsError) throw propsError;
    const propertyIds = ((props || []) as Array<{ id: string }>).map((p) => p.id);
    if (propertyIds.length === 0) return [];

    const { data, error } = await supabase
      .from('bookings')
      .select(`${BOOKING_COLUMNS}, ${PROPERTY_JOIN}`)
      .in('property_id', propertyIds)
      .order('check_in', { ascending: false })
      .limit(300);
    if (error) throw error;
    const bookings = ((data || []) as Record<string, unknown>[]).map(toBooking);
    const people = await getPeople(bookings.map((b) => b.traveler_id || ''));
    bookings.forEach((b) => {
      b.traveler = b.traveler_id ? people[b.traveler_id] ?? null : null;
    });
    return sortBookings(bookings);
  }

  /** Richieste di prenotazione ricevute dall'host (GET /api/messages?view=booking-requests). */
  static async getReceivedRequests(): Promise<BookingRequestMessage[]> {
    const res = await apiGet<{ messages?: Array<Record<string, unknown>> }>('/api/messages', {
      view: 'booking-requests',
    });
    const out: BookingRequestMessage[] = [];
    for (const m of res?.messages || []) {
      const data = toRequestData(m.booking_request_data);
      if (!data) continue;
      out.push({
        id: String(m.id),
        sender_id: (m.sender_id as string | null) ?? null,
        receiver_id: null,
        created_at: String(m.created_at ?? ''),
        status: toRequestStatus(m.booking_request_status),
        data,
        sender: single(m.sender as BookingRequestMessage['sender'] | BookingRequestMessage['sender'][]),
      });
    }
    return out;
  }

  /**
   * Accetta una richiesta. Con Stripe Connect attivo il sito manda all'ospite il link di pagamento;
   * altrimenti crea la prenotazione e invia l'IBAN (se indicato) nel messaggio di conferma.
   */
  static async acceptRequest(messageId: string, iban?: string): Promise<AcceptResult> {
    const body: Record<string, string> = { messageId };
    const cleanIban = (iban ?? '').trim();
    if (cleanIban) body.iban = cleanIban;
    const res = await apiPost<{ payment_flow?: string }>('/api/bookings/accept', body);
    return { paymentFlow: res?.payment_flow === 'stripe' ? 'stripe' : 'manual' };
  }

  /** Rifiuta una richiesta (motivo facoltativo, max 500 caratteri, inviato via email all'ospite). */
  static async rejectRequest(messageId: string, reason?: string): Promise<void> {
    const body: Record<string, string> = { messageId };
    const clean = (reason ?? '').trim().slice(0, 500);
    if (clean) body.reason = clean;
    await apiPost('/api/bookings/reject', body);
  }

  /** Dettaglio prenotazione (RLS: viaggiatore o host), con l'ospite. null se non trovata/non visibile. */
  static async getBooking(bookingId: string): Promise<Booking | null> {
    const { data, error } = await supabase
      .from('bookings')
      .select(`${BOOKING_COLUMNS}, ${PROPERTY_JOIN}`)
      .eq('id', bookingId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const booking = toBooking(data as Record<string, unknown>);
    if (booking.traveler_id) {
      const people = await getPeople([booking.traveler_id]);
      booking.traveler = people[booking.traveler_id] ?? null;
    }
    return booking;
  }

  /** Profilo pubblico essenziale (es. host di una prenotazione). */
  static async getPerson(userId: string): Promise<BookingPerson | null> {
    const people = await getPeople([userId]);
    return people[userId] ?? null;
  }

  /**
   * Inbox jolly (prenotazioni servizi + collaborazioni). La route usa requireFeatureApi senza
   * Bearer: se risponde 401/403 all'app si restituisce 'unavailable' (si consulta dal sito).
   */
  static async getJollyInbox(): Promise<JollyInboxResult> {
    try {
      const res = await apiGet<{
        bookings?: JollyBookingView[];
        collaborations?: JollyCollaborationView[];
        stats?: Partial<JollyInbox['stats']>;
      }>('/api/jolly/inbox', { limit: 50 });
      const bookings = Array.isArray(res?.bookings) ? res.bookings : [];
      const collaborations = Array.isArray(res?.collaborations) ? res.collaborations : [];
      return {
        status: 'ok',
        inbox: {
          bookings,
          collaborations,
          stats: {
            bookings_total: toNumber(res?.stats?.bookings_total, bookings.length),
            bookings_paid: toNumber(res?.stats?.bookings_paid, 0),
            bookings_pending: toNumber(res?.stats?.bookings_pending, 0),
            collaborations_total: toNumber(res?.stats?.collaborations_total, collaborations.length),
            collaborations_pending: toNumber(res?.stats?.collaborations_pending, 0),
          },
        },
      };
    } catch (err) {
      if (isApiError(err) && (err.status === 401 || err.status === 403 || err.status === 404)) {
        return {
          status: 'unavailable',
          message: 'Prenotazioni e collaborazioni dei servizi sono consultabili per ora dalla dashboard del sito.',
        };
      }
      throw err;
    }
  }

  /** Richieste di servizio ricevute dal jolly (GET /api/service-requests/mine), con l'host. */
  static async getMyServiceRequests(): Promise<ServiceRequest[]> {
    const res = await apiGet<{ requests?: Array<Record<string, unknown>> }>('/api/service-requests/mine');
    const list: ServiceRequest[] = (res?.requests || []).map((r) => ({
      id: String(r.id),
      host_id: (r.host_id as string | null) ?? null,
      service_id: (r.service_id as string | null) ?? null,
      description: (r.description as string | null) ?? null,
      requested_date: (r.requested_date as string | null) ?? null,
      status: String(r.status ?? 'pending'),
      price: r.price == null ? null : toNumber(r.price, 0),
      created_at: String(r.created_at ?? ''),
    }));
    const people = await getPeople(list.map((r) => r.host_id || ''));
    list.forEach((r) => {
      r.host = r.host_id ? people[r.host_id] ?? null : null;
    });
    return list;
  }
}

export default BookingsService;
