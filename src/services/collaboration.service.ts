/**
 * Richieste di collaborazione KOL&BED (host ↔ creator/jolly).
 *
 * Fase 1 (backend di produzione):
 * - `host_creator_collaboration_requests` in produzione ha solo id, host_id, creator_id,
 *   property_id, created_at (+ colonne dettagli lato server): NON esistono status,
 *   initiated_by, request_extras, preferred_dates_*, kolbed_partial_type… Non ha policy
 *   UPDATE (gli update dal client non toccano nessuna riga) e l'INSERT è consentito solo
 *   all'host (host_id = auth.uid()).
 * - Lo stato delle richieste vive nella tabella unificata `collaboration_requests`,
 *   gestita SOLO dalle API del sito (Bearer Supabase, vedi services/api.ts):
 *     GET  /api/collaborations/mine          → lista (utente initiator o target)
 *     GET  /api/collaborations/[id]          → dettaglio
 *     POST /api/collaborations/[id]/action   → accept / reject / cancel
 *     POST /api/collaborations/request       → host → creator/jolly
 *     POST /api/kol-bed/creator-request      → creator → host
 * - I punti li assegna il server (nessuna chiamata a points.service).
 * - Fase 2: controproposte (propose), firma, biglietti e calendario (wizard in 5 step)
 *   restano sul sito: l'app mostra il link alla pagina della collaborazione.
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

/** Azioni che l'app esegue in Fase 1 via POST /api/collaborations/[id]/action. */
export type CollaborationAction = 'accept' | 'reject' | 'cancel';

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
  offer_covers_travel_costs?: boolean | null;
  offer_travel_budget_notes?: string | null;
  created_at: string;
  updated_at?: string | null;
  expires_at?: string | null;
}

/** Risposta di GET /api/collaborations/[id]. */
export interface CollaborationDetail {
  collab: CollaborationRow;
  initiator: CollaborationCounterpart | null;
  target: CollaborationCounterpart | null;
  viewer: { id: string; role: 'initiator' | 'target' };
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

export class CollaborationService {
  /**
   * Collaborazioni dell'utente loggato (come initiator o target) da GET /api/collaborations/mine.
   * Se la tabella unificata non esiste ancora il sito risponde con items vuoti.
   */
  static async getMyCollaborations(limit = 100): Promise<CollaborationItem[]> {
    const res = await apiGet<{ items?: CollaborationItem[] }>('/api/collaborations/mine', { limit });
    return Array.isArray(res?.items) ? res.items : [];
  }

  /** Dettaglio di una collaborazione (id della tabella unificata) da GET /api/collaborations/[id]. */
  static async getCollaborationById(id: string): Promise<CollaborationDetail | null> {
    const res = await apiGet<Partial<CollaborationDetail>>(`/api/collaborations/${encodeURIComponent(id)}`);
    if (!res?.collab || !res.viewer) return null;
    return {
      collab: res.collab,
      initiator: res.initiator ?? null,
      target: res.target ?? null,
      viewer: res.viewer,
    };
  }

  /**
   * Accetta / rifiuta / annulla via POST /api/collaborations/[id]/action.
   * Le regole (solo il destinatario accetta/rifiuta una richiesta in attesa, ecc.) le applica
   * il server: in caso di transizione non valida lancia ApiError con il messaggio del sito.
   */
  static async performAction(id: string, action: CollaborationAction): Promise<void> {
    await apiPost(`/api/collaborations/${encodeURIComponent(id)}/action`, { action });
  }

  /** L'utente può accettare/rifiutare: è il destinatario e la richiesta è in attesa (step 1). */
  static canRespond(item: { status: CollaborationStatus | null; viewer: { role: 'initiator' | 'target' } }): boolean {
    return item.viewer.role === 'target' && (item.status ?? 'pending') === 'pending';
  }

  /** Collaborazione ancora aperta (non rifiutata/annullata/scaduta/completata). */
  static isOpen(status: CollaborationStatus | null | undefined): boolean {
    return !CLOSED_STATUSES.includes((status ?? 'pending') as CollaborationStatus);
  }

  /** Pagina del sito dove gestire la collaborazione (controproposte, firma, biglietti…). */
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
