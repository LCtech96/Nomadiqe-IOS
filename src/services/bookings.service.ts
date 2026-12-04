/**
 * Bookings Service
 * Prenotazioni di strutture (viaggiatore e host) + dati in sola lettura della dashboard jolly.
 *
 * Fase 2 (backend di produzione, stesse API del sito con il Bearer Supabase, vedi services/api.ts):
 * - Prezzi/disponibilità per data: helper unico PropertiesService.getDailyPricing
 *   (GET /api/properties/daily-pricing con ripiego sulla tabella pubblica property_daily_pricing).
 *   Preventivo con la stessa logica di lib/property-pricing.ts del sito (computeStayTotal):
 *   una notte per ogni giorno tra check-in (incluso) e check-out (escluso);
 *   price_cents > 0 → prezzo di quella notte, altrimenti prezzo base della struttura.
 *   status 'closed' / 'kolbed' → notte non prenotabile per gli ospiti (isClosedForGuests).
 * - Prenotazione da utente registrato: SEMPRE richiesta all'host, come app/properties/[id]/page.tsx
 *   del sito per chi ha la sessione (anche se l'host ha booking_type 'immediate'):
 *   POST /api/messages { receiverId, content, bookingRequestData, bookingReferralSlug }
 *   + POST /api/booking/notify-request { messageId } (email a host/ospite/admin, best effort).
 *   L'app NON usa /api/booking/guest-checkout: è il checkout degli ospiti senza account (link
 *   dell'host sul sito) e creerebbe prenotazioni collegate solo per email.
 * - POST /api/booking/link-guest: collega all'account eventuali prenotazioni pagate come ospite
 *   sul sito con la stessa email verificata (solo su "aggiorna" in Le mie prenotazioni).
 * - Host: GET /api/messages?view=booking-requests + POST /api/bookings/accept | /api/bookings/reject.
 * - Elenchi: select su `bookings` (RLS: viaggiatore o proprietario della struttura).
 *   Colonne verificate in produzione: id, property_id, traveler_id, check_in, check_out, guests,
 *   total_price, status, commission_percentage, creator_id, booking_request_message_id.
 *   Foto della struttura: resolveMediaUrl e media_approval_status come Esplora
 *   (visiblePropertyImages: non approvate → solo al proprietario).
 * - Jolly: GET /api/jolly/inbox e GET /api/service-requests/mine (sola lettura).
 *
 * Soggiorni a pagamento (SPEC §5, P3): il prezzo lo calcola SOLO il server.
 * - POST /api/bookings/quote → preventivo firmato (quoteVersion + quoteToken), anche senza login.
 * - POST /api/bookings/request → richiesta all'host con il preventivo firmato (409 conflict → nuovo
 *   preventivo da far confermare). Se la route non è ancora pubblicata (404 della piattaforma) si
 *   usa il flusso storico sendBookingRequest (il server ricalcola comunque il prezzo).
 * - POST /api/bookings/accept { messageId, method, iban?, confirmReprice? } → { bookingId, checkoutUrl? }.
 * - POST /api/bookings/[id]/checkout { appReturnUrl? } → { url } (solo l'ospite; foglio checkoutSheet).
 * - POST /api/bookings/[id]/cancel { reason } · POST /api/bookings/[id]/stay-check { answer }.
 * - POST /api/reviews { bookingId, rating, comment }: UNICO modo di creare una recensione.
 * - GET /api/host/dues · POST /api/host/dues/[id]/checkout · POST /api/host/dues/[id]/bank-transfer.
 * Errori: busta { error: { code, message, ...extra } } (409 conflict porta `quote`, 409
 * host_not_ready porta `missing`): stayErrorCode / quoteFromError / missingFromError.
 */

import { supabase } from './supabase';
import { apiGet, apiPost, isApiError } from './api';
import { config } from '../constants/config';
import { withEmbedParam } from './legal.service';
import { isClosedForGuests, visiblePropertyImages } from './explore.service';
import type { PropertyDailyPricingDay } from './properties.service';
import type { Message } from './messages.service';
import { openCheckout, prepareCheckout, type OpenCheckoutResult } from './payments/checkoutSheet';

// ──────────────────────────────────────────────────────────────────────────
// Tipi
// ──────────────────────────────────────────────────────────────────────────

/** Stati di `bookings.status` (enum booking_status). */
export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed';

/**
 * Tipo di prenotazione dell'host (profiles.booking_type). Per gli utenti registrati non cambia
 * il flusso (sempre richiesta, come il sito): conta solo per il checkout ospite del sito.
 */
export type HostBookingType = 'immediate' | 'request';

/** Una data del calendario prezzi (PropertiesService.getDailyPricing). */
export type DailyPriceItem = PropertyDailyPricingDay;

/** Struttura essenziale collegata a una prenotazione (null se non leggibile, es. disattivata). */
export interface BookingProperty {
  id: string;
  name: string;
  /** Foto visibili a chi guarda, già risolte (vuoto se in attesa di approvazione e non proprietario) */
  images: string[];
  media_approval_status: string | null;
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
  /**
   * Campi del pagamento (migrazione 198). null se la riga è precedente al programma ricavi o se
   * il database non ha ancora le colonne (lettura di ripiego con le sole colonne storiche).
   * Importi in centesimi, calcolati dal server.
   */
  payment_status: BookingPaymentStatus | string | null;
  payment_method: BookingPaymentMethod | string | null;
  currency: string;
  nights: number | null;
  stay_cents: number | null;
  extras_cents: number | null;
  host_total_cents: number | null;
  guest_fee_percent: number | null;
  guest_fee_cents: number | null;
  guest_total_cents: number | null;
  refunded_cents: number | null;
  payment_due_at: string | null;
  paid_at: string | null;
  iban_last4: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  completed_at: string | null;
}

/** bookings.payment_status (SPEC §0.4). */
export type BookingPaymentStatus = 'legacy' | 'unpaid' | 'paid' | 'offline' | 'partially_refunded' | 'refunded';

/** bookings.payment_method (SPEC §0.4). */
export type BookingPaymentMethod = 'stripe' | 'offline';

/** Dati di una richiesta di prenotazione (messages.booking_request_data, stesso formato del sito). */
export interface BookingRequestData {
  property_id: string;
  property_name?: string;
  check_in: string;
  check_out: string;
  guests: number;
  total_price: number;
  nights?: number;
  /**
   * Importi del preventivo del server salvati nella richiesta (P3; assenti nelle richieste
   * precedenti). In centesimi: è quanto l'ospite ha visto e pagherà.
   */
  guest_total_cents?: number;
  host_total_cents?: number;
  guest_fee_cents?: number;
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

/** Host della struttura: visibilità (profilo nascosto → struttura solo informativa) e tipo di prenotazione. */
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

/** Pagine legali del sito mostrate prima di inviare la richiesta. */
/** Pagine legali del sito in modalità app (?embed=app, SPEC §0.6/§0.7). */
export const BOOKING_LEGAL_URLS = {
  terms: withEmbedParam(`${config.website.baseUrl}/legal/terms`),
  cancellation: withEmbedParam(`${config.website.baseUrl}/legal/cancellation`),
} as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const BOOKING_COLUMNS =
  'id, property_id, traveler_id, check_in, check_out, guests, total_price, status, booking_request_message_id';

/** Colonne del pagamento (migrazione 198, PART A). RLS: viaggiatore o proprietario. */
const BOOKING_PAYMENT_COLUMNS =
  'payment_status, payment_method, currency, nights, stay_cents, extras_cents, host_total_cents, ' +
  'guest_fee_percent, guest_fee_cents, guest_total_cents, refunded_cents, payment_due_at, paid_at, ' +
  'iban_last4, cancelled_at, cancelled_by, cancel_reason, completed_at';

const PROPERTY_JOIN = 'property:properties(id, name, title, images, media_approval_status, city, country, owner_id)';

/** Select completa (con pagamento) e di ripiego (solo colonne storiche). */
const BOOKING_SELECT_FULL = `${BOOKING_COLUMNS}, ${BOOKING_PAYMENT_COLUMNS}, ${PROPERTY_JOIN}`;
const BOOKING_SELECT_LEGACY = `${BOOKING_COLUMNS}, ${PROPERTY_JOIN}`;

type SelectResult = { data: unknown; error: { code?: string; message?: string } | null };

/** Errore PostgREST per colonna inesistente (database senza la migrazione 198). */
function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === '42703' || error.code === 'PGRST204') return true;
  return /column .* does not exist/i.test(error.message ?? '');
}

/** Esegue la select con le colonne del pagamento; se mancano, ripete con le sole colonne storiche. */
async function selectBookingsWithFallback(run: (columns: string) => PromiseLike<SelectResult>): Promise<unknown> {
  const first = await run(BOOKING_SELECT_FULL);
  if (!first.error) return first.data;
  if (!isMissingColumnError(first.error)) throw first.error;
  const second = await run(BOOKING_SELECT_LEGACY);
  if (second.error) throw second.error;
  return second.data;
}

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

/**
 * "12/1/2027" da una data YYYY-MM-DD: stesso formato di toLocaleDateString('it-IT') usato dal sito
 * nel testo della richiesta di prenotazione (qui senza conversioni di fuso).
 */
export function formatDateNumericIt(iso: string | null | undefined): string {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  if (!DATE_RE.test(s)) return String(iso);
  const [y, m, d] = s.split('-').map((n) => parseInt(n, 10));
  return `${d}/${m}/${y}`;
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

/** true se la notte non è prenotabile dagli ospiti ('closed' o 'kolbed', vedi isClosedForGuests). */
export function isBlockedStatus(status: string | null | undefined): boolean {
  return isClosedForGuests(status);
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

/** `viewerId`: chi guarda (il proprietario vede anche le foto non ancora approvate). */
function toBookingProperty(raw: unknown, viewerId?: string | null): BookingProperty | null {
  const p = single(raw as Record<string, unknown> | Record<string, unknown>[] | null);
  if (!p || typeof p !== 'object' || !p.id) return null;
  const mediaStatus = typeof p.media_approval_status === 'string' ? p.media_approval_status : null;
  const ownerId = typeof p.owner_id === 'string' ? p.owner_id : null;
  return {
    id: String(p.id),
    name: String(p.name || p.title || '').trim() || 'Struttura',
    images: visiblePropertyImages({ images: p.images, media_approval_status: mediaStatus, owner_id: ownerId }, viewerId),
    media_approval_status: mediaStatus,
    city: (p.city as string | null) ?? null,
    country: (p.country as string | null) ?? null,
    owner_id: ownerId,
  };
}

function intOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? Math.round(n) : null;
}

function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function toBooking(row: Record<string, unknown>, viewerId?: string | null): Booking {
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
    property: toBookingProperty(row.property, viewerId),
    payment_status: strOrNull(row.payment_status),
    payment_method: strOrNull(row.payment_method),
    currency: strOrNull(row.currency)?.toUpperCase() ?? 'EUR',
    nights: intOrNull(row.nights),
    stay_cents: intOrNull(row.stay_cents),
    extras_cents: intOrNull(row.extras_cents),
    host_total_cents: intOrNull(row.host_total_cents),
    guest_fee_percent: numOrNull(row.guest_fee_percent),
    guest_fee_cents: intOrNull(row.guest_fee_cents),
    guest_total_cents: intOrNull(row.guest_total_cents),
    refunded_cents: intOrNull(row.refunded_cents),
    payment_due_at: strOrNull(row.payment_due_at),
    paid_at: strOrNull(row.paid_at),
    iban_last4: strOrNull(row.iban_last4),
    cancelled_at: strOrNull(row.cancelled_at),
    cancelled_by: strOrNull(row.cancelled_by),
    cancel_reason: strOrNull(row.cancel_reason),
    completed_at: strOrNull(row.completed_at),
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Stato del pagamento (derivato solo da campi del server)
// ──────────────────────────────────────────────────────────────────────────

/**
 * Stato visibile di una prenotazione, calcolato dai campi del server:
 *  awaiting_payment = accettata con pagamento online, non ancora pagata e non scaduta
 *  payment_expired  = non pagata oltre la scadenza (il server la annullerà al prossimo passaggio)
 *  offline          = accettata con bonifico (mai "confermata" prima del pagamento, SPEC §5.2)
 */
export type StayDisplayState =
  | 'awaiting_payment'
  | 'payment_expired'
  | 'confirmed'
  | 'offline'
  | 'pending'
  | 'cancelled'
  | 'expired'
  | 'refunded'
  | 'partially_refunded'
  | 'completed';

export function isBookingUnpaid(b: Pick<Booking, 'status' | 'payment_status'>): boolean {
  return b.status === 'pending' && b.payment_status === 'unpaid';
}

export function isPaymentDuePassed(b: Pick<Booking, 'payment_due_at'>, now: number = Date.now()): boolean {
  if (!b.payment_due_at) return false;
  const due = Date.parse(b.payment_due_at);
  return Number.isFinite(due) && due < now;
}

/** true se l'ospite può pagare adesso (non pagata, in attesa, scadenza non passata). */
export function canPayNow(b: Pick<Booking, 'status' | 'payment_status' | 'payment_due_at'>, now: number = Date.now()): boolean {
  return isBookingUnpaid(b) && !isPaymentDuePassed(b, now);
}

export function stayDisplayState(
  b: Pick<Booking, 'status' | 'payment_status' | 'payment_method' | 'payment_due_at' | 'cancel_reason' | 'check_out'>,
  now: number = Date.now()
): StayDisplayState {
  const status = String(b.status);
  if (status === 'cancelled') {
    if (b.cancel_reason === 'payment_expired') return 'expired';
    if (b.payment_status === 'refunded') return 'refunded';
    if (b.payment_status === 'partially_refunded') return 'partially_refunded';
    return 'cancelled';
  }
  if (status === 'completed') return 'completed';
  if (isBookingUnpaid(b)) return isPaymentDuePassed(b, now) ? 'payment_expired' : 'awaiting_payment';
  if (status === 'confirmed') {
    if (b.payment_status === 'offline' || b.payment_method === 'offline') return 'offline';
    if (b.payment_status === 'partially_refunded') return 'partially_refunded';
    return 'confirmed';
  }
  return 'pending';
}

/** Totale che paga l'ospite in centesimi (guest_total_cents; righe storiche: total_price in euro). */
export function bookingGuestTotalCents(b: Pick<Booking, 'guest_total_cents' | 'total_price'>): number {
  if (typeof b.guest_total_cents === 'number' && b.guest_total_cents >= 0) return b.guest_total_cents;
  return Math.round((Number(b.total_price) || 0) * 100);
}

/** true se il check-out è passato (data locale). */
export function isAfterCheckout(b: Pick<Booking, 'check_out'>): boolean {
  return !!b.check_out && b.check_out <= todayIso();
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
  const checkIn = d.check_in ?? d.checkIn;
  const checkOut = d.check_out ?? d.checkOut;
  if (!checkIn || !checkOut) return null;
  const out: BookingRequestData = {
    property_id: String(d.property_id ?? d.propertyId ?? ''),
    property_name: d.property_name ? String(d.property_name) : undefined,
    check_in: String(checkIn).slice(0, 10),
    check_out: String(checkOut).slice(0, 10),
    guests: toNumber(d.guests, 1),
    total_price: toNumber(d.total_price, 0),
    nights: d.nights != null ? toNumber(d.nights, 0) : undefined,
  };
  const guestTotal = intOrNull(d.guest_total_cents ?? d.guestTotalCents);
  const hostTotal = intOrNull(d.host_total_cents ?? d.hostTotalCents);
  const guestFee = intOrNull(d.guest_fee_cents ?? d.guestFeeCents);
  if (guestTotal !== null) out.guest_total_cents = guestTotal;
  if (hostTotal !== null) out.host_total_cents = hostTotal;
  if (guestFee !== null) out.guest_fee_cents = guestFee;
  // Richieste P3 senza total_price in euro: lo si ricava dal totale ospite
  if (!(out.total_price > 0) && guestTotal !== null) out.total_price = guestTotal / 100;
  return out;
}

/** Totale della richiesta in centesimi (preventivo del server se presente, altrimenti total_price). */
export function requestGuestTotalCents(data: BookingRequestData): number {
  if (typeof data.guest_total_cents === 'number' && data.guest_total_cents >= 0) return data.guest_total_cents;
  return Math.round((Number(data.total_price) || 0) * 100);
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

/** Slug referral accettato (stessa regola degli slug in account.service, max 64 come il server); altrimenti null. */
function referralSlugOrNull(value: string | null | undefined): string | null {
  const v = typeof value === 'string' ? value.trim() : '';
  return /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
}

// ──────────────────────────────────────────────────────────────────────────
// Soggiorni a pagamento: tipi e parser tolleranti delle route §5
// ──────────────────────────────────────────────────────────────────────────

/** Motivi di non prenotabilità restituiti da /api/bookings/quote. */
export type StayUnavailableReason = 'closed_night' | 'kolbed_night' | 'overlap' | 'min_nights' | 'own_property';

/** Preventivo del server (POST /api/bookings/quote). Importi in centesimi. */
export interface StayServerQuote {
  quoteVersion: string;
  quoteToken: string;
  nights: number;
  stayCents: number;
  extrasCents: number;
  hostTotalCents: number;
  guestFeeCents: number;
  guestFeePercent: number;
  guestTotalCents: number;
  available: boolean;
  reasons: string[];
}

export interface StayQuoteInput {
  propertyId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}

export interface StayRequestInput extends StayQuoteInput {
  message?: string;
  quoteVersion: string;
  quoteToken: string;
  refSlug?: string | null;
}

export interface StayRequestResult {
  messageId: string;
  conversationId: string | null;
  /** true se inviata col flusso storico (/api/messages) perché /api/bookings/request non c'è ancora */
  legacy: boolean;
}

export type AcceptMethod = 'stripe' | 'offline';

export interface AcceptStayInput {
  messageId: string;
  method: AcceptMethod;
  iban?: string;
  confirmReprice?: boolean;
}

export interface AcceptStayResult {
  bookingId: string | null;
  checkoutUrl: string | null;
  method: AcceptMethod;
}

/** Riga di host_commission_dues restituita da GET /api/host/dues (nomi delle colonne). */
export interface HostDue {
  id: string;
  booking_id: string | null;
  base_cents: number;
  percent: number;
  amount_cents: number;
  currency: string;
  status: 'due' | 'paid' | 'waived' | 'void' | string;
  due_at: string | null;
  paid_at: string | null;
  paid_channel: string | null;
  declared_at: string | null;
  declared_reference: string | null;
  cancel_claim_status: string | null;
  dispute_open: boolean;
  created_at: string | null;
  /** Calcolato dal server se presente; altrimenti dueIsOverdue lo deduce */
  overdue: boolean | null;
  /** Dati della prenotazione se la route li include (facoltativi) */
  property_name: string | null;
  check_in: string | null;
  check_out: string | null;
}

export interface HostDuesSummary {
  dues: HostDue[];
  graceDays: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function pickNumber(obj: Record<string, unknown>, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = intOrNull(obj[k]);
    if (v !== null) return v;
  }
  return null;
}

function pickString(obj: Record<string, unknown>, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

/** Normalizza un preventivo (camelCase del contratto §5.2; tollera snake_case). null se non valido. */
export function normalizeStayQuote(raw: unknown): StayServerQuote | null {
  if (!isRecord(raw)) return null;
  const r = isRecord(raw.quote) ? raw.quote : raw;
  const quoteVersion = pickString(r, 'quoteVersion', 'quote_version');
  const guestTotalCents = pickNumber(r, 'guestTotalCents', 'guest_total_cents');
  if (!quoteVersion || guestTotalCents === null) return null;
  const hostTotalCents = pickNumber(r, 'hostTotalCents', 'host_total_cents') ?? guestTotalCents;
  const percentRaw = numOrNull(r.guestFeePercent ?? r.guest_fee_percent);
  const reasons = Array.isArray(r.reasons) ? r.reasons.filter((x): x is string => typeof x === 'string') : [];
  return {
    quoteVersion,
    quoteToken: pickString(r, 'quoteToken', 'quote_token') ?? '',
    nights: pickNumber(r, 'nights') ?? 0,
    stayCents: pickNumber(r, 'stayCents', 'stay_cents') ?? hostTotalCents,
    extrasCents: pickNumber(r, 'extrasCents', 'extras_cents') ?? 0,
    hostTotalCents,
    guestFeeCents: pickNumber(r, 'guestFeeCents', 'guest_fee_cents') ?? Math.max(0, guestTotalCents - hostTotalCents),
    guestFeePercent: percentRaw ?? 0,
    guestTotalCents,
    available: typeof r.available === 'boolean' ? r.available : reasons.length === 0,
    reasons,
  };
}

/** Codice d'errore delle route (busta { error: { code } } o `code` storico). */
export function stayErrorCode(err: unknown): string | null {
  if (!isApiError(err)) return null;
  if (err.code) return err.code;
  const data = err.data;
  if (isRecord(data) && isRecord(data.error) && typeof data.error.code === 'string') return data.error.code;
  return null;
}

/** Campo extra della busta d'errore: dentro `error` (errorEnvelope del sito) o in cima. */
function errorExtra(err: unknown, key: string): unknown {
  if (!isApiError(err) || !isRecord(err.data)) return undefined;
  const data = err.data;
  if (isRecord(data.error) && data.error[key] !== undefined) return data.error[key];
  return data[key];
}

/** Nuovo preventivo di un 409 conflict (request o accept). */
export function quoteFromError(err: unknown): StayServerQuote | null {
  return normalizeStayQuote(errorExtra(err, 'quote'));
}

/** Requisiti mancanti di un 409 host_not_ready. */
export function missingFromError(err: unknown): string[] {
  const raw = errorExtra(err, 'missing');
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
}

/** Route non ancora pubblicata: 404 della piattaforma (pagina HTML, non il JSON della route). */
export function isRouteMissing(err: unknown): boolean {
  return isApiError(err) && (err.status === 404 || err.status === 405) && !isRecord(err.data);
}

function normalizeDue(raw: unknown): HostDue | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') return null;
  const booking = isRecord(raw.booking) ? raw.booking : null;
  const property = booking && isRecord(booking.property) ? booking.property : null;
  return {
    id: raw.id,
    booking_id: strOrNull(raw.booking_id) ?? strOrNull(raw.bookingId),
    base_cents: pickNumber(raw, 'base_cents', 'baseCents') ?? 0,
    percent: numOrNull(raw.percent) ?? 0,
    amount_cents: pickNumber(raw, 'amount_cents', 'amountCents') ?? 0,
    currency: (strOrNull(raw.currency) ?? 'EUR').toUpperCase(),
    status: strOrNull(raw.status) ?? 'due',
    due_at: strOrNull(raw.due_at) ?? strOrNull(raw.dueAt),
    paid_at: strOrNull(raw.paid_at) ?? strOrNull(raw.paidAt),
    paid_channel: strOrNull(raw.paid_channel) ?? strOrNull(raw.paidChannel),
    declared_at: strOrNull(raw.declared_at) ?? strOrNull(raw.declaredAt),
    declared_reference: strOrNull(raw.declared_reference) ?? strOrNull(raw.declaredReference),
    cancel_claim_status: strOrNull(raw.cancel_claim_status) ?? strOrNull(raw.cancelClaimStatus),
    dispute_open: raw.dispute_open === true || raw.disputeOpen === true,
    created_at: strOrNull(raw.created_at) ?? strOrNull(raw.createdAt),
    overdue: typeof raw.overdue === 'boolean' ? raw.overdue : null,
    property_name:
      strOrNull(raw.property_name) ??
      strOrNull(raw.propertyName) ??
      (property ? strOrNull(property.name) ?? strOrNull(property.title) : null),
    check_in:
      (strOrNull(raw.check_in) ?? strOrNull(raw.checkIn) ?? (booking ? strOrNull(booking.check_in) : null))?.slice(0, 10) ??
      null,
    check_out:
      (strOrNull(raw.check_out) ?? strOrNull(raw.checkOut) ?? (booking ? strOrNull(booking.check_out) : null))?.slice(0, 10) ??
      null,
  };
}

/**
 * Commissione scaduta: stato 'due', oltre due_at + giorni di tolleranza, nessun bonifico dichiarato
 * (stessa regola di isDueOverdue del sito). Se il server manda `overdue` vale quello.
 */
export function dueIsOverdue(due: HostDue, graceDays: number, now: number = Date.now()): boolean {
  if (due.overdue !== null) return due.overdue;
  if (due.status !== 'due' || due.declared_at || !due.due_at) return false;
  const dueMs = Date.parse(due.due_at);
  if (!Number.isFinite(dueMs)) return false;
  return now > dueMs + Math.max(0, graceDays) * 86400000;
}

const PAY_LINK_RE = /\/bookings\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/pay\b/i;

/** id della prenotazione se il testo contiene il link di pagamento /bookings/<id>/pay (messaggio di sistema). */
export function extractPayLinkBookingId(text: string | null | undefined): string | null {
  if (typeof text !== 'string' || !text) return null;
  const m = text.match(PAY_LINK_RE);
  return m ? m[1].toLowerCase() : null;
}

/** URL https di un checkout (il foglio accetta solo https). */
function checkoutUrlOrThrow(res: unknown): string {
  const url = isRecord(res) && typeof res.url === 'string' ? res.url : '';
  if (!/^https:\/\//i.test(url)) throw new Error('Link di pagamento non disponibile. Riprova.');
  return url;
}

// ──────────────────────────────────────────────────────────────────────────
// Service
// ──────────────────────────────────────────────────────────────────────────

export class BookingsService {
  /** Pagina pubblica della struttura sul sito. */
  static propertyWebsiteUrl(propertyId: string): string {
    return `${config.website.baseUrl}/properties/${encodeURIComponent(propertyId)}`;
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
   * Richiesta di prenotazione all'host: flusso del sito per gli utenti registrati
   * (app/properties/[id]/page.tsx → handleBooking), qualunque sia il booking_type dell'host.
   * Messaggio con booking_request_data (POST /api/messages) + email a host/ospite/admin
   * (POST /api/booking/notify-request, best effort). Restituisce l'id del messaggio.
   * `propertyName` = properties.name (salvato in booking_request_data come sul sito);
   * `displayName` = nome mostrato, usato nel testo del messaggio.
   */
  static async sendBookingRequest(params: {
    ownerId: string;
    propertyId: string;
    propertyName: string;
    displayName?: string;
    checkIn: string;
    checkOut: string;
    guests: number;
    totalPrice: number;
    /** Slug del link referral /r/<slug> da cui arriva l'ospite (come ?ref_slug= sul sito); null se assente */
    referralSlug?: string | null;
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
    // Stesso testo del sito (app/properties/[id]/page.tsx), date come toLocaleDateString('it-IT')
    const content = `Nuova richiesta di prenotazione per "${params.displayName || params.propertyName}"

Check-in: ${formatDateNumericIt(params.checkIn)}
Check-out: ${formatDateNumericIt(params.checkOut)}
Notti: ${nights}
Ospiti: ${params.guests}
Totale: €${bookingRequestData.total_price.toFixed(2)}

Clicca su "Accetta" o "Rifiuta" per rispondere alla richiesta.`;

    const res = await apiPost<{ message?: { id?: string } }>('/api/messages', {
      receiverId: params.ownerId,
      content,
      bookingRequestData,
      // Il server lo salva sul messaggio; all'accettazione vale solo se il link è attivo, dell'host
      // e della struttura (app/api/bookings/accept)
      bookingReferralSlug: referralSlugOrNull(params.referralSlug),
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
   * Collega all'account le prenotazioni pagate come ospite sul sito (checkout dal link dell'host,
   * pending_guest_bookings) con la stessa email verificata dell'account.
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
    const data = await selectBookingsWithFallback((columns) =>
      supabase
        .from('bookings')
        .select(columns)
        .eq('traveler_id', userId)
        .order('check_in', { ascending: false })
        .limit(200)
    );
    return sortBookings(((data || []) as Record<string, unknown>[]).map((row) => toBooking(row, userId)));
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

    const data = await selectBookingsWithFallback((columns) =>
      supabase
        .from('bookings')
        .select(columns)
        .in('property_id', propertyIds)
        .order('check_in', { ascending: false })
        .limit(300)
    );
    const bookings = ((data || []) as Record<string, unknown>[]).map((row) => toBooking(row, hostId));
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

  /**
   * Dettaglio prenotazione (RLS: viaggiatore o host), con l'ospite. null se non trovata/non visibile.
   * `viewerId`: utente che guarda (il proprietario vede anche le foto non ancora approvate).
   */
  static async getBooking(bookingId: string, viewerId?: string | null): Promise<Booking | null> {
    const data = await selectBookingsWithFallback((columns) =>
      supabase.from('bookings').select(columns).eq('id', bookingId).maybeSingle()
    );
    if (!data) return null;
    const booking = toBooking(data as Record<string, unknown>, viewerId);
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

  // ────────────────────────────────────────────────────────────────────────
  // Soggiorni a pagamento (SPEC §5): il prezzo lo calcola solo il server
  // ────────────────────────────────────────────────────────────────────────

  /** Preventivo firmato (POST /api/bookings/quote). Lancia ApiError (400 validation, 429…). */
  static async quoteStay(input: StayQuoteInput, opts: { signal?: AbortSignal } = {}): Promise<StayServerQuote> {
    const res = await apiPost<unknown>(
      '/api/bookings/quote',
      { propertyId: input.propertyId, checkIn: input.checkIn, checkOut: input.checkOut, guests: input.guests },
      { signal: opts.signal }
    );
    const quote = normalizeStayQuote(res);
    if (!quote) throw new Error('Preventivo non disponibile. Riprova.');
    return quote;
  }

  /**
   * Invia la richiesta con il preventivo firmato (POST /api/bookings/request).
   * 409 conflict → ApiError con il nuovo preventivo (quoteFromError). Se la route non è ancora
   * pubblicata e `legacyFallback` è dato, usa il flusso storico (/api/messages): il server
   * ricalcola comunque il prezzo con quoteStay (SPEC §5.2 punto 2).
   */
  static async requestStay(
    input: StayRequestInput,
    legacyFallback?: { ownerId: string; propertyName: string; displayName?: string; totalPriceEur: number }
  ): Promise<StayRequestResult> {
    const body: Record<string, unknown> = {
      propertyId: input.propertyId,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      guests: input.guests,
      quoteVersion: input.quoteVersion,
      quoteToken: input.quoteToken,
    };
    const message = (input.message ?? '').trim();
    if (message) body.message = message.slice(0, 1000);
    const refSlug = referralSlugOrNull(input.refSlug);
    if (refSlug) body.refSlug = refSlug;
    try {
      const res = await apiPost<unknown>('/api/bookings/request', body);
      const r: Record<string, unknown> = isRecord(res) ? res : {};
      const messageId =
        pickString(r, 'messageId', 'message_id') ?? (isRecord(r.message) ? pickString(r.message, 'id') : null);
      if (!messageId) throw new Error('Richiesta non inviata: risposta del server non valida.');
      return { messageId, conversationId: pickString(r, 'conversationId', 'conversation_id'), legacy: false };
    } catch (err) {
      if (legacyFallback && isRouteMissing(err)) {
        const messageId = await BookingsService.sendBookingRequest({
          ownerId: legacyFallback.ownerId,
          propertyId: input.propertyId,
          propertyName: legacyFallback.propertyName,
          displayName: legacyFallback.displayName,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          guests: input.guests,
          totalPrice: legacyFallback.totalPriceEur,
          referralSlug: refSlug,
        });
        return { messageId, conversationId: null, legacy: true };
      }
      throw err;
    }
  }

  /**
   * Accetta una richiesta (host): POST /api/bookings/accept { messageId, method, iban?, confirmReprice? }.
   * Risposta { bookingId, checkoutUrl? }; tollera anche la risposta storica (payment_flow, booking).
   * Errori 409: conflict (+ quote), already_handled, dates_taken, host_not_ready (+ missing),
   * offline_suspended; 400 validation (IBAN non valido).
   */
  static async acceptStay(input: AcceptStayInput): Promise<AcceptStayResult> {
    const body: Record<string, unknown> = { messageId: input.messageId, method: input.method };
    const iban = (input.iban ?? '').replace(/\s+/g, '').toUpperCase();
    if (input.method === 'offline' && iban) body.iban = iban;
    if (input.confirmReprice) body.confirmReprice = true;
    const res = await apiPost<unknown>('/api/bookings/accept', body);
    const r: Record<string, unknown> = isRecord(res) ? res : {};
    const bookingId =
      pickString(r, 'bookingId', 'booking_id') ?? (isRecord(r.booking) ? pickString(r.booking, 'id') : null);
    const checkoutUrl = pickString(r, 'checkoutUrl', 'checkout_url');
    const flow = pickString(r, 'method', 'paymentMethod', 'payment_method', 'payment_flow');
    const method: AcceptMethod =
      flow === 'stripe' ? 'stripe' : flow === 'offline' || flow === 'manual' ? 'offline' : input.method;
    return { bookingId, checkoutUrl, method };
  }

  /** Prenotazioni collegate a richieste di prenotazione (booking_request_message_id), per id messaggio. */
  static async getBookingsByRequestMessageIds(messageIds: string[], viewerId?: string | null): Promise<Record<string, Booking>> {
    const ids = Array.from(new Set(messageIds.filter(Boolean)));
    if (ids.length === 0) return {};
    const data = await selectBookingsWithFallback((columns) =>
      supabase.from('bookings').select(columns).in('booking_request_message_id', ids.slice(0, 100))
    );
    const map: Record<string, Booking> = {};
    ((data || []) as Record<string, unknown>[]).forEach((row) => {
      const b = toBooking(row, viewerId);
      if (b.booking_request_message_id) map[b.booking_request_message_id] = b;
    });
    return map;
  }

  /** Prenotazioni per id (RLS: viaggiatore o proprietario), es. i link di pagamento in chat. */
  static async getBookingsByIds(bookingIds: string[], viewerId?: string | null): Promise<Record<string, Booking>> {
    const ids = Array.from(new Set(bookingIds.filter(Boolean)));
    if (ids.length === 0) return {};
    const data = await selectBookingsWithFallback((columns) =>
      supabase.from('bookings').select(columns).in('id', ids.slice(0, 100))
    );
    const map: Record<string, Booking> = {};
    ((data || []) as Record<string, unknown>[]).forEach((row) => {
      const b = toBooking(row, viewerId);
      map[b.id] = b;
    });
    return map;
  }

  /**
   * Thread della chat con i dati delle richieste di prenotazione (GET /api/messages?view=conversation):
   * messaggi per la lista + richieste per id messaggio (card con stato e azioni).
   */
  static async getConversationThread(otherUserId: string): Promise<{
    messages: Message[];
    requests: Record<string, BookingRequestMessage>;
  }> {
    const res = await apiGet<{ messages?: Array<Record<string, unknown>> }>('/api/messages', {
      view: 'conversation',
      with: otherUserId,
    });
    const messages: Message[] = [];
    const requests: Record<string, BookingRequestMessage> = {};
    for (const m of res?.messages || []) {
      if (typeof m.id !== 'string') continue;
      messages.push({
        id: m.id,
        sender_id: (m.sender_id as string | null) ?? null,
        recipient_id: String(m.receiver_id ?? ''),
        content: typeof m.content === 'string' ? m.content : '',
        is_read: m.read === true,
        created_at: String(m.created_at ?? ''),
      });
      const data = m.booking_request_data ? toRequestData(m.booking_request_data) : null;
      if (data) {
        requests[m.id] = {
          id: m.id,
          sender_id: (m.sender_id as string | null) ?? null,
          receiver_id: (m.receiver_id as string | null) ?? null,
          created_at: String(m.created_at ?? ''),
          status: toRequestStatus(m.booking_request_status),
          data,
          sender: single(m.sender as BookingRequestMessage['sender'] | BookingRequestMessage['sender'][]),
          receiver: single(m.receiver as BookingRequestMessage['receiver'] | BookingRequestMessage['receiver'][]),
        };
      }
    }
    return { messages, requests };
  }

  /** Link di pagamento della prenotazione (solo l'ospite): POST /api/bookings/[id]/checkout → { url }. */
  static async createStayCheckout(bookingId: string, appReturnUrl?: string): Promise<string> {
    const body: Record<string, string> = {};
    if (appReturnUrl) body.appReturnUrl = appReturnUrl;
    const res = await apiPost<unknown>(`/api/bookings/${encodeURIComponent(bookingId)}/checkout`, body);
    return checkoutUrlOrThrow(res);
  }

  /** Annulla (ospite o host): POST /api/bookings/[id]/cancel { reason }. 403 = non consentito dall'app. */
  static async cancelStay(bookingId: string, reason: string): Promise<void> {
    await apiPost(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
      reason: reason.trim().slice(0, 500) || 'cancelled_from_app',
    });
  }

  /** Recensione (solo il viaggiatore, dopo il check-out, una per prenotazione): POST /api/reviews. */
  static async submitReview(input: { bookingId: string; rating: number; comment: string }): Promise<void> {
    const rating = Math.round(input.rating);
    if (!(rating >= 1 && rating <= 5)) throw new Error('Valutazione non valida.');
    await apiPost('/api/reviews', {
      bookingId: input.bookingId,
      rating,
      comment: input.comment.trim().slice(0, 2000),
    });
  }

  /** Recensione già lasciata dall'utente per la prenotazione (sola lettura); null se assente o non leggibile. */
  static async getMyReview(
    bookingId: string,
    userId: string
  ): Promise<{ rating: number; comment: string | null; created_at: string | null } | null> {
    try {
      const { data, error } = await supabase
        .from('reviews')
        .select('rating, comment, created_at')
        .eq('booking_id', bookingId)
        .eq('reviewer_id', userId)
        .maybeSingle();
      if (error || !data) return null;
      const row = data as { rating?: unknown; comment?: unknown; created_at?: unknown };
      const rating = intOrNull(row.rating);
      if (rating === null) return null;
      return {
        rating,
        comment: typeof row.comment === 'string' ? row.comment : null,
        created_at: typeof row.created_at === 'string' ? row.created_at : null,
      };
    } catch {
      return null;
    }
  }

  /**
   * Stato aggiuntivo dal server (GET /api/bookings/[id]): domanda "hai soggiornato?" in attesa e
   * recensione già lasciata. Campi facoltativi: null se la route non li fornisce o non risponde.
   */
  static async getBookingServerState(bookingId: string): Promise<{ stayCheckPending: boolean | null; reviewed: boolean | null }> {
    try {
      const res = await apiGet<unknown>(`/api/bookings/${encodeURIComponent(bookingId)}`);
      const r: Record<string, unknown> = isRecord(res) ? res : {};
      const stayCheck = isRecord(r.stayCheck) ? r.stayCheck : null;
      const pending =
        typeof r.stayCheckPending === 'boolean'
          ? r.stayCheckPending
          : typeof r.stay_check_pending === 'boolean'
            ? r.stay_check_pending
            : stayCheck && typeof stayCheck.pending === 'boolean'
              ? stayCheck.pending
              : null;
      const reviewed =
        typeof r.reviewed === 'boolean' ? r.reviewed : typeof r.hasReview === 'boolean' ? r.hasReview : null;
      return { stayCheckPending: pending, reviewed };
    } catch {
      return { stayCheckPending: null, reviewed: null };
    }
  }

  /** Risposta dell'ospite a "hai soggiornato?" (SPEC §5.5): POST /api/bookings/[id]/stay-check { answer }. */
  static async answerStayCheck(bookingId: string, answer: 'stayed' | 'not_stayed'): Promise<void> {
    await apiPost(`/api/bookings/${encodeURIComponent(bookingId)}/stay-check`, { answer });
  }

  /** Commissioni dell'host sulle prenotazioni con bonifico: GET /api/host/dues. */
  static async getHostDues(): Promise<HostDuesSummary> {
    const res = await apiGet<unknown>('/api/host/dues');
    const r: Record<string, unknown> = isRecord(res) ? res : {};
    const list = Array.isArray(res) ? res : Array.isArray(r.dues) ? r.dues : Array.isArray(r.items) ? r.items : [];
    const dues = list.map(normalizeDue).filter((d): d is HostDue => d !== null);
    const grace = intOrNull(r.graceDays ?? r.grace_days);
    return { dues, graceDays: grace !== null && grace >= 0 ? grace : 0 };
  }

  /** Pagamento con carta di una commissione: POST /api/host/dues/[id]/checkout → { url }. */
  static async createDueCheckout(dueId: string, appReturnUrl?: string): Promise<string> {
    const body: Record<string, string> = {};
    if (appReturnUrl) body.appReturnUrl = appReturnUrl;
    const res = await apiPost<unknown>(`/api/host/dues/${encodeURIComponent(dueId)}/checkout`, body);
    return checkoutUrlOrThrow(res);
  }

  /** "Ho fatto un bonifico": POST /api/host/dues/[id]/bank-transfer { reference } (max 140). */
  static async declareDueBankTransfer(dueId: string, reference: string): Promise<void> {
    const clean = reference.trim().slice(0, 140);
    if (!clean) throw new Error('Riferimento mancante.');
    await apiPost(`/api/host/dues/${encodeURIComponent(dueId)}/bank-transfer`, { reference: clean });
  }
}

/**
 * Pagamento della prenotazione nel foglio del browser (SPEC §0.6, acquisto di un servizio reale):
 * prepareCheckout → POST /api/bookings/[id]/checkout { appReturnUrl } → openCheckout(kind 'stay').
 * Lancia ApiError (creazione del link) o CheckoutSheetError (apertura del foglio).
 */
export async function payStayBooking(bookingId: string, viewerId?: string | null): Promise<OpenCheckoutResult> {
  const launch = await prepareCheckout();
  const url = await BookingsService.createStayCheckout(bookingId, launch.appReturnUrl);
  return openCheckout({
    url,
    kind: 'stay',
    id: bookingId,
    mode: launch.mode,
    appReturnUrl: launch.appReturnUrl,
    isDone: async () => {
      const b = await BookingsService.getBooking(bookingId, viewerId);
      if (!b) return false;
      return b.payment_status === 'paid' || (b.payment_status === null && b.status === 'confirmed');
    },
  });
}

/** Pagamento con carta di una commissione dell'host (kind 'stay_due'). */
export async function payHostDue(dueId: string): Promise<OpenCheckoutResult> {
  const launch = await prepareCheckout();
  const url = await BookingsService.createDueCheckout(dueId, launch.appReturnUrl);
  return openCheckout({
    url,
    kind: 'stay_due',
    id: dueId,
    mode: launch.mode,
    appReturnUrl: launch.appReturnUrl,
    isDone: async () => {
      const summary = await BookingsService.getHostDues();
      return summary.dues.some((d) => d.id === dueId && d.status === 'paid');
    },
  });
}

/**
 * IBAN plausibile (formato + controllo mod-97, come lib/stays/iban.ts del sito). Il server
 * resta l'unica barriera: qui serve solo a evitare un giro inutile.
 */
export function isPlausibleIban(value: string): boolean {
  const iban = value.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    const digits = code >= 65 && code <= 90 ? String(code - 55) : ch;
    for (const d of digits) {
      remainder = (remainder * 10 + (d.charCodeAt(0) - 48)) % 97;
    }
  }
  return remainder === 1;
}

export default BookingsService;
