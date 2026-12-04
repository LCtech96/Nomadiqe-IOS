/**
 * Admin Service - chiamate alle API admin del sito (/api/admin/*).
 *
 * Wrapper sottili su apiFetch (services/api.ts): Bearer della sessione Supabase,
 * un solo refresh su 401, errori tipizzati ApiError. I chiamanti passano il path
 * COMPLETO, es. adminGet('/api/admin/users', { q: 'mario' }).
 *
 * Il server resta l'unica vera barriera: ogni route admin verifica l'email della
 * sessione (lib/admin.ts del sito). Il controllo isAdminEmail lato app serve solo
 * a non mostrare le schermate (vedi screens/admin/components/AdminUI.tsx).
 *
 * Errori: errorMessage(err) restituisce un testo in italiano da mostrare in Alert/UI.
 */

import { apiFetch, isApiError, type ApiFetchOptions, type ApiMethod, type ApiQueryValue } from './api';
import { config } from '../constants/config';
import { ADMIN_PANEL_PATH } from '../constants/admin';

export type AdminQuery = Record<string, ApiQueryValue>;

/** Opzioni facoltative per le chiamate admin (annullamento, timeout, header). */
export interface AdminRequestOptions {
  signal?: AbortSignal;
  /** Timeout in ms (default: quello di config.api; 120s per gli upload FormData) */
  timeoutMs?: number;
  headers?: Record<string, string>;
}

/** Timeout più lungo per gli upload multipart (foto/video del pannello admin). */
const UPLOAD_TIMEOUT_MS = 120_000;

function isFormDataBody(body: unknown): boolean {
  return typeof FormData !== 'undefined' && body instanceof FormData;
}

function buildOptions(
  method: ApiMethod,
  body: unknown,
  options: AdminRequestOptions | undefined,
  query?: AdminQuery
): ApiFetchOptions {
  return {
    method,
    body,
    query,
    signal: options?.signal,
    headers: options?.headers,
    timeoutMs: options?.timeoutMs ?? (isFormDataBody(body) ? UPLOAD_TIMEOUT_MS : undefined),
  };
}

/** GET con query opzionale (valori null/undefined omessi). */
export function adminGet<T = unknown>(path: string, query?: AdminQuery, options?: AdminRequestOptions): Promise<T> {
  return apiFetch<T>(path, buildOptions('GET', undefined, options, query));
}

/** POST con body JSON (o FormData per gli upload). Senza body invia {}. */
export function adminPost<T = unknown>(path: string, body?: unknown, options?: AdminRequestOptions): Promise<T> {
  return apiFetch<T>(path, buildOptions('POST', body ?? {}, options));
}

/** PATCH con body JSON. Senza body invia {}. */
export function adminPatch<T = unknown>(path: string, body?: unknown, options?: AdminRequestOptions): Promise<T> {
  return apiFetch<T>(path, buildOptions('PATCH', body ?? {}, options));
}

/** PUT con body JSON. Senza body invia {}. */
export function adminPut<T = unknown>(path: string, body?: unknown, options?: AdminRequestOptions): Promise<T> {
  return apiFetch<T>(path, buildOptions('PUT', body ?? {}, options));
}

/** DELETE; il body (JSON) è facoltativo: alcune route admin leggono l'id dal body. */
export function adminDelete<T = unknown>(path: string, body?: unknown, options?: AdminRequestOptions): Promise<T> {
  return apiFetch<T>(path, buildOptions('DELETE', body, options));
}

/** true se l'errore è un annullamento (AbortController / smontaggio schermata). */
export function isAbortError(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError';
}

/** Messaggio generico di ripiego. */
const GENERIC_ERROR = 'Si è verificato un errore. Riprova.';

/** Messaggi del server troppo generici per essere utili all'admin. */
function isGenericServerMessage(msg: string): boolean {
  const m = msg.trim().toLowerCase();
  return !m || /^errore http \d+$/.test(m) || m === 'internal server error' || m === 'errore';
}

/**
 * Testo in italiano per un errore delle API admin (da ApiError → body.error/message,
 * altrimenti un messaggio generico per stato HTTP).
 */
export function errorMessage(err: unknown, fallback: string = GENERIC_ERROR): string {
  if (isAbortError(err)) return 'Richiesta annullata.';
  if (isApiError(err)) {
    const msg = (err.message || '').trim();
    if (err.status === 0) {
      return err.code === 'timeout'
        ? 'Il server non ha risposto in tempo. Riprova.'
        : 'Connessione assente o lenta. Riprova.';
    }
    if (err.status === 401) {
      return 'Sessione non valida o accesso non autorizzato. Esci e accedi di nuovo con l\'account admin.';
    }
    if (err.status === 403) {
      return msg && !/^(non autorizzato|forbidden|unauthorized)$/i.test(msg) ? msg : 'Accesso riservato agli admin.';
    }
    if (err.status === 404) return isGenericServerMessage(msg) ? 'Elemento non trovato.' : msg;
    if (err.status === 429) return 'Troppe richieste: riprova tra qualche minuto.';
    if (err.status >= 500) {
      return isGenericServerMessage(msg) ? 'Errore del server. Riprova più tardi.' : `Errore del server: ${msg}`;
    }
    return isGenericServerMessage(msg) ? fallback : msg;
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message: unknown }).message || '').trim();
    if (msg) return msg;
  }
  if (typeof err === 'string' && err.trim()) return err.trim();
  return fallback;
}

// ---------------------------------------------------------------------------
// Utility condivise dalle schermate admin
// ---------------------------------------------------------------------------

/** Profilo minimo come lo restituiscono le API admin (campi tutti facoltativi). */
export interface AdminProfileLite {
  id?: string | null;
  full_name?: string | null;
  username?: string | null;
  email?: string | null;
  role?: string | null;
  avatar_url?: string | null;
}

/** Nome da mostrare: nome completo → @username → email → fallback. */
export function adminDisplayName(p?: AdminProfileLite | null, fallback = 'Utente'): string {
  if (!p) return fallback;
  const name = (p.full_name || '').trim();
  if (name) return name;
  const username = (p.username || '').trim();
  if (username) return `@${username}`;
  const email = (p.email || '').trim();
  return email || fallback;
}

function parseDate(value?: string | number | Date | null): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

/** Data in formato italiano "gg/mm/aaaa" ('—' se assente o non valida). */
export function formatAdminDate(value?: string | number | Date | null): string {
  const d = parseDate(value);
  if (!d) return '—';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Data e ora in formato italiano "gg/mm/aaaa hh:mm" ('—' se assente o non valida). */
export function formatAdminDateTime(value?: string | number | Date | null): string {
  const d = parseDate(value);
  if (!d) return '—';
  return `${formatAdminDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Tempo relativo breve ("ora", "5 min fa", "3 h fa", "2 g fa", poi la data). */
export function formatAdminRelative(value?: string | number | Date | null): string {
  const d = parseDate(value);
  if (!d) return '—';
  const diffSec = Math.round((Date.now() - d.getTime()) / 1000);
  if (diffSec < 0) return formatAdminDateTime(d);
  if (diffSec < 60) return 'ora';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min} min fa`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h fa`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days} g fa`;
  return formatAdminDate(d);
}

/** Importo in euro "1.234,56 €" ('—' se assente). */
export function formatAdminEuro(value?: number | string | null): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return '—';
  const fixed = Math.abs(n).toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const withDots = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 ? '-' : ''}${withDots},${decPart} €`;
}

/**
 * URL assoluto di una pagina del sito (default: pannello admin). Ripiego "Apri sul sito",
 * es. adminWebUrl('/admin-panel?tab=utenti') o adminWebUrl('/admin-panel/collaborations').
 */
export function adminWebUrl(path: string = ADMIN_PANEL_PATH): string {
  return `${config.website.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Restituisce l'array se `value` è un array, altrimenti [] (utile per risposte { items }). */
export function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

// ---------------------------------------------------------------------------
// Ricavi (P9, SPEC §9.2): /api/admin/revenue/* e POST /api/legal/notice (P10)
//
// Tipi: copia di app/api/admin/revenue/_lib/types.ts del sito (stessi nomi e campi).
// Importi sempre in centesimi interi calcolati dal server; l'app non calcola prezzi.
// Errori: envelope { error: { code, message, ...extra } } → ApiError con `code` e `data`;
// revenueErrorInfo(err) restituisce codice ed extra (version, key, earliest, partial...).
// ---------------------------------------------------------------------------

export type AdminSettingType = 'bool' | 'int' | 'percent' | 'cents' | 'string' | 'iso' | 'json';
export type AdminRaiseDirection = 'up' | 'down' | 'on' | 'off' | 'any';
export type AdminCapabilityName =
  | 'PART_B_B3'
  | 'PART_B_B4'
  | 'SERVICE_ORDERS_LIVE'
  | 'PAID_COLLAB_LIVE'
  | 'REFERRAL_PAYOUTS_LIVE'
  | 'FEATURED_LISTS_LIVE'
  | 'IAP_LIVE'
  | 'LEGAL_TEXTS_V2'
  | 'BILLING_HANDLER_LIVE';

export interface AdminLocalized {
  it: string;
  en: string;
}

export interface AdminSettingPending {
  value: unknown;
  effectiveAt: string;
  setBy: string | null;
  /** Istante già passato: i lettori usano già il valore programmato */
  due: boolean;
  note: string | null;
}

export interface AdminSettingItem {
  key: string;
  group: string;
  type: AdminSettingType;
  label: AdminLocalized;
  help: AdminLocalized | null;
  /** Valore in vigore adesso */
  value: unknown;
  defaultValue: unknown;
  nullable: boolean;
  min: number | null;
  max: number | null;
  options: Array<{ value: string; label: AdminLocalized }> | null;
  /** ⚑: conferma + nota obbligatoria */
  priceChanging: boolean;
  /** Direzione che aumenta il prezzo (solo programmabile con ≥ 15 giorni); null = subito */
  raiseDirection: AdminRaiseDirection | null;
  readOnly: boolean;
  managedBy: 'sql' | 'notice' | null;
  requires: AdminCapabilityName[];
  requiresWhen: 'on' | 'change';
  /** Tutte le funzionalità richieste sono attive */
  available: boolean;
  pending: AdminSettingPending | null;
}

export interface AdminSettingGroup {
  id: string;
  label: AdminLocalized;
}

export interface AdminScheduledItem {
  key: string;
  label: AdminLocalized;
  type: AdminSettingType;
  value: unknown;
  pendingValue: unknown;
  pendingEffectiveAt: string;
  raiseDirection: AdminRaiseDirection | null;
  setBy: string | null;
  note: string | null;
  scheduledAt: string | null;
  due: boolean;
}

export interface AdminLegalState {
  versions: Record<string, string>;
  noticeSentAt: string | null;
  /** POST /api/legal/notice possibile (PART_B_B4 && LEGAL_TEXTS_V2) */
  noticeAvailable: boolean;
  missing: AdminCapabilityName[];
}

export interface AdminSettingsPayload {
  version: number;
  /** Tabella impostazioni illeggibile: valori predefiniti, scritture rifiutate */
  fallback: boolean;
  now: string;
  noticeDays: number;
  /** now + 15 giorni: primo istante possibile per programmare un aumento */
  earliestScheduleAt: string;
  capabilities: Record<AdminCapabilityName, boolean>;
  groups: AdminSettingGroup[];
  settings: AdminSettingItem[];
  scheduled: AdminScheduledItem[];
  legal: AdminLegalState;
}

export interface AdminSettingChangeInput {
  key: string;
  value: unknown;
  /** Istante ISO; assente/null = subito */
  effectiveAt?: string | null;
}

export interface AdminSettingsPutBody {
  changes: AdminSettingChangeInput[];
  expectedVersion: number;
  note?: string | null;
}

export interface AdminSettingsPutResult {
  ok: true;
  version: number;
  changed: string[];
  scheduled: string[];
  settings: AdminSettingsPayload;
}

export interface AdminScheduleCancelResult {
  ok: true;
  changed: boolean;
  version: number;
  settings: AdminSettingsPayload;
}

export interface AdminAuditItem {
  id: number;
  at: string;
  actorEmail: string | null;
  actorUserId: string | null;
  source: string;
  action: string;
  targetType: string;
  targetId: string | null;
  targetLabel: string | null;
  before: unknown;
  after: unknown;
  note: string | null;
}

export interface AdminAuditPage {
  items: AdminAuditItem[];
  nextCursor: number | null;
}

export interface AdminPersonLite {
  id: string;
  name: string;
  email: string | null;
}

export type AdminDepositQueue =
  | 'attention'
  | 'unpaid'
  | 'submitted'
  | 'disputed'
  | 'review'
  | 'chargeback'
  | 'forfeit_pending'
  | 'refund_failed'
  | 'held'
  | 'all';

export type AdminDepositAction = 'confirm_delivery' | 'refund' | 'forfeit' | 'extend' | 'waive' | 'retry_refund';

export interface AdminDepositItem {
  id: string;
  collaborationId: string | null;
  kind: string;
  parentPaymentId: string | null;
  status: string;
  voidReason: string | null;
  deliveryStatus: string;
  nights: number;
  stayCheckIn: string | null;
  stayCheckOut: string | null;
  feeCents: number;
  depositCents: number;
  totalCents: number;
  refundedCents: number;
  feeRefunded: boolean;
  depositHeldCents: number;
  dueAt: string | null;
  paidAt: string | null;
  deliveryDeadlineAt: string | null;
  deliverySubmittedAt: string | null;
  autoConfirmAt: string | null;
  extensionDaysTotal: number;
  disputeCount: number;
  disputeReason: string | null;
  adminReviewRequired: boolean;
  disputeOpen: boolean;
  stripeDisputeStatus: string | null;
  refundAttempts: number;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
  payer: AdminPersonLite | null;
  host: AdminPersonLite | null;
  /** Azioni sensate in questo stato (decide comunque la funzione di dominio P5) */
  actions: AdminDepositAction[];
}

export interface AdminDepositQueuePage {
  queue: AdminDepositQueue;
  items: AdminDepositItem[];
  counts: Partial<Record<AdminDepositQueue, number>>;
  hasMore: boolean;
  nextOffset: number | null;
}

export interface AdminDepositActionBody {
  action: AdminDepositAction;
  note: string;
  days?: number | null;
  amountCents?: number | null;
  includeFee?: boolean;
}

export type AdminDueQueue = 'open' | 'overdue' | 'declared' | 'claims' | 'paid' | 'waived' | 'void' | 'all';

export type AdminDueAction =
  | 'mark_paid'
  | 'waive'
  | 'void'
  | 'remind'
  | 'clear_declaration'
  | 'approve_cancel_claim'
  | 'reject_cancel_claim';

export interface AdminDueItem {
  id: string;
  bookingId: string | null;
  propertyId: string | null;
  propertyName: string;
  checkIn: string | null;
  checkOut: string | null;
  baseCents: number;
  percent: number;
  amountCents: number;
  status: string;
  dueAt: string;
  overdue: boolean;
  paidAt: string | null;
  paidChannel: string | null;
  paidReference: string | null;
  declaredAt: string | null;
  declaredReference: string | null;
  declarationActive: boolean;
  reminderCount: number;
  lastRemindedAt: string | null;
  cancelClaimStatus: string | null;
  guestStayAnswer: string | null;
  disputeOpen: boolean;
  note: string | null;
  createdAt: string;
  host: AdminPersonLite | null;
  actions: AdminDueAction[];
}

export interface AdminDueSummary {
  openCount: number;
  openCents: number;
  overdueCount: number;
  overdueCents: number;
  declaredCount: number;
  claimsCount: number;
}

export interface AdminDueQueuePage {
  queue: AdminDueQueue;
  items: AdminDueItem[];
  summary: AdminDueSummary;
  graceDays: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export interface AdminDueActionBody {
  action: AdminDueAction;
  note?: string | null;
  reference?: string | null;
  channel?: 'bank_transfer' | 'manual';
}

export interface AdminSuspendedHost {
  hostId: string;
  reason: 'overdue_dues' | 'host_cancellations';
  host: AdminPersonLite | null;
}

export interface AdminLedgerItem {
  id: string;
  occurredAt: string;
  stream: string;
  entryType: string;
  status: string;
  channel: string;
  livemode: boolean;
  amountCents: number;
  grossCents: number | null;
  processorFeeCents: number | null;
  revenueCents: number;
  cashCents: number;
  currency: string;
  percentApplied: number | null;
  rateSource: string | null;
  settingsVersion: number | null;
  userId: string | null;
  user: AdminPersonLite | null;
  counterpartyId: string | null;
  sourceType: string;
  sourceId: string | null;
  stripeObjectId: string | null;
  note: string | null;
  createdBy: string;
}

export interface AdminLedgerPage {
  items: AdminLedgerItem[];
  hasMore: boolean;
  nextOffset: number | null;
  pageTotals: { revenueCents: number; cashCents: number; amountCents: number };
}

export interface AdminLedgerExportLink {
  url: string;
  expiresAt: string;
}

/** Filtri di /ledger e dell'esportazione (date AAAA-MM-GG, giorni di Roma; `to` incluso). */
export interface AdminLedgerFilters {
  stream?: string | null;
  channel?: string | null;
  status?: string | null;
  entryType?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  /** E-mail o id utente */
  user?: string | null;
  from?: string | null;
  to?: string | null;
  /** 'true' (default) | 'false' | 'all' */
  livemode?: 'true' | 'false' | 'all';
}

export interface AdminRevenueSummaryRow {
  stream: string;
  channel: string;
  revenueCents: number;
  cashCents: number;
  gmvCents: number;
  refundedCents: number;
  entries: number;
}

export interface AdminRevenueSummary {
  from: string;
  to: string;
  rows: AdminRevenueSummaryRow[];
  totals: { revenueCents: number; cashCents: number; gmvCents: number; refundedCents: number; entries: number };
  deposits: { heldCents: number; heldCount: number; attentionCount: number };
  dues: { openCount: number; openCents: number; overdueCount: number; overdueCents: number; claimsCount: number };
  webhookFailures7d: number;
  scheduledCount: number;
  settingsVersion: number;
}

/** Risposta 200 di POST /api/legal/notice (P10). */
export interface LegalNoticeResult {
  ok: true;
  noticeSentAt: string;
  effectiveAt: string;
  versions: Record<string, string>;
  settingsVersion: number;
  emails: { recipients: number; sent: number; failed: number };
  /** Interruttori di lancio da programmare per effectiveAt */
  schedule: { effectiveAt: string; keys: string[] };
}

/** Codice ed extra dell'envelope { error: { code, message, ... } } (null se non è un errore API). */
export interface RevenueErrorInfo {
  status: number;
  code: string | null;
  message: string;
  extra: Record<string, unknown>;
}

export function revenueErrorInfo(err: unknown): RevenueErrorInfo | null {
  if (!isApiError(err)) return null;
  const data = err.data;
  let extra: Record<string, unknown> = {};
  if (data && typeof data === 'object') {
    const e = (data as { error?: unknown }).error;
    if (e && typeof e === 'object' && !Array.isArray(e)) extra = e as Record<string, unknown>;
  }
  return { status: err.status, code: err.code ?? null, message: err.message, extra };
}

const REVENUE_API = '/api/admin/revenue';

function cleanQuery(query: Record<string, ApiQueryValue>): AdminQuery {
  const out: AdminQuery = {};
  for (const [k, v] of Object.entries(query)) {
    if (v === null || v === undefined || v === '') continue;
    out[k] = v;
  }
  return out;
}

// Impostazioni

export function getRevenueSettings(options?: AdminRequestOptions): Promise<AdminSettingsPayload> {
  return adminGet<AdminSettingsPayload>(`${REVENUE_API}/settings`, undefined, options);
}

/** PUT: 409 VERSION_CONFLICT (modifica concorrente), NOTICE_REQUIRED (con earliest), flow_not_available. */
export function putRevenueSettings(body: AdminSettingsPutBody, options?: AdminRequestOptions): Promise<AdminSettingsPutResult> {
  return adminPut<AdminSettingsPutResult>(`${REVENUE_API}/settings`, body, options);
}

export function getRevenueScheduled(
  options?: AdminRequestOptions
): Promise<{ version: number; now: string; items: AdminScheduledItem[] }> {
  return adminGet<{ version: number; now: string; items: AdminScheduledItem[] }>(
    `${REVENUE_API}/settings/scheduled`,
    undefined,
    options
  );
}

/** Annulla il valore programmato di `key` (404 se non c'è nulla di programmato). */
export function cancelRevenueSchedule(
  key: string,
  body: { note?: string | null; expectedVersion?: number | null },
  options?: AdminRequestOptions
): Promise<AdminScheduleCancelResult> {
  return adminDelete<AdminScheduleCancelResult>(
    `${REVENUE_API}/settings/scheduled/${encodeURIComponent(key)}`,
    body,
    options
  );
}

/** P10: invia l'avviso legale (≥ 15 giorni); poi si programmano response.schedule.keys a schedule.effectiveAt. */
export function sendLegalNotice(
  body: { effectiveAt: string; summary: string },
  options?: AdminRequestOptions
): Promise<LegalNoticeResult> {
  return adminPost<LegalNoticeResult>('/api/legal/notice', body, options);
}

// Panoramica, registro, movimenti

/** from/to AAAA-MM-GG (default: mese in corso, ora italiana). */
export function getRevenueSummary(
  range: { from?: string | null; to?: string | null } = {},
  options?: AdminRequestOptions
): Promise<AdminRevenueSummary> {
  return adminGet<AdminRevenueSummary>(`${REVENUE_API}/summary`, cleanQuery({ from: range.from, to: range.to }), options);
}

export function getRevenueAudit(
  query: { targetType?: string | null; targetId?: string | null; action?: string | null; actor?: string | null; cursor?: number | null; limit?: number } = {},
  options?: AdminRequestOptions
): Promise<AdminAuditPage> {
  return adminGet<AdminAuditPage>(`${REVENUE_API}/audit`, cleanQuery({ ...query }), options);
}

export function getRevenueLedger(
  filters: AdminLedgerFilters,
  page: { offset?: number; limit?: number } = {},
  options?: AdminRequestOptions
): Promise<AdminLedgerPage> {
  return adminGet<AdminLedgerPage>(`${REVENUE_API}/ledger`, cleanQuery({ ...filters, ...page }), options);
}

/** Link firmato (10 minuti) al CSV dei movimenti filtrati, da aprire nel browser. */
export function createLedgerExportLink(filters: AdminLedgerFilters, options?: AdminRequestOptions): Promise<AdminLedgerExportLink> {
  return adminPost<AdminLedgerExportLink>(`${REVENUE_API}/ledger/export`, cleanQuery({ ...filters }), options);
}

// Cauzioni (P5)

export function getDepositQueue(
  queue: AdminDepositQueue,
  page: { offset?: number; limit?: number; collaborationId?: string | null } = {},
  options?: AdminRequestOptions
): Promise<AdminDepositQueuePage> {
  return adminGet<AdminDepositQueuePage>(`${REVENUE_API}/deposits`, cleanQuery({ queue, ...page }), options);
}

/** Esito di runDepositAdminAction (P5): 200 { ok, payment } oppure l'errore con lo stato di P5. */
export function runDepositAction(
  paymentId: string,
  body: AdminDepositActionBody,
  options?: AdminRequestOptions
): Promise<{ ok: true; payment: AdminDepositItem | null }> {
  return adminPost<{ ok: true; payment: AdminDepositItem | null }>(
    `${REVENUE_API}/deposits/${encodeURIComponent(paymentId)}/action`,
    body,
    options
  );
}

// Commissioni da incassare (P3)

export function getDueQueue(
  queue: AdminDueQueue,
  page: { offset?: number; limit?: number; hostId?: string | null } = {},
  options?: AdminRequestOptions
): Promise<AdminDueQueuePage> {
  return adminGet<AdminDueQueuePage>(`${REVENUE_API}/dues`, cleanQuery({ queue, ...page }), options);
}

export function runDueAction(
  dueId: string,
  body: AdminDueActionBody,
  options?: AdminRequestOptions
): Promise<{ ok: true; changed: boolean; due: AdminDueItem }> {
  return adminPost<{ ok: true; changed: boolean; due: AdminDueItem }>(
    `${REVENUE_API}/dues/${encodeURIComponent(dueId)}/action`,
    body,
    options
  );
}

export function getSuspendedHosts(options?: AdminRequestOptions): Promise<{ items: AdminSuspendedHost[] }> {
  return adminGet<{ items: AdminSuspendedHost[] }>(`${REVENUE_API}/dues/suspended`, undefined, options);
}

export function reactivateHost(hostId: string, note: string, options?: AdminRequestOptions): Promise<{ ok: true }> {
  return adminPost<{ ok: true }>(`${REVENUE_API}/dues/reactivate`, { hostId, note }, options);
}
