/**
 * Liste delle collaborazioni (tabella unificata `collaboration_requests` del sito):
 * "Le mie collaborazioni" (screens/collaborations/list), riepilogo della Dashboard e
 * destinazione nativa del dettaglio usata da Dashboard, lista, notifiche e push.
 *
 * Dati: GET /api/collaborations/mine?status=&limit= (Bearer Supabase via services/api.ts: la route
 * del sito usa getAuthenticatedUser) → { ok, source?, items[], aggregate? }.
 *  - source 'missing_table' (tabella non ancora creata) → items vuoti, nessun aggregate.
 *  - aggregate = conteggio per stato degli items restituiti (se manca lo si calcola qui).
 *
 * Le etichette della "prossima azione" sono il porting di nextActionLabel / nextActionKey in
 * components/collaborations/collab-list-client.tsx e collab-summary-card.tsx del sito
 * (testi italiani di lib/i18n/translations.ts → collab.summary.nextAction.*).
 *
 * Non modifica collaboration.service.ts (area del dettaglio): ne importa solo tipi ed etichette.
 */

import { apiGet } from './api';
import {
  collaborationStatusLabel,
  type CollaborationItem,
  type CollaborationStatus,
} from './collaboration.service';
import type { ProfileStackParamList } from '../types/navigation';
import {
  collabPaymentNextAction,
  parseCollabPayment,
  type CollabSide,
} from './collabPayments.service';

// ---------------------------------------------------------------------------
// Destinazione del dettaglio (unico punto con nome e parametri della rotta)
// ---------------------------------------------------------------------------

/** Rotta nativa del dettaglio di una collaborazione (ProfileStack). */
export const COLLAB_DETAIL_ROUTE = 'CollabDetail' as const;

/** Parametri della rotta del dettaglio (id della tabella unificata collaboration_requests). */
export function collabDetailParams(
  collaborationId: string
): ProfileStackParamList[typeof COLLAB_DETAIL_ROUTE] {
  return { collaborationId };
}

// ---------------------------------------------------------------------------
// Tipi
// ---------------------------------------------------------------------------

/** Filtro della lista: tutti gli stati o uno stato della tabella unificata. */
export type CollabStatusFilter = 'all' | CollaborationStatus;

/** Elemento di GET /api/collaborations/mine con i campi del funnel (M4) usati dalla lista. */
export interface CollabListItem extends CollaborationItem {
  initiator_accepted_at?: string | null;
  target_accepted_at?: string | null;
  execution_started_at?: string | null;
  execution_completed_at?: string | null;
  rating_by_initiator?: number | null;
  rating_by_target?: number | null;
  /** Quota di servizio + cauzione (P5, CollabPaymentSummary del sito); assente con le impostazioni spente */
  payment?: unknown;
}

export interface CollabMineResult {
  items: CollabListItem[];
  /** Conteggio per stato (chiave = status) */
  aggregate: Record<string, number>;
}

/** Stessi colori di StatusPill (screens/bookings/bookingUi.tsx). */
export type CollabTone = 'success' | 'warning' | 'error' | 'neutral' | 'info';

export interface CollabNextAction {
  label: string;
  /** true se tocca all'utente fare qualcosa (evidenziata e messa in cima al riepilogo) */
  needsAction: boolean;
}

// ---------------------------------------------------------------------------
// Filtri
// ---------------------------------------------------------------------------

/** Stati selezionabili, nello stesso ordine dei filtri del sito (collab-list-client). */
const FILTER_STATUSES: CollaborationStatus[] = [
  'pending',
  'negotiation',
  'contract_pending',
  'active',
  'completed',
  'rejected',
  'cancelled',
  'expired',
];

export const COLLAB_STATUS_FILTERS: { value: CollabStatusFilter; label: string }[] = [
  { value: 'all', label: 'Tutte' },
  ...FILTER_STATUSES.map((s) => ({ value: s, label: collaborationStatusLabel(s, 'it') })),
];

/** Filtro valido da un valore qualsiasi (parametro di rotta): 'all' se sconosciuto. */
export function parseCollabStatusFilter(value: unknown): CollabStatusFilter {
  if (typeof value !== 'string') return 'all';
  const v = value.trim().toLowerCase();
  return (FILTER_STATUSES as string[]).includes(v) ? (v as CollaborationStatus) : 'all';
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

function isListItem(value: unknown): value is CollabListItem {
  if (!value || typeof value !== 'object') return false;
  const v = value as { id?: unknown; viewer?: { role?: unknown } | null };
  return (
    typeof v.id === 'string' &&
    !!v.id &&
    !!v.viewer &&
    (v.viewer.role === 'initiator' || v.viewer.role === 'target')
  );
}

function isCountRecord(value: unknown): value is Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every((n) => typeof n === 'number' && Number.isFinite(n));
}

/** Conteggio per stato (stessa regola della route del sito: status mancante → 'unknown'). */
export function aggregateByStatus(items: CollabListItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of items) {
    const key = it.status || 'unknown';
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

/**
 * Collaborazioni dell'utente (initiator o target), più recenti prima.
 * status 'all' = nessun filtro; limit massimo 200 (limite del server).
 * Lancia ApiError (rete, 401, 500): la schermata mostra l'errore con "Riprova".
 */
export async function getMyCollabList(
  options: { status?: CollabStatusFilter; limit?: number; signal?: AbortSignal } = {}
): Promise<CollabMineResult> {
  const status = options.status ?? 'all';
  const limit = Math.min(Math.max(Math.round(options.limit ?? 200), 1), 200);
  const res = await apiGet<{ items?: unknown; aggregate?: unknown; source?: unknown }>(
    '/api/collaborations/mine',
    { status: status === 'all' ? undefined : status, limit },
    { signal: options.signal }
  );
  const rawItems: unknown = res?.items;
  const rawAggregate: unknown = res?.aggregate;
  const items: CollabListItem[] = Array.isArray(rawItems) ? rawItems.filter(isListItem) : [];
  const aggregate = isCountRecord(rawAggregate) ? rawAggregate : aggregateByStatus(items);
  return { items, aggregate };
}

// ---------------------------------------------------------------------------
// Presentazione
// ---------------------------------------------------------------------------

const WAIT_COUNTERPART = 'In attesa della controparte';

/** Lato dell'utente dalla controparte (host ↔ creator); null per le altre coppie. */
function viewerSideFromCounterpart(counterpartRole: string | null | undefined): CollabSide | null {
  const r = (counterpartRole || '').toLowerCase();
  return r === 'host' ? 'creator' : r === 'creator' ? 'host' : null;
}

/** Prossima azione dovuta a quota + cauzione (P5); null se non c'è nulla di dovuto. */
function collabPaymentListAction(item: CollabListItem): CollabNextAction | null {
  if (item.payment === undefined || item.payment === null) return null;
  const action = collabPaymentNextAction(
    parseCollabPayment(item.payment),
    viewerSideFromCounterpart(item.counterpart_role),
    item.status
  );
  switch (action) {
    case 'pay':
      return { label: 'Paga quota e cauzione', needsAction: true };
    case 'pay_topup':
      return { label: 'Paga il supplemento di cauzione', needsAction: true };
    case 'wait_payment':
      return { label: 'In attesa del pagamento del creator', needsAction: false };
    case 'deliver':
      return { label: 'Consegna i contenuti', needsAction: true };
    case 'review':
      return { label: 'Verifica la consegna', needsAction: true };
    default:
      return null;
  }
}

/** Prossima azione per l'utente (porting di nextActionLabel del sito). */
export function collabNextAction(item: CollabListItem): CollabNextAction {
  const isInitiator = item.viewer?.role === 'initiator';
  const status = item.status ?? 'pending';
  const step = item.current_step ?? 1;

  const paymentAction = collabPaymentListAction(item);
  if (paymentAction) {
    // Un rating ancora da inviare (azione del funnel) resta prioritario sulla consegna
    const ratingDue =
      status === 'active' &&
      !!item.execution_completed_at &&
      !(isInitiator ? !!item.rating_by_initiator : !!item.rating_by_target);
    if (!(ratingDue && paymentAction.label === 'Consegna i contenuti')) return paymentAction;
  }

  if (status === 'pending') {
    return isInitiator
      ? { label: WAIT_COUNTERPART, needsAction: false }
      : { label: 'Accetta o rifiuta', needsAction: true };
  }
  if (status === 'negotiation' || status === 'approved') {
    return { label: 'Rivedi e firma', needsAction: false };
  }
  // Garanzie host/creator: biglietti (step 3, creator) e calendario (step 4, host)
  if (status === 'contract_pending' && (step === 3 || step === 4)) {
    const viewerIsCreator = item.counterpart_role === 'host';
    if (step === 3 && viewerIsCreator) return { label: 'Carica i biglietti', needsAction: true };
    if (step === 4 && !viewerIsCreator) return { label: 'Carica il calendario', needsAction: true };
    return { label: WAIT_COUNTERPART, needsAction: false };
  }
  if (status === 'contract_pending') {
    const signed = isInitiator ? !!item.initiator_accepted_at : !!item.target_accepted_at;
    return signed
      ? { label: WAIT_COUNTERPART, needsAction: false }
      : { label: 'Firma il contratto', needsAction: true };
  }
  if (status === 'active') {
    const rated = isInitiator ? !!item.rating_by_initiator : !!item.rating_by_target;
    if (item.execution_completed_at && !rated) return { label: 'Invia rating', needsAction: true };
    return { label: 'In esecuzione', needsAction: false };
  }
  return { label: 'Apri', needsAction: false };
}

/** Conteggi del riepilogo (come collab-summary-card del sito). */
export function collabSummaryCounts(aggregate: Record<string, number>): {
  pending: number;
  active: number;
  completed: number;
} {
  const n = (k: string) => aggregate[k] || 0;
  return {
    pending: n('pending'),
    active: n('active') + n('negotiation') + n('contract_pending') + n('approved'),
    completed: n('completed'),
  };
}

/** Prima quelle che richiedono un'azione all'utente, poi le più recenti. */
export function sortCollabsByAction(items: CollabListItem[]): CollabListItem[] {
  return [...items].sort((a, b) => {
    const aAction = collabNextAction(a).needsAction ? 0 : 1;
    const bAction = collabNextAction(b).needsAction ? 0 : 1;
    if (aAction !== bAction) return aAction - bAction;
    return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
  });
}

/** Colore dell'etichetta di stato. */
export function collabStatusTone(status: CollaborationStatus | null | undefined): CollabTone {
  switch (status ?? 'pending') {
    case 'pending':
      return 'warning';
    case 'negotiation':
    case 'approved':
    case 'contract_pending':
      return 'info';
    case 'active':
      return 'success';
    case 'rejected':
    case 'cancelled':
      return 'error';
    case 'completed':
    case 'expired':
    default:
      return 'neutral';
  }
}

/** Ruolo della controparte in italiano ('' se sconosciuto). */
export function collabRoleLabel(role: string | null | undefined): string {
  switch ((role || '').toLowerCase()) {
    case 'host':
      return 'Host';
    case 'creator':
      return 'Creator';
    case 'jolly':
      return 'Jolly';
    case 'traveler':
      return 'Viaggiatore';
    case 'manager':
      return 'Manager';
    case 'cleaner':
      return 'Pulizie';
    default:
      return '';
  }
}

/** Step del funnel (1-5) da mostrare. */
export function collabStep(item: Pick<CollaborationItem, 'current_step'>): number {
  const s = Number(item.current_step);
  if (!Number.isFinite(s)) return 1;
  return Math.min(Math.max(Math.round(s), 1), 5);
}

/** gg/mm/aaaa nel fuso del telefono ('—' se la data non è valida). */
export function formatCollabDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
