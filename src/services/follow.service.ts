/**
 * Follow Service
 * Segui / smetti di seguire e contatori follower.
 *
 * In produzione la tabella `follows` è in SOLA LETTURA per i client (policy SELECT true,
 * nessuna policy INSERT/DELETE): stato e contatori si leggono direttamente, mentre
 * follow/unfollow passano da POST /api/follow del sito (Bearer Supabase):
 *   { action: 'follow' | 'unfollow', followingId } → { success: true, following: boolean }
 * Il server crea anche la notifica "Nuovo follower" al profilo seguito.
 */

import { supabase } from './supabase';
import { apiPost, isApiError } from './api';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FollowCounts {
  /** null se il conteggio non è disponibile */
  followers: number | null;
  following: number | null;
}

interface FollowApiResponse {
  success?: boolean;
  following?: boolean;
}

export class FollowService {
  /** viewer segue target? (false in caso di errore di lettura) */
  static async isFollowing(viewerId: string | null | undefined, targetId: string): Promise<boolean> {
    if (!viewerId || viewerId === targetId || !UUID_RE.test(viewerId) || !UUID_RE.test(targetId)) return false;
    const { data, error } = await supabase
      .from('follows')
      .select('id')
      .eq('follower_id', viewerId)
      .eq('following_id', targetId)
      .maybeSingle();
    if (error) {
      console.warn('[follow] stato non letto:', error.message);
      return false;
    }
    return !!data;
  }

  /** Follower e seguiti di un utente (come la pagina profilo del sito). Errori → null. */
  static async getCounts(userId: string): Promise<FollowCounts> {
    if (!UUID_RE.test(userId)) return { followers: null, following: null };
    const [followersRes, followingRes] = await Promise.all([
      supabase.from('follows').select('id', { count: 'exact', head: true }).eq('following_id', userId),
      supabase.from('follows').select('id', { count: 'exact', head: true }).eq('follower_id', userId),
    ]);
    return {
      followers: followersRes.error ? null : followersRes.count ?? 0,
      following: followingRes.error ? null : followingRes.count ?? 0,
    };
  }

  /**
   * Segui / smetti di seguire tramite POST /api/follow.
   * Restituisce lo stato finale dichiarato dal server. Lancia ApiError in caso di errore.
   */
  static async setFollowing(targetId: string, follow: boolean): Promise<boolean> {
    const res = await apiPost<FollowApiResponse>('/api/follow', {
      action: follow ? 'follow' : 'unfollow',
      followingId: targetId,
    });
    return typeof res?.following === 'boolean' ? res.following : follow;
  }

  /** Messaggio leggibile per un errore di follow. */
  static errorMessage(err: unknown): string {
    if (isApiError(err)) {
      if (err.status === 0) return 'Connessione assente. Riprova.';
      if (err.status === 401) return 'Sessione scaduta: accedi di nuovo.';
      if (err.status === 400 && err.message) return err.message;
    }
    return 'Operazione non riuscita. Riprova.';
  }
}

export default FollowService;
