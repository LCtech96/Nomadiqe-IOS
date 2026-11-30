/**
 * Moderation Service
 * Segnalazioni e blocco utenti (requisito App Store 1.2 per i contenuti generati dagli utenti).
 *
 * Contratto con le API del sito (Bearer Supabase, services/api.ts):
 *   POST /api/moderation/report  { targetType, targetId, reason, details? } → { ok: true }
 *        targetType: 'post' | 'comment' | 'user' | 'message' | 'property'
 *        reason:     'spam' | 'inappropriate' | 'harassment' | 'fake' | 'other'
 *   POST /api/moderation/block   { userId, block }                          → { ok: true }
 *   GET  /api/moderation/blocked                                            → { items: [{ userId, username, full_name, avatar_url }] }
 * Finché le migration non sono applicate in produzione le route rispondono
 * 503 { code: 'not_enabled' } (o 404 se la route non è ancora pubblicata): l'app mostra
 * "Funzione in attivazione" e non va mai in crash.
 *
 * Blocco: l'effetto è IMMEDIATO e lato client. Gli id bloccati stanno in uno store locale
 * (persistito in AsyncStorage per utente) e le schermate filtrano post, commenti, messaggi e
 * conversazioni di quegli utenti (useBlockedUsers / withoutBlocked). Finché il server non
 * applica il blocco l'utente bloccato può ancora scriverti: i testi dell'app dicono solo che
 * viene nascosto dal tuo feed e dalle tue chat.
 * Se il server non è ancora attivo il blocco resta locale ("in attesa") e viene inviato
 * al server appena GET /api/moderation/blocked risponde.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { apiGet, apiPost, isApiError } from './api';
import { supabase } from './supabase';

export type ReportTargetType = 'post' | 'comment' | 'user' | 'message' | 'property';
export type ReportReason = 'spam' | 'inappropriate' | 'harassment' | 'fake' | 'other';

/** Motivi di segnalazione (ordine mostrato nel ReportSheet). */
export const REPORT_REASONS: { value: ReportReason; label: string; icon: string }[] = [
  { value: 'spam', label: 'Spam', icon: 'mail-unread-outline' },
  { value: 'inappropriate', label: 'Contenuto inappropriato', icon: 'eye-off-outline' },
  { value: 'harassment', label: 'Molestie', icon: 'hand-left-outline' },
  { value: 'fake', label: 'Profilo falso', icon: 'person-remove-outline' },
  { value: 'other', label: 'Altro', icon: 'ellipsis-horizontal-circle-outline' },
];

/** Lunghezza massima dei dettagli facoltativi della segnalazione. */
export const REPORT_DETAILS_MAX_LENGTH = 1000;

/** Messaggio mostrato quando le route di moderazione non sono ancora attive in produzione. */
export const MODERATION_NOT_ENABLED_MESSAGE = 'Funzione in attivazione';

/** Conferma mostrata dopo una segnalazione inviata. */
export const REPORT_SENT_MESSAGE = 'Segnalazione inviata, la verificheremo entro 24 ore';

export interface BlockedUser {
  userId: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
}

interface BlockedApiResponse {
  items?: Array<Partial<BlockedUser> & { userId?: string }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * true se la funzione non è ancora attiva sul server:
 * - 503 { code: 'not_enabled' } (contratto delle route di moderazione)
 * - 404 con pagina HTML / corpo vuoto (route non ancora pubblicata sul sito)
 */
export function isModerationNotEnabled(err: unknown): boolean {
  if (!isApiError(err)) return false;
  if (err.code === 'not_enabled') return true;
  if (err.status === 503 && !err.code) return true;
  if (err.status === 404 && (err.data === null || err.data === undefined || typeof err.data === 'string')) return true;
  return false;
}

/** Messaggio d'errore leggibile per una chiamata di moderazione fallita. */
export function moderationErrorMessage(err: unknown, fallback: string): string {
  if (isModerationNotEnabled(err)) return MODERATION_NOT_ENABLED_MESSAGE;
  if (isApiError(err)) {
    if (err.status === 0) return 'Connessione assente. Riprova.';
    if (err.status === 401) return 'Sessione scaduta: accedi di nuovo.';
    if (err.status === 429) return 'Troppe richieste: riprova tra qualche minuto.';
    if (err.message && err.status >= 400 && err.status < 500) return err.message;
  }
  return fallback;
}

// ---------------------------------------------------------------------------
// Store locale degli utenti bloccati
// ---------------------------------------------------------------------------

const STORAGE_PREFIX = 'nomadiqe.moderation.blocked.';

interface PersistedBlocked {
  /** Tutti gli id bloccati (server + locali) */
  ids: string[];
  /** Bloccati mentre il server non era attivo: da inviare al server appena possibile */
  pending: string[];
}

type Listener = () => void;

const EMPTY_SET: ReadonlySet<string> = new Set<string>();

class BlockedUsersStore {
  private ownerId: string | null = null;
  private snapshot: ReadonlySet<string> = EMPTY_SET;
  private pending = new Set<string>();
  private listeners = new Set<Listener>();
  private loadPromise: Promise<void> | null = null;
  private syncedWithServer = false;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ReadonlySet<string> => this.snapshot;

  has(userId: string | null | undefined): boolean {
    return !!userId && this.snapshot.has(userId);
  }

  /** Carica (una volta per utente) gli id dal dispositivo e poi dal server. */
  ensureLoaded(ownerId: string | null | undefined): Promise<void> {
    const owner = ownerId && UUID_RE.test(ownerId) ? ownerId : null;
    if (owner !== this.ownerId) {
      this.ownerId = owner;
      this.pending = new Set();
      this.syncedWithServer = false;
      this.loadPromise = null;
      this.setIds(EMPTY_SET, false);
    }
    if (!owner) return Promise.resolve();
    if (!this.loadPromise) {
      this.loadPromise = this.load(owner).catch((err) => {
        console.warn('[moderation] utenti bloccati non caricati:', (err as Error)?.message);
      });
    }
    return this.loadPromise;
  }

  /** Aggiorna lo store con la lista del server (unione con i blocchi locali ancora in attesa). */
  applyServerList(ids: string[]): void {
    this.syncedWithServer = true;
    const next = new Set(ids.filter((id) => UUID_RE.test(id)));
    for (const id of this.pending) next.add(id);
    this.setIds(next, true);
  }

  /** Blocco/sblocco locale immediato. pendingServer: il server non l'ha ancora registrato. */
  setLocal(userId: string, blocked: boolean, pendingServer: boolean): void {
    const next = new Set(this.snapshot);
    if (blocked) {
      next.add(userId);
      if (pendingServer) this.pending.add(userId);
      else this.pending.delete(userId);
    } else {
      next.delete(userId);
      this.pending.delete(userId);
    }
    this.setIds(next, true);
  }

  isSyncedWithServer(): boolean {
    return this.syncedWithServer;
  }

  private async load(owner: string): Promise<void> {
    // 1. Dispositivo: effetto immediato anche offline
    try {
      const raw = await AsyncStorage.getItem(STORAGE_PREFIX + owner);
      if (raw && this.ownerId === owner) {
        const parsed = JSON.parse(raw) as Partial<PersistedBlocked>;
        const ids = Array.isArray(parsed.ids) ? parsed.ids.filter((id) => typeof id === 'string') : [];
        const pending = Array.isArray(parsed.pending) ? parsed.pending.filter((id) => typeof id === 'string') : [];
        this.pending = new Set(pending);
        this.setIds(new Set([...ids, ...this.snapshot]), false);
      }
    } catch {
      // storage illeggibile: si riparte dal server
    }

    // 2. Server (se attivo): fonte di verità + invio dei blocchi rimasti in attesa
    try {
      const res = await apiGet<BlockedApiResponse>('/api/moderation/blocked');
      if (this.ownerId !== owner) return;
      const ids = (Array.isArray(res?.items) ? res.items : [])
        .map((it) => (typeof it?.userId === 'string' ? it.userId : ''))
        .filter(Boolean);
      this.applyServerList(ids);
      await this.flushPending(owner);
    } catch (err) {
      if (!isModerationNotEnabled(err)) {
        console.warn('[moderation] lista bloccati dal server non disponibile:', (err as Error)?.message);
      }
    }
  }

  private async flushPending(owner: string): Promise<void> {
    for (const userId of Array.from(this.pending)) {
      if (this.ownerId !== owner) return;
      try {
        await apiPost('/api/moderation/block', { userId, block: true });
        this.pending.delete(userId);
      } catch (err) {
        if (isModerationNotEnabled(err)) return;
        console.warn('[moderation] blocco in attesa non inviato:', (err as Error)?.message);
      }
    }
    void this.persist();
  }

  private setIds(next: ReadonlySet<string>, persist: boolean): void {
    this.snapshot = next.size === 0 ? EMPTY_SET : next;
    for (const listener of Array.from(this.listeners)) listener();
    if (persist) void this.persist();
  }

  private async persist(): Promise<void> {
    const owner = this.ownerId;
    if (!owner) return;
    const data: PersistedBlocked = { ids: Array.from(this.snapshot), pending: Array.from(this.pending) };
    try {
      await AsyncStorage.setItem(STORAGE_PREFIX + owner, JSON.stringify(data));
    } catch {
      // non bloccante
    }
  }
}

const blockedStore = new BlockedUsersStore();

async function currentUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

export interface SetBlockedResult {
  /** true se il server ha registrato il blocco/sblocco; false se per ora vale solo sul dispositivo */
  serverSynced: boolean;
}

export interface BlockedUsersResult {
  items: BlockedUser[];
  /** false se le route del sito non sono ancora attive (lista solo dal dispositivo) */
  serverEnabled: boolean;
}

export class ModerationService {
  /** Invia una segnalazione. Lancia ApiError (vedi isModerationNotEnabled per il 503). */
  static async report(input: {
    targetType: ReportTargetType;
    targetId: string;
    reason: ReportReason;
    details?: string | null;
  }): Promise<void> {
    const details = (input.details ?? '').trim().slice(0, REPORT_DETAILS_MAX_LENGTH);
    await apiPost('/api/moderation/report', {
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      ...(details ? { details } : {}),
    });
  }

  /**
   * Blocca/sblocca un utente. L'effetto locale è immediato (contenuti nascosti subito);
   * se il server non è ancora attivo resta solo sul dispositivo (serverSynced=false).
   * Per altri errori lo stato locale torna com'era e l'errore viene rilanciato.
   */
  static async setBlocked(userId: string, block: boolean): Promise<SetBlockedResult> {
    if (!UUID_RE.test(userId)) throw new Error('Utente non valido.');
    await blockedStore.ensureLoaded(await currentUserId());
    const wasBlocked = blockedStore.has(userId);
    blockedStore.setLocal(userId, block, true);
    try {
      await apiPost('/api/moderation/block', { userId, block });
      blockedStore.setLocal(userId, block, false);
      return { serverSynced: true };
    } catch (err) {
      if (isModerationNotEnabled(err)) {
        // Resta locale: il blocco verrà inviato quando il server sarà attivo
        return { serverSynced: false };
      }
      blockedStore.setLocal(userId, wasBlocked, false);
      throw err;
    }
  }

  /**
   * Utenti bloccati: dal server se attivo, altrimenti quelli bloccati sul dispositivo
   * (profili pubblici letti da `profiles`, colonne pubbliche).
   */
  static async getBlockedUsers(): Promise<BlockedUsersResult> {
    await blockedStore.ensureLoaded(await currentUserId());
    try {
      const res = await apiGet<BlockedApiResponse>('/api/moderation/blocked');
      const items: BlockedUser[] = [];
      for (const it of Array.isArray(res?.items) ? res.items : []) {
        if (!it || typeof it.userId !== 'string') continue;
        items.push({
          userId: it.userId,
          username: it.username ?? null,
          full_name: it.full_name ?? null,
          avatar_url: it.avatar_url ?? null,
        });
      }
      blockedStore.applyServerList(items.map((i) => i.userId));
      // Blocchi locali non ancora sul server: mostrati comunque
      const known = new Set(items.map((i) => i.userId));
      const localOnly = Array.from(blockedStore.getSnapshot()).filter((id) => !known.has(id));
      const extra = await ModerationService.loadLocalProfiles(localOnly);
      return { items: [...items, ...extra], serverEnabled: true };
    } catch (err) {
      if (!isModerationNotEnabled(err)) throw err;
      const items = await ModerationService.loadLocalProfiles(Array.from(blockedStore.getSnapshot()));
      return { items, serverEnabled: false };
    }
  }

  /** Id bloccati al momento (snapshot dello store locale). */
  static getBlockedIds(): ReadonlySet<string> {
    return blockedStore.getSnapshot();
  }

  /** true se l'utente è bloccato (store locale). */
  static isBlocked(userId: string | null | undefined): boolean {
    return blockedStore.has(userId);
  }

  /** Carica lo store degli utenti bloccati per l'utente loggato. */
  static ensureBlockedLoaded(ownerId: string | null | undefined): Promise<void> {
    return blockedStore.ensureLoaded(ownerId);
  }

  private static async loadLocalProfiles(ids: string[]): Promise<BlockedUser[]> {
    const valid = ids.filter((id) => UUID_RE.test(id));
    if (valid.length === 0) return [];
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, full_name, avatar_url')
      .in('id', valid);
    const byId = new Map<string, { id: string; username?: string | null; full_name?: string | null; avatar_url?: string | null }>();
    if (!error) {
      for (const p of (data ?? []) as Array<{ id: string; username?: string | null; full_name?: string | null; avatar_url?: string | null }>) {
        byId.set(p.id, p);
      }
    }
    return valid.map((id) => {
      const p = byId.get(id);
      return {
        userId: id,
        username: p?.username ?? null,
        full_name: p?.full_name ?? null,
        avatar_url: p?.avatar_url ?? null,
      };
    });
  }
}

/**
 * Utenti bloccati dall'utente loggato, aggiornati in tempo reale (store locale).
 * Uso: const { isBlocked } = useBlockedUsers(user?.id); posts.filter(p => !isBlocked(p.author_id))
 */
export function useBlockedUsers(ownerId: string | null | undefined): {
  blockedIds: ReadonlySet<string>;
  isBlocked: (userId: string | null | undefined) => boolean;
} {
  useEffect(() => {
    void blockedStore.ensureLoaded(ownerId);
  }, [ownerId]);
  const blockedIds = useSyncExternalStore(blockedStore.subscribe, blockedStore.getSnapshot, blockedStore.getSnapshot);
  const isBlocked = useCallback((userId: string | null | undefined) => !!userId && blockedIds.has(userId), [blockedIds]);
  return { blockedIds, isBlocked };
}

/** Filtra gli elementi scritti da utenti bloccati. */
export function withoutBlocked<T>(
  items: T[],
  blockedIds: ReadonlySet<string>,
  authorOf: (item: T) => string | null | undefined
): T[] {
  if (blockedIds.size === 0) return items;
  return items.filter((item) => {
    const author = authorOf(item);
    return !author || !blockedIds.has(author);
  });
}

export default ModerationService;
