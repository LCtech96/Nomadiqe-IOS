/**
 * Helper di presentazione dei soggiorni a pagamento (P3): messaggi d'errore per codice,
 * esito del foglio di pagamento, etichette di stato di prenotazioni e commissioni.
 * Nessun importo calcolato qui: arrivano tutti dal server.
 */

import { isApiError } from '../../services/api';
import { CheckoutSheetError, type OpenCheckoutResult } from '../../services/payments/checkoutSheet';
import {
  dueIsOverdue,
  formatDateIt,
  stayDisplayState,
  stayErrorCode,
  todayIso,
  type Booking,
  type HostDue,
} from '../../services/bookings.service';
import type { RevenueKey, RevenueLocale, RevenueT } from '../../i18n/revenue';
import type { Tone } from './bookingUi';

const CODE_KEYS: Record<string, RevenueKey> = {
  validation: 'stays.errValidation',
  forbidden: 'stays.errForbidden',
  not_found: 'stays.errNotFound',
  conflict: 'stays.errConflict',
  dates_taken: 'stays.errDatesTaken',
  already_handled: 'stays.errAlreadyHandled',
  already_paid: 'stays.errAlreadyPaid',
  host_not_ready: 'stays.errHostNotReady',
  offline_suspended: 'stays.errOfflineSuspended',
  gone: 'stays.errGone',
  rate_limited: 'stays.errRateLimited',
  payment_expired: 'stays.errPaymentExpired',
};

function serverMessage(err: { message?: string }): string | null {
  const msg = typeof err.message === 'string' ? err.message.trim() : '';
  if (!msg || /^Errore HTTP \d+$/.test(msg)) return null;
  return msg;
}

/**
 * Messaggio leggibile per un errore delle route §5 (busta { error: { code, message } }),
 * del foglio di pagamento o della rete.
 */
export function stayErrorMessage(err: unknown, t: RevenueT, fallback?: string): string {
  if (err instanceof CheckoutSheetError) {
    if (err.code === 'already_open') return t('common.paymentAlreadyOpen');
    return err.message || t('common.paymentOpenError');
  }
  if (isApiError(err)) {
    if (err.status === 0) return t('common.networkError');
    if (err.status === 401) return t('stays.errSessionExpired');
    const code = stayErrorCode(err);
    // Per i dati non validi il testo del server è più preciso (es. IBAN non valido)
    if (code === 'validation') return serverMessage(err) ?? t('stays.errValidation');
    if (code && CODE_KEYS[code]) return t(CODE_KEYS[code]);
    if (err.status === 410) return t('stays.errGone');
    if (err.status === 429) return t('stays.errRateLimited');
    return serverMessage(err) ?? fallback ?? t('common.genericError');
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback ?? t('common.genericError');
}

/** Titolo e testo dell'esito del foglio di pagamento; `ok` = pagamento confermato dal server. */
export function checkoutOutcomeMessage(
  result: OpenCheckoutResult,
  t: RevenueT
): { ok: boolean; title: string; message: string } {
  switch (result.outcome) {
    case 'success':
      return { ok: true, title: t('common.paymentSuccess'), message: t('stays.paymentConfirmed') };
    case 'pending':
      return { ok: false, title: t('common.paymentVerifying'), message: t('common.paymentPending') };
    case 'cancel':
      return { ok: false, title: t('common.paymentCancelled'), message: '' };
    default:
      if (result.status === 'expired') {
        return { ok: false, title: t('common.paymentDismissed'), message: t('common.paymentExpired') };
      }
      return { ok: false, title: t('common.paymentDismissed'), message: '' };
  }
}

/** Etichetta e colore dello stato di una prenotazione (anche pagamento e bonifico). */
export function stayStatusInfo(b: Booking, t: RevenueT): { label: string; tone: Tone } {
  const isPast = !!b.check_out && b.check_out < todayIso();
  switch (stayDisplayState(b)) {
    case 'awaiting_payment':
      return { label: t('stays.statusToPay'), tone: 'warning' };
    case 'payment_expired':
      return { label: t('stays.statusPaymentExpired'), tone: 'neutral' };
    case 'confirmed':
      return isPast ? { label: t('stays.statusPast'), tone: 'neutral' } : { label: t('stays.statusConfirmed'), tone: 'success' };
    case 'offline':
      return isPast
        ? { label: t('stays.statusPast'), tone: 'neutral' }
        : { label: t('stays.statusConfirmedOffline'), tone: 'info' };
    case 'cancelled':
      return { label: t('stays.statusCancelled'), tone: 'error' };
    case 'expired':
      return { label: t('stays.statusExpired'), tone: 'neutral' };
    case 'refunded':
      return { label: t('stays.statusRefunded'), tone: 'error' };
    case 'partially_refunded':
      return { label: t('stays.statusPartiallyRefunded'), tone: 'warning' };
    case 'completed':
      return { label: t('stays.statusCompleted'), tone: 'neutral' };
    default:
      return { label: t('stays.statusPending'), tone: 'warning' };
  }
}

/** Data e ora di una scadenza (fuso di Roma, come il server); ripiego sulla sola data. */
export function formatDueDateTime(iso: string | null | undefined, locale: RevenueLocale): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return formatDateIt(iso);
  try {
    return new Intl.DateTimeFormat(locale === 'it' ? 'it-IT' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Rome',
    }).format(new Date(ms));
  } catch {
    return formatDateIt(iso);
  }
}

/** Solo la data (fuso di Roma) di un timestamp. */
export function formatDateOnly(iso: string | null | undefined, locale: RevenueLocale): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return formatDateIt(iso);
  try {
    return new Intl.DateTimeFormat(locale === 'it' ? 'it-IT' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Europe/Rome',
    }).format(new Date(ms));
  } catch {
    return formatDateIt(iso);
  }
}

/** Etichetta e colore dello stato di una commissione (overdue derivato, SPEC §0.4). */
export function dueStatusInfo(due: HostDue, graceDays: number, t: RevenueT): { label: string; tone: Tone } {
  switch (due.status) {
    case 'paid':
      return { label: t('stays.dueStatusPaid'), tone: 'success' };
    case 'waived':
      return { label: t('stays.dueStatusWaived'), tone: 'neutral' };
    case 'void':
      return { label: t('stays.dueStatusVoid'), tone: 'neutral' };
    default:
      return dueIsOverdue(due, graceDays)
        ? { label: t('stays.dueStatusOverdue'), tone: 'error' }
        : { label: t('stays.dueStatusDue'), tone: 'warning' };
  }
}
