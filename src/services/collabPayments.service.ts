/**
 * Quota di servizio + cauzione delle collaborazioni host ↔ creator (P5, SPEC §6).
 *
 * Route del sito (Bearer dell'app via services/api.ts), chiamate così come sono:
 *   GET  /api/collaborations/payment-preview?targetId=&startDate=&endDate=
 *   GET  /api/collaborations/[id]/payment
 *   POST /api/collaborations/[id]/payment/checkout { appReturnUrl?, paymentId? } → { url }
 *   POST /api/collaborations/[id]/payment/sync → { status }
 *   GET  /api/collaborations/[id]/delivery
 *   POST /api/collaborations/[id]/delivery { items }            (1–20, solo https)
 *   POST /api/collaborations/[id]/delivery/review { action, reason?, days? }
 *   POST /api/upload/cloudinary (screenshot della consegna)
 *
 * Gli importi li calcola SEMPRE il server (SPEC §0.2): qui si leggono e si mostrano.
 * Il pagamento passa da services/payments/checkoutSheet (kind 'collab', id = riga
 * collaboration_payments).
 */

import { apiGet, apiPost, isApiError } from './api';
import { OnboardingService } from './onboarding.service';
import {
  openCheckout,
  prepareCheckout,
  type OpenCheckoutResult,
} from './payments/checkoutSheet';
import type { RevenueT } from '../i18n/revenue';

// ---------------------------------------------------------------------------
// Tipi
// ---------------------------------------------------------------------------

export const COLLAB_PAYMENT_STATUSES = [
  'quoted',
  'unpaid',
  'paid',
  'refund_pending',
  'refunded',
  'refund_failed',
  'forfeit_pending',
  'forfeited',
  'settled',
  'void',
] as const;
export type CollabPaymentStatus = (typeof COLLAB_PAYMENT_STATUSES)[number];

export const COLLAB_DELIVERY_STATUSES = ['awaiting', 'submitted', 'disputed', 'confirmed', 'missed'] as const;
export type CollabDeliveryStatus = (typeof COLLAB_DELIVERY_STATUSES)[number];

export type CollabPaymentKind = 'fee_deposit' | 'deposit_topup' | 'paid_collab';

/** `paymentPreview` del dettaglio / GET payment-preview. */
export interface CollabPaymentPreview {
  applies: boolean;
  feeCents: number;
  depositCents: number;
  totalCents: number;
  nights: number;
  projectedDeliveryDeadlineAt: string | null;
  autoConfirmDays: number;
  depositUnitCents: number | null;
  depositNightsPerUnit: number | null;
}

export interface CollabTopupInfo {
  id: string;
  status: CollabPaymentStatus;
  nights: number;
  depositCents: number;
  totalCents: number;
  dueAt: string | null;
  paidAt: string | null;
  refundedCents: number;
}

export interface CollabDeliveryItem {
  id: string;
  kind: 'link' | 'screenshot';
  url: string;
  platform: string | null;
  note: string | null;
  createdAt: string | null;
}

/** GET /api/collaborations/[id]/payment (e `payment` del dettaglio e della lista). */
export interface CollabPaymentInfo {
  id: string | null;
  kind: CollabPaymentKind;
  status: CollabPaymentStatus;
  voidReason: string | null;
  deliveryStatus: CollabDeliveryStatus;
  nights: number;
  feeCents: number;
  depositCents: number;
  totalCents: number;
  dueAt: string | null;
  paidAt: string | null;
  /** scadenza effettiva dopo il pagamento, prima quella prevista */
  deliveryDeadlineAt: string | null;
  deliverySubmittedAt: string | null;
  autoConfirmAt: string | null;
  autoConfirmDays: number;
  refundedCents: number;
  depositHeldCents: number | null;
  disputeOpen: boolean;
  adminReviewRequired: boolean;
  disputeCount: number;
  maxHostDisputes: number | null;
  disputeReason: string | null;
  extensionDaysTotal: number;
  maxExtensionDays: number | null;
  /** il creator deve pagare ora (quota + cauzione, oppure un supplemento) */
  payable: boolean;
  payablePaymentId: string | null;
  payableAmountCents: number;
  payableDueAt: string | null;
  payableIsTopup: boolean;
  payableNights: number;
  pendingTopup: CollabTopupInfo | null;
  topups: CollabTopupInfo[];
  items: CollabDeliveryItem[];
}

export type CollabSide = 'creator' | 'host';

export type DeliveryReviewAction = 'confirm' | 'dispute' | 'extend';

export interface DeliveryItemInput {
  kind: 'link' | 'screenshot';
  url: string;
  platform?: string;
  note?: string;
}

export type CollabPaymentNextAction = 'pay' | 'pay_topup' | 'wait_payment' | 'deliver' | 'review' | null;

export const DELIVERY_MAX_ITEMS = 20;
export const DELIVERY_MAX_NOTE = 1000;
export const DELIVERY_MAX_URL = 2048;

// ---------------------------------------------------------------------------
// Lettura tollerante (camelCase o snake_case, oggetto nudo o incapsulato)
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function num(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') return Number(v);
  return NaN;
}

function int(v: unknown, fallback = 0): number {
  const n = num(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function intOrNull(v: unknown): number | null {
  const n = num(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}

function pick(o: Obj, ...keys: string[]): unknown {
  for (const k of keys) {
    if (o[k] !== undefined) return o[k];
  }
  return undefined;
}

function isPaymentStatus(v: unknown): v is CollabPaymentStatus {
  return typeof v === 'string' && (COLLAB_PAYMENT_STATUSES as readonly string[]).includes(v);
}

function isDeliveryStatus(v: unknown): v is CollabDeliveryStatus {
  return typeof v === 'string' && (COLLAB_DELIVERY_STATUSES as readonly string[]).includes(v);
}

export function parseCollabPaymentPreview(raw: unknown): CollabPaymentPreview | null {
  const o = isObj(raw) && isObj(raw.paymentPreview) ? raw.paymentPreview : raw;
  if (!isObj(o) || typeof o.applies !== 'boolean') return null;
  const fee = int(pick(o, 'feeCents', 'fee_cents'));
  const deposit = int(pick(o, 'depositCents', 'deposit_cents'));
  return {
    applies: o.applies === true,
    feeCents: fee,
    depositCents: deposit,
    totalCents: int(pick(o, 'totalCents', 'total_cents'), fee + deposit),
    nights: int(o.nights),
    projectedDeliveryDeadlineAt: str(pick(o, 'projectedDeliveryDeadlineAt', 'projected_delivery_deadline_at')),
    autoConfirmDays: int(pick(o, 'autoConfirmDays', 'auto_confirm_days'), 7),
    depositUnitCents: intOrNull(pick(o, 'depositUnitCents', 'deposit_unit_cents')),
    depositNightsPerUnit: intOrNull(pick(o, 'depositNightsPerUnit', 'deposit_nights_per_unit')),
  };
}

function parseTopup(raw: unknown): CollabTopupInfo | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id);
  const status = raw.status;
  if (!id || !isPaymentStatus(status)) return null;
  const deposit = int(pick(raw, 'depositCents', 'deposit_cents'));
  return {
    id,
    status,
    nights: int(raw.nights),
    depositCents: deposit,
    totalCents: int(pick(raw, 'totalCents', 'total_cents'), deposit),
    dueAt: str(pick(raw, 'dueAt', 'due_at')),
    paidAt: str(pick(raw, 'paidAt', 'paid_at')),
    refundedCents: int(pick(raw, 'refundedCents', 'refunded_cents')),
  };
}

export function parseCollabDeliveryItems(raw: unknown): CollabDeliveryItem[] {
  const list: unknown[] = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.items) ? raw.items : [];
  const out: CollabDeliveryItem[] = [];
  list.forEach((it, i) => {
    if (!isObj(it)) return;
    const url = str(it.url);
    if (!url) return;
    out.push({
      id: str(it.id) ?? `item-${i}`,
      kind: it.kind === 'screenshot' ? 'screenshot' : 'link',
      url,
      platform: str(it.platform),
      note: str(it.note),
      createdAt: str(pick(it, 'createdAt', 'created_at')),
    });
  });
  return out;
}

/** Pagamento da oggetto nudo o `{ payment }`; null = nessuna riga. */
export function parseCollabPayment(raw: unknown): CollabPaymentInfo | null {
  const o = isObj(raw) && 'payment' in raw ? raw.payment : raw;
  if (!isObj(o)) return null;
  const status = o.status;
  if (!isPaymentStatus(status)) return null;
  const kindRaw = o.kind;
  const kind: CollabPaymentKind =
    kindRaw === 'deposit_topup' || kindRaw === 'paid_collab' || kindRaw === 'fee_deposit' ? kindRaw : 'fee_deposit';
  const deliveryRaw = pick(o, 'deliveryStatus', 'delivery_status');
  const deliveryStatus: CollabDeliveryStatus = isDeliveryStatus(deliveryRaw) ? deliveryRaw : 'awaiting';
  const fee = int(pick(o, 'feeCents', 'fee_cents'));
  const deposit = int(pick(o, 'depositCents', 'deposit_cents'));
  const total = int(pick(o, 'totalCents', 'total_cents'), fee + deposit);
  const topups = (Array.isArray(o.topups) ? o.topups : [])
    .map(parseTopup)
    .filter((t): t is CollabTopupInfo => !!t);
  const pendingTopup =
    parseTopup(pick(o, 'pendingTopup', 'pending_topup')) ?? topups.find((t) => t.status === 'unpaid') ?? null;
  const id = str(o.id);

  const payableFlag = o.payable;
  const mainPayable = status === 'unpaid';
  const topupPayable = status !== 'void' && !!pendingTopup && pendingTopup.status === 'unpaid';
  const payable = typeof payableFlag === 'boolean' ? payableFlag : mainPayable || topupPayable;
  const payablePaymentId =
    str(pick(o, 'payablePaymentId', 'payable_payment_id')) ??
    (payable ? (mainPayable ? id : pendingTopup?.id ?? null) : null);
  const payableIsTopup =
    payable && !mainPayable && !!pendingTopup && (!payablePaymentId || payablePaymentId === pendingTopup.id);
  const payableAmountCents = int(
    pick(o, 'payableAmountCents', 'payable_amount_cents'),
    payable ? (payableIsTopup && pendingTopup ? pendingTopup.totalCents : total) : 0
  );
  const payableDueAt =
    str(pick(o, 'payableDueAt', 'payable_due_at')) ??
    (payable ? (payableIsTopup && pendingTopup ? pendingTopup.dueAt : str(pick(o, 'dueAt', 'due_at'))) : null);

  return {
    id,
    kind,
    status,
    voidReason: str(pick(o, 'voidReason', 'void_reason')),
    deliveryStatus,
    nights: int(o.nights),
    feeCents: fee,
    depositCents: deposit,
    totalCents: total,
    dueAt: str(pick(o, 'dueAt', 'due_at')),
    paidAt: str(pick(o, 'paidAt', 'paid_at')),
    deliveryDeadlineAt:
      str(pick(o, 'deliveryDeadlineAt', 'delivery_deadline_at')) ??
      str(pick(o, 'projectedDeliveryDeadlineAt', 'projected_delivery_deadline_at')),
    deliverySubmittedAt: str(pick(o, 'deliverySubmittedAt', 'delivery_submitted_at')),
    autoConfirmAt: str(pick(o, 'autoConfirmAt', 'auto_confirm_at')),
    autoConfirmDays: int(pick(o, 'autoConfirmDays', 'auto_confirm_days'), 7),
    refundedCents: int(pick(o, 'refundedCents', 'refunded_cents')),
    depositHeldCents: intOrNull(pick(o, 'depositHeldCents', 'deposit_held_cents')),
    disputeOpen: pick(o, 'disputeOpen', 'dispute_open') === true,
    adminReviewRequired: pick(o, 'adminReviewRequired', 'admin_review_required') === true,
    disputeCount: int(pick(o, 'disputeCount', 'dispute_count')),
    maxHostDisputes: intOrNull(pick(o, 'maxHostDisputes', 'max_host_disputes')),
    disputeReason: str(pick(o, 'disputeReason', 'dispute_reason')),
    extensionDaysTotal: int(pick(o, 'extensionDaysTotal', 'extension_days_total')),
    maxExtensionDays: intOrNull(pick(o, 'maxExtensionDays', 'max_extension_days')),
    payable,
    payablePaymentId,
    payableAmountCents,
    payableDueAt,
    payableIsTopup,
    payableNights: payableIsTopup && pendingTopup ? pendingTopup.nights : int(o.nights),
    pendingTopup,
    topups,
    items: parseCollabDeliveryItems(o.items),
  };
}

// ---------------------------------------------------------------------------
// Regole di presentazione (pure)
// ---------------------------------------------------------------------------

const PAID_STATUSES: readonly CollabPaymentStatus[] = [
  'paid',
  'refund_pending',
  'refunded',
  'refund_failed',
  'forfeit_pending',
  'forfeited',
  'settled',
];

/** Pagamento completato (la cauzione è o è stata trattenuta). */
export function isCollabPaymentPaidLike(p: Pick<CollabPaymentInfo, 'status'>): boolean {
  return PAID_STATUSES.includes(p.status);
}

/** Il creator può (ri)consegnare: cauzione pagata, consegna non confermata né mancata. */
export function canSubmitCollabDelivery(p: CollabPaymentInfo): boolean {
  return p.status === 'paid' && (p.deliveryStatus === 'awaiting' || p.deliveryStatus === 'disputed');
}

/** L'host ha una consegna da verificare. */
export function canReviewCollabDelivery(p: CollabPaymentInfo): boolean {
  return p.status === 'paid' && p.deliveryStatus === 'submitted';
}

/** Lato dell'utente in una collaborazione host ↔ creator (dai ruoli salvati). */
export function collabSideOf(
  viewerRole: 'initiator' | 'target',
  initiatorRole: string | null | undefined,
  targetRole: string | null | undefined
): CollabSide | null {
  const mine = viewerRole === 'initiator' ? initiatorRole : targetRole;
  return mine === 'creator' ? 'creator' : mine === 'host' ? 'host' : null;
}

/** Prossima azione dovuta a quota + cauzione (liste); null = vale l'etichetta del funnel. */
export function collabPaymentNextAction(
  p: CollabPaymentInfo | null,
  side: CollabSide | null,
  collabStatus: string | null | undefined
): CollabPaymentNextAction {
  if (!p || !side) return null;
  if (collabStatus === 'rejected' || collabStatus === 'cancelled' || collabStatus === 'expired') return null;
  if (p.payable) return side === 'creator' ? (p.payableIsTopup ? 'pay_topup' : 'pay') : 'wait_payment';
  if (side === 'creator' && canSubmitCollabDelivery(p) && (collabStatus === 'active' || collabStatus === 'completed')) {
    return 'deliver';
  }
  if (side === 'host' && canReviewCollabDelivery(p)) return 'review';
  return null;
}

/** Anteprima per l'avviso a partire da una riga 'quoted' (se il dettaglio non manda paymentPreview). */
export function previewFromQuotedPayment(p: CollabPaymentInfo | null): CollabPaymentPreview | null {
  if (!p || p.status !== 'quoted') return null;
  return {
    applies: true,
    feeCents: p.feeCents,
    depositCents: p.depositCents,
    totalCents: p.totalCents,
    nights: p.nights,
    projectedDeliveryDeadlineAt: p.deliveryDeadlineAt,
    autoConfirmDays: p.autoConfirmDays,
    depositUnitCents: null,
    depositNightsPerUnit: null,
  };
}

/**
 * Data (e ora) di scadenze e pagamenti nel fuso Europe/Rome, come le email del sito
 * (es. "19 marzo 2027" / "19 marzo, 18:30"). '—' se la data non è valida.
 */
export function formatCollabPayDate(
  iso: string | null | undefined,
  locale: 'it' | 'en',
  withTime = false
): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(locale === 'it' ? 'it-IT' : 'en-GB', {
      day: 'numeric',
      month: 'long',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }),
      timeZone: 'Europe/Rome',
    }).format(d);
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    const day = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    return withTime ? `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}` : day;
  }
}

/** Giorno "YYYY-MM-DD" senza spostamenti di fuso (es. "19 marzo 2027"). */
export function formatCollabPayDay(day: string | null | undefined, locale: 'it' | 'en'): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}/.test(day)) return '—';
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return formatCollabPayDate(new Date(Date.UTC(y, m - 1, d, 12)).toISOString(), locale);
}

/** https valido entro la lunghezza massima (stessa regola del server). */
export function isHttpsDeliveryUrl(value: string): boolean {
  const s = value.trim();
  if (!s || s.length > DELIVERY_MAX_URL) return false;
  return /^https:\/\/[^\s/$.?#][^\s]*$/i.test(s);
}

/** Messaggio da mostrare per un errore delle route (codice dell'envelope → testo). */
export function collabPaymentErrorMessage(err: unknown, t: RevenueT): string {
  if (isApiError(err)) {
    switch (err.code) {
      case 'dates_required':
        return t('collab.errorDatesRequired');
      case 'payment_required':
        return t('collab.errorPaymentRequired');
      case 'nothing_to_pay':
        return t('collab.errorNothingToPay');
      case 'already_paid':
        return t('collab.errorAlreadyPaid');
      case 'dispute_open':
        return t('collab.errorDisputeOpen');
      case 'admin_review_required':
        return t('collab.errorAdminReview');
      case 'rate_limited':
        return t('collab.errorRateLimited');
      case 'network_error':
      case 'timeout':
        return t('common.networkError');
      default:
        break;
    }
    if (err.status === 0) return t('common.networkError');
    if (err.message) return err.message;
  }
  const message = (err as Error)?.message;
  return message || t('common.genericError');
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

function collabPath(collabId: string, suffix = ''): string {
  return `/api/collaborations/${encodeURIComponent(collabId)}${suffix}`;
}

/** GET payment-preview (richiesta creator → host, prima che la collaborazione esista). */
export async function getCollabPaymentPreview(input: {
  hostId: string;
  startDate?: string | null;
  endDate?: string | null;
  signal?: AbortSignal;
}): Promise<CollabPaymentPreview | null> {
  const res = await apiGet<unknown>(
    '/api/collaborations/payment-preview',
    {
      targetId: input.hostId,
      startDate: input.startDate || undefined,
      endDate: input.endDate || undefined,
    },
    { signal: input.signal }
  );
  return parseCollabPaymentPreview(res);
}

/** GET …/payment. null = nessuna riga (404 o `payment: null`). */
export async function getCollabPayment(collabId: string): Promise<CollabPaymentInfo | null> {
  try {
    const res = await apiGet<unknown>(collabPath(collabId, '/payment'));
    return parseCollabPayment(res);
  } catch (err) {
    if (isApiError(err) && err.status === 404) return null;
    throw err;
  }
}

/** POST …/payment/checkout → URL della Checkout Stripe. */
export async function createCollabCheckout(
  collabId: string,
  opts: { appReturnUrl?: string; paymentId?: string | null } = {}
): Promise<string> {
  const body: Record<string, string> = {};
  if (opts.appReturnUrl) body.appReturnUrl = opts.appReturnUrl;
  if (opts.paymentId) body.paymentId = opts.paymentId;
  const res = await apiPost<{ url?: unknown } | null>(collabPath(collabId, '/payment/checkout'), body);
  const url = typeof res?.url === 'string' ? res.url : '';
  if (!/^https:\/\//i.test(url)) throw new Error('Link di pagamento non valido.');
  return url;
}

/** POST …/payment/sync → stato del pagamento (best effort: null in caso di errore). */
export async function syncCollabPayment(collabId: string): Promise<string | null> {
  try {
    const res = await apiPost<{ status?: unknown } | null>(collabPath(collabId, '/payment/sync'), {});
    return typeof res?.status === 'string' ? res.status : null;
  } catch {
    return null;
  }
}

/**
 * Paga la riga pagabile (quota + cauzione, oppure il supplemento) nel foglio Stripe in-app:
 * prepareCheckout → POST checkout { appReturnUrl, paymentId? } → openCheckout(kind 'collab').
 * Lancia ApiError (checkout rifiutata) o CheckoutSheetError (foglio non apribile).
 */
export async function payCollab(collabId: string, payment: CollabPaymentInfo): Promise<OpenCheckoutResult> {
  const launch = await prepareCheckout();
  const url = await createCollabCheckout(collabId, {
    appReturnUrl: launch.appReturnUrl,
    paymentId: payment.payableIsTopup ? payment.payablePaymentId : null,
  });
  return openCheckout({
    url,
    kind: 'collab',
    // id della riga collaboration_payments (SPEC §0.6); il dettaglio lo manda sempre
    id: payment.payablePaymentId ?? payment.id ?? collabId,
    mode: launch.mode,
    appReturnUrl: launch.appReturnUrl,
    isDone: async () => {
      await syncCollabPayment(collabId);
      const fresh = await getCollabPayment(collabId);
      return !!fresh && !fresh.payable && isCollabPaymentPaidLike(fresh);
    },
  });
}

export async function getCollabDeliveryItems(collabId: string): Promise<CollabDeliveryItem[]> {
  try {
    const res = await apiGet<unknown>(collabPath(collabId, '/delivery'));
    return parseCollabDeliveryItems(res);
  } catch (err) {
    if (isApiError(err) && err.status === 404) return [];
    throw err;
  }
}

/** Invia i nuovi contenuti (il server li aggiunge a quelli già consegnati). */
export async function submitCollabDelivery(collabId: string, items: DeliveryItemInput[]): Promise<void> {
  await apiPost(collabPath(collabId, '/delivery'), { items });
}

export async function reviewCollabDelivery(
  collabId: string,
  body: { action: DeliveryReviewAction; reason?: string; days?: number }
): Promise<void> {
  await apiPost(collabPath(collabId, '/delivery/review'), body);
}

/** Carica uno screenshot della consegna (cartella nomadiqe/collab-delivery) → URL https. */
export async function uploadCollabDeliveryScreenshot(
  uri: string,
  file?: { mimeType?: string | null; fileName?: string | null }
): Promise<string> {
  const url = await OnboardingService.uploadImage(uri, 'nomadiqe/collab-delivery', file);
  if (!/^https:\/\//i.test(url)) throw new Error('Upload non riuscito');
  return url;
}

export const CollabPaymentsService = {
  parseCollabPayment,
  parseCollabPaymentPreview,
  parseCollabDeliveryItems,
  getCollabPaymentPreview,
  getCollabPayment,
  createCollabCheckout,
  syncCollabPayment,
  payCollab,
  getCollabDeliveryItems,
  submitCollabDelivery,
  reviewCollabDelivery,
  uploadCollabDeliveryScreenshot,
};

export default CollabPaymentsService;
