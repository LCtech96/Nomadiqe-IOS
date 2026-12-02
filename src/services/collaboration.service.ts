/**
 * Richieste di collaborazione KOL&BED (host ↔ creator/jolly) e prenotazioni di servizi jolly.
 *
 * Backend di produzione:
 * - `host_creator_collaboration_requests` in produzione ha solo id, host_id, creator_id,
 *   property_id, created_at (+ colonne dettagli lato server): NON esistono status,
 *   initiated_by, request_extras, preferred_dates_*, kolbed_partial_type… Non ha policy
 *   UPDATE (gli update dal client non toccano nessuna riga) e l'INSERT è consentito solo
 *   all'host (host_id = auth.uid()).
 * - Lo stato delle richieste vive nella tabella unificata `collaboration_requests`,
 *   gestita SOLO dalle API del sito (Bearer Supabase, vedi services/api.ts):
 *     GET  /api/collaborations/mine             → lista (utente initiator o target)
 *     GET  /api/collaborations/[id]             → dettaglio (+ link firmati agli screenshot)
 *     POST /api/collaborations/[id]/action      → accept / reject / cancel / propose / sign /
 *                                                 mark_executed / rate / confirm_booking
 *     POST /api/collaborations/[id]/guarantee   → screenshot biglietti (step 3) / calendario (step 4)
 *     POST /api/collaborations/request          → host → creator/jolly
 *     POST /api/kol-bed/creator-request         → creator → host
 * - Le regole del funnel (chi può fare cosa e in quale step) le applica SOLO il server
 *   (lib/collab-funnel.ts → computeTransition): l'app mostra le azioni e riporta il messaggio
 *   d'errore del sito.
 * - I punti li assegna il server (nessuna chiamata a points.service).
 */

import { supabase } from './supabase';
import { apiGet, apiPost } from './api';
import { config } from '../constants/config';
import type { UserProfile } from '../types';

/** Stati della tabella unificata collaboration_requests (lib/collab-funnel.ts del sito). */
export type CollaborationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'negotiation'
  | 'contract_pending'
  | 'active'
  | 'completed'
  | 'expired';

/** Azioni del funnel inviate a POST /api/collaborations/[id]/action. */
export type CollaborationAction =
  | 'accept'
  | 'reject'
  | 'cancel'
  | 'propose'
  | 'sign'
  | 'mark_executed'
  | 'rate'
  | 'confirm_booking';

/** Termini liberi (JSONB terms / negotiated_terms). */
export type CollaborationTerms = Record<string, unknown>;

/** Profilo pubblico della controparte (public_profiles lato sito). */
export interface CollaborationCounterpart {
  id: string;
  full_name?: string | null;
  username?: string | null;
  role?: string | null;
  avatar_url?: string | null;
  bio?: string | null;
}

/** Elemento di GET /api/collaborations/mine. */
export interface CollaborationItem {
  id: string;
  direction: string | null;
  status: CollaborationStatus | null;
  current_step: number | null;
  goal: string | null;
  message: string | null;
  requested_start_date: string | null;
  requested_end_date: string | null;
  requested_nights: number | null;
  created_at: string;
  updated_at?: string | null;
  expires_at?: string | null;
  initiator_accepted_at?: string | null;
  target_accepted_at?: string | null;
  execution_started_at?: string | null;
  execution_completed_at?: string | null;
  rating_by_initiator?: number | null;
  rating_by_target?: number | null;
  viewer: { role: 'initiator' | 'target' };
  counterpart: CollaborationCounterpart | null;
  counterpart_role: string | null;
}

/** Riga collab restituita da GET /api/collaborations/[id] (solo i campi usati dall'app). */
export interface CollaborationRow {
  id: string;
  initiator_id: string;
  target_id: string;
  initiator_role: string | null;
  target_role: string | null;
  direction: string | null;
  status: CollaborationStatus | null;
  current_step?: number | null;
  goal?: string | null;
  message?: string | null;
  requested_start_date?: string | null;
  requested_end_date?: string | null;
  requested_nights?: number | null;
  /** Termini base calcolati dal server (collab_type, spoken_reels, raw_media_min/max, compensation_side) */
  requested_deliverables?: Record<string, unknown> | null;
  offer_covers_travel_costs?: boolean | null;
  offer_travel_budget_notes?: string | null;
  offer_type?: string | null;
  /** Termini iniziali (immutabili) */
  terms?: CollaborationTerms | null;
  /** Termini negoziati allo step 2 (merge superficiale lato server a ogni "propose") */
  negotiated_terms?: CollaborationTerms | null;
  target_service_id?: string | null;
  initiator_accepted_at?: string | null;
  target_accepted_at?: string | null;
  execution_started_at?: string | null;
  execution_completed_at?: string | null;
  rating_by_initiator?: number | null;
  rating_by_target?: number | null;
  feedback_by_initiator?: string | null;
  feedback_by_target?: string | null;
  tickets_due_at?: string | null;
  tickets_uploaded_at?: string | null;
  calendar_uploaded_at?: string | null;
  created_at: string;
  updated_at?: string | null;
  expires_at?: string | null;
}

/** Evento dell'event_log (gli eventi admin arrivano già senza email e note interne). */
export interface CollabEvent {
  at: string;
  actor_id: string;
  actor_role: 'initiator' | 'target' | 'admin' | 'system' | string;
  action: string;
  payload?: Record<string, unknown> | null;
  from_step?: number | null;
  to_step?: number | null;
  from_status?: string | null;
  to_status?: string | null;
}

/** Risposta di GET /api/collaborations/[id], normalizzata per l'app. */
export interface CollaborationDetail {
  collab: CollaborationRow;
  initiator: CollaborationCounterpart | null;
  target: CollaborationCounterpart | null;
  viewer: { id: string; role: 'initiator' | 'target' };
  /** 'pre_m4' = migration 146 non applicata: solo accept/reject/cancel */
  source: 'm4' | 'pre_m4';
  eventLog: CollabEvent[];
  /** Host ↔ creator: dopo la firma servono biglietti (step 3) e calendario (step 4) */
  guarantee: boolean;
  /** Prenotazione di un servizio jolly da parte di un viaggiatore (niente negoziazione) */
  isServiceBooking: boolean;
  serviceTitle: string | null;
  /** Link firmati (validi 1 ora): ricaricare il dettaglio per rinnovarli */
  ticketScreenshotUrls: string[];
  calendarScreenshotUrls: string[];
}

/** Esito di un'azione del funnel (step e stato dopo la transizione). */
export interface CollaborationActionResult {
  step: number | null;
  status: CollaborationStatus | null;
}

/** File immagine da caricare (React Native: { uri, name, type }). */
export interface CollaborationUploadFile {
  uri: string;
  name: string;
  type: string;
}

/** Struttura attiva di un host (selezione nella richiesta di collaborazione). */
export interface CollaborationPropertyOption {
  id: string;
  title: string | null;
  name: string | null;
  city: string | null;
}

/** Dati opzionali inviati con una nuova richiesta. */
export interface CollaborationRequestInput {
  message?: string;
  /** ISO yyyy-MM-dd */
  requestedStartDate?: string;
  /** ISO yyyy-MM-dd */
  requestedEndDate?: string;
  requestedNights?: number;
}

/** Stati finali: nessuna azione possibile. */
const CLOSED_STATUSES: CollaborationStatus[] = ['rejected', 'cancelled', 'expired', 'completed'];

/** Etichette degli stati (it/en: le chiavi i18n non coprono ancora la tabella unificata). */
const STATUS_LABELS: Record<'it' | 'en', Record<CollaborationStatus, string>> = {
  it: {
    pending: 'In attesa',
    approved: 'Accordo in corso',
    negotiation: 'Accordo in corso',
    contract_pending: 'Contratto in corso',
    active: 'Attiva',
    completed: 'Completata',
    rejected: 'Rifiutata',
    cancelled: 'Annullata',
    expired: 'Scaduta',
  },
  en: {
    pending: 'Pending',
    approved: 'Agreement in progress',
    negotiation: 'Agreement in progress',
    contract_pending: 'Contract in progress',
    active: 'Active',
    completed: 'Completed',
    rejected: 'Rejected',
    cancelled: 'Cancelled',
    expired: 'Expired',
  },
};

/** Etichetta leggibile dello stato di una collaborazione. */
export function collaborationStatusLabel(status: CollaborationStatus | null | undefined, locale: string): string {
  const labels = locale === 'it' ? STATUS_LABELS.it : STATUS_LABELS.en;
  return labels[(status ?? 'pending') as CollaborationStatus] ?? String(status ?? '');
}

// ─── Helper puri (porting di lib/collab-funnel.ts, lib/jolly-bookings.ts e del wizard del sito) ──

/** Stato finale (rifiutata / annullata / scaduta / completata). */
export function isTerminalCollabStatus(status: CollaborationStatus | string | null | undefined): boolean {
  return CLOSED_STATUSES.includes((status ?? 'pending') as CollaborationStatus);
}

/** Host ↔ creator: biglietti e calendario dopo la firma (needsGuarantee del sito). */
export function collabNeedsGuarantee(row: { initiator_role?: string | null; target_role?: string | null }): boolean {
  const roles = [row.initiator_role, row.target_role];
  return roles.includes('host') && roles.includes('creator');
}

/** Step del wizard: con garanzie 1-5, altrimenti 1, 2 e 5 (come il sito). */
export function collabStepDefs(guarantee: boolean): number[] {
  return guarantee ? [1, 2, 3, 4, 5] : [1, 2, 5];
}

/** Direzioni B2B: mai prenotazioni viaggiatore (lib/jolly-bookings.ts). */
const B2B_DIRECTIONS = new Set(['h2j', 'j2h', 'c2j', 'j2c', 'j2j', 'h2c', 'c2h']);

/** Valore di un termine provando la chiave, in maiuscolo e in minuscolo (term() del sito). */
export function collabTerm(terms: CollaborationTerms | null | undefined, ...keys: string[]): unknown {
  if (!terms) return undefined;
  for (const k of keys) {
    for (const key of [k, k.toUpperCase(), k.toLowerCase()]) {
      const v = terms[key];
      if (v != null && v !== '') return v;
    }
  }
  return undefined;
}

/**
 * Prenotazione di un servizio jolly da parte di un viaggiatore (porting di
 * isJollyTravelerBookingRequest). Serve solo come ripiego se il sito non manda is_service_booking.
 */
export function isJollyServiceBookingRow(row: {
  direction?: string | null;
  initiator_role?: string | null;
  target_role?: string | null;
  terms?: CollaborationTerms | null;
}): boolean {
  if (row.target_role !== 'jolly') return false;
  if (row.direction && B2B_DIRECTIONS.has(row.direction)) return false;
  const initiator = (row.initiator_role || '').toLowerCase();
  if (initiator && initiator !== 'traveler') return false;
  if (collabTerm(row.terms ?? null, 'jolly_link_slug')) return true;
  if (row.direction === 't2j') return true;
  return initiator === 'traveler';
}

/** Importo di una prenotazione servizio (parseBookingAmount del sito). */
export function parseCollabBookingAmount(terms: CollaborationTerms | null | undefined): {
  amount: number | null;
  currency: string;
} {
  const raw = collabTerm(terms, 'jolly_link_custom_price') ?? collabTerm(terms, 'exp_package_price');
  const n = Number(raw);
  const currency = String(
    collabTerm(terms, 'jolly_link_custom_price_currency') || collabTerm(terms, 'exp_package_currency') || 'EUR'
  ).toUpperCase();
  return { amount: Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null, currency };
}

/**
 * Termini leggibili (termsToText del wizard del sito): la proposta scritta,
 * altrimenti "chiave: valore" per i termini strutturati.
 */
export function collabTermsToText(terms: CollaborationTerms | null | undefined): string {
  if (!terms) return '';
  if (typeof terms.proposal === 'string') return terms.proposal;
  return Object.entries(terms)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join('\n');
}

/** Termini da mostrare allo step 2: quelli negoziati se presenti, altrimenti gli iniziali. */
export function collabCurrentTerms(collab: Pick<CollaborationRow, 'terms' | 'negotiated_terms'>): CollaborationTerms {
  const negotiated = collab.negotiated_terms;
  if (negotiated && typeof negotiated === 'object' && Object.keys(negotiated).length > 0) return negotiated;
  return collab.terms && typeof collab.terms === 'object' ? collab.terms : {};
}

/**
 * Data YYYY-MM-DD come giorno locale (mai new Date('YYYY-MM-DD'), che è UTC e sposta il giorno).
 * Accetta anche timestamp ISO completi.
 */
export function parseCollabDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Prossima azione per la riga della lista (porting di nextActionLabel di
 * components/collaborations/collab-list-client.tsx del sito).
 */
export function collabNextActionLabel(item: CollaborationItem): string {
  const isInitiator = item.viewer.role === 'initiator';
  const status = item.status ?? 'pending';
  if (status === 'pending') return isInitiator ? 'In attesa della controparte' : 'Accetta o rifiuta';
  if (status === 'negotiation' || status === 'approved') return 'Rivedi e firma';
  if (status === 'contract_pending' && (item.current_step === 3 || item.current_step === 4)) {
    const viewerIsCreator = item.counterpart_role === 'host';
    if (item.current_step === 3 && viewerIsCreator) return 'Carica i biglietti';
    if (item.current_step === 4 && !viewerIsCreator) return 'Carica il calendario';
    return 'In attesa della controparte';
  }
  if (status === 'contract_pending') {
    const signed = isInitiator ? !!item.initiator_accepted_at : !!item.target_accepted_at;
    return signed ? 'In attesa della controparte' : 'Firma il contratto';
  }
  if (status === 'active') {
    const rated = isInitiator ? !!item.rating_by_initiator : !!item.rating_by_target;
    if (item.execution_completed_at && !rated) return 'Invia rating';
    return 'In esecuzione';
  }
  return 'Apri';
}

/** Posizione dello step corrente nella lista degli step ("Step X di N"). */
export function collabStepPosition(currentStep: number | null | undefined, guarantee: boolean): {
  index: number;
  total: number;
} {
  const defs = collabStepDefs(guarantee);
  const step = currentStep ?? 1;
  const found = defs.indexOf(step);
  const index = found >= 0 ? found : Math.max(0, defs.findIndex((n) => n > step));
  return { index, total: defs.length };
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string' && u.length > 0) : [];
}

export class CollaborationService {
  /**
   * Collaborazioni dell'utente loggato (come initiator o target) da GET /api/collaborations/mine.
   * Se la tabella unificata non esiste ancora il sito risponde con items vuoti.
   */
  static async getMyCollaborations(limit = 100): Promise<CollaborationItem[]> {
    const res = await apiGet<{ items?: CollaborationItem[] }>('/api/collaborations/mine', { limit });
    return Array.isArray(res?.items) ? res.items : [];
  }

  /**
   * Dettaglio di una collaborazione (id della tabella unificata) da GET /api/collaborations/[id].
   * Se il sito non manda ancora i campi calcolati (guarantee, is_service_booking, link agli
   * screenshot) si usano ripieghi equivalenti calcolati qui (screenshot: nessuno).
   */
  static async getCollaborationById(id: string): Promise<CollaborationDetail | null> {
    const res = await apiGet<{
      collab?: CollaborationRow;
      initiator?: CollaborationCounterpart | null;
      target?: CollaborationCounterpart | null;
      viewer?: { id: string; role: 'initiator' | 'target' };
      source?: string;
      event_log?: unknown;
      guarantee?: unknown;
      is_service_booking?: unknown;
      service_title?: unknown;
      ticket_screenshot_urls?: unknown;
      calendar_screenshot_urls?: unknown;
    }>(`/api/collaborations/${encodeURIComponent(id)}`);
    if (!res?.collab || !res.viewer) return null;
    const collab = res.collab;
    const eventLog = Array.isArray(res.event_log)
      ? (res.event_log as CollabEvent[]).filter((e) => !!e && typeof e === 'object' && typeof e.action === 'string')
      : [];
    return {
      collab,
      initiator: res.initiator ?? null,
      target: res.target ?? null,
      viewer: res.viewer,
      source: res.source === 'pre_m4' ? 'pre_m4' : 'm4',
      eventLog,
      guarantee: typeof res.guarantee === 'boolean' ? res.guarantee : collabNeedsGuarantee(collab),
      isServiceBooking:
        typeof res.is_service_booking === 'boolean' ? res.is_service_booking : isJollyServiceBookingRow(collab),
      serviceTitle: typeof res.service_title === 'string' && res.service_title ? res.service_title : null,
      ticketScreenshotUrls: asStringArray(res.ticket_screenshot_urls),
      calendarScreenshotUrls: asStringArray(res.calendar_screenshot_urls),
    };
  }

  /**
   * Azione del funnel via POST /api/collaborations/[id]/action ({ action, payload }).
   * Le regole (solo il destinatario accetta/rifiuta, firma solo allo step 2, ecc.) le applica
   * il server: in caso di transizione non valida lancia ApiError con il messaggio del sito.
   */
  static async performAction(
    id: string,
    action: CollaborationAction,
    payload?: Record<string, unknown>
  ): Promise<CollaborationActionResult> {
    const res = await apiPost<{ step?: number | null; status?: CollaborationStatus | null }>(
      `/api/collaborations/${encodeURIComponent(id)}/action`,
      payload ? { action, payload } : { action }
    );
    return { step: res?.step ?? null, status: res?.status ?? null };
  }

  /** Step 2: nuovi termini (annulla le firme già date). terms deve contenere `proposal` (testo). */
  static proposeTerms(id: string, terms: CollaborationTerms): Promise<CollaborationActionResult> {
    return CollaborationService.performAction(id, 'propose', { terms });
  }

  /** Step 2: "Accetto e firmo". */
  static sign(id: string): Promise<CollaborationActionResult> {
    return CollaborationService.performAction(id, 'sign');
  }

  /** Step 5: segna l'esecuzione come completata. */
  static markExecuted(id: string): Promise<CollaborationActionResult> {
    return CollaborationService.performAction(id, 'mark_executed');
  }

  /** Step 5: rating intero 1-5 + feedback facoltativo (max 2000 caratteri, tagliato dal server). */
  static rate(id: string, rating: number, feedback?: string): Promise<CollaborationActionResult> {
    const text = feedback?.trim();
    return CollaborationService.performAction(id, 'rate', {
      rating: Math.round(rating),
      ...(text ? { feedback: text.slice(0, 2000) } : {}),
    });
  }

  /** Prenotazione servizio jolly: il jolly conferma. */
  static confirmBooking(id: string): Promise<CollaborationActionResult> {
    return CollaborationService.performAction(id, 'confirm_booking');
  }

  /**
   * Step 3 (creator: biglietti) / step 4 (host: calendario): POST multipart
   * /api/collaborations/[id]/guarantee, campo "files" (1-6 immagini). Il server completa lo
   * step al primo invio: tutti gli screenshot vanno mandati in UNA sola richiesta
   * (Vercel accetta ~4,5 MB per richiesta: il chiamante deve comprimerli).
   */
  static async uploadGuaranteeScreenshots(
    id: string,
    files: CollaborationUploadFile[]
  ): Promise<{ step: number | null }> {
    const form = new FormData();
    files.forEach((f) => {
      // React Native: il file si passa come { uri, name, type }
      form.append('files', { uri: f.uri, name: f.name, type: f.type } as unknown as Blob);
    });
    const res = await apiPost<{ step?: number | null }>(
      `/api/collaborations/${encodeURIComponent(id)}/guarantee`,
      form,
      { timeoutMs: 90000 }
    );
    return { step: res?.step ?? null };
  }

  /** L'utente può accettare/rifiutare: è il destinatario e la richiesta è in attesa (step 1). */
  static canRespond(item: { status: CollaborationStatus | null; viewer: { role: 'initiator' | 'target' } }): boolean {
    return item.viewer.role === 'target' && (item.status ?? 'pending') === 'pending';
  }

  /** Collaborazione ancora aperta (non rifiutata/annullata/scaduta/completata). */
  static isOpen(status: CollaborationStatus | null | undefined): boolean {
    return !CLOSED_STATUSES.includes((status ?? 'pending') as CollaborationStatus);
  }

  /**
   * @deprecated Le collaborazioni si gestiscono nell'app (ProfileStack 'CollabList' / 'CollabDetail').
   * Resta solo finché DashboardScreen non passa alle schermate native; poi va eliminato.
   */
  static websiteUrl(id?: string | null): string {
    const base = `${config.website.baseUrl}/collaborations`;
    return id ? `${base}/${encodeURIComponent(id)}` : base;
  }

  /**
   * Host → creator/jolly: POST /api/collaborations/request.
   * Il server verifica i ruoli, evita i duplicati (400 "Hai già richiesto…"), scrive anche nella
   * tabella unificata e notifica il destinatario. `propertyId` è obbligatorio se l'host ha più
   * di una struttura attiva.
   */
  static async hostRequestCollaboration(
    creatorId: string,
    input: CollaborationRequestInput & { propertyId?: string | null } = {}
  ): Promise<void> {
    await apiPost('/api/collaborations/request', {
      creatorId,
      propertyId: input.propertyId || undefined,
      message: input.message?.trim() || undefined,
      requestedStartDate: input.requestedStartDate || undefined,
      requestedEndDate: input.requestedEndDate || undefined,
      requestedNights: input.requestedNights || undefined,
    });
  }

  /**
   * Creator → host: POST /api/kol-bed/creator-request (la RLS non consente al creator di inserire
   * in host_creator_collaboration_requests). Duplicati: 400 "Hai già inviato una richiesta…".
   */
  static async creatorRequestCollaboration(hostId: string, input: CollaborationRequestInput = {}): Promise<void> {
    await apiPost('/api/kol-bed/creator-request', {
      host_id: hostId,
      message: input.message?.trim() || undefined,
      requestedStartDate: input.requestedStartDate || undefined,
      requestedEndDate: input.requestedEndDate || undefined,
      requestedNights: input.requestedNights || undefined,
    });
  }

  /**
   * Strutture attive di un host (colonne esplicite, filtro su owner_id).
   * Leggibili dal client: la RLS di properties consente SELECT delle strutture attive.
   */
  static async getActivePropertiesOfHost(hostId: string): Promise<CollaborationPropertyOption[]> {
    const { data, error } = await supabase
      .from('properties')
      .select('id, title, name, city')
      .eq('owner_id', hostId)
      .eq('is_active', true)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data || []) as CollaborationPropertyOption[];
  }

  /**
   * @deprecated Fase 2: i Jolly collaboratori di un host non sono leggibili dal client
   * (host_creator_collaboration_requests non ha status e la RLS mostra le righe solo a host e
   * creator coinvolti). Restituisce sempre [] senza interrogare il DB.
   */
  static async getAcceptedJollyProfilesForHost(_hostId: string): Promise<UserProfile[]> {
    return [];
  }

  /**
   * Verifica se l'host ha già inviato una richiesta a questo creator
   * (solo colonne esistenti in produzione; più righe possibili per gli admin).
   */
  static async hasRequestedCollaboration(hostId: string, creatorId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('host_creator_collaboration_requests')
      .select('id')
      .eq('host_id', hostId)
      .eq('creator_id', creatorId)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return !!data;
  }
}
