/**
 * Limite giornaliero degli swipe KOL&BED (stessa regola del sito, contata dal server).
 *
 * Route del sito app/api/kol-bed/swipe/route.ts (Bearer Supabase):
 *   GET  → { pro, used, limit }            limit = null → nessun limite
 *   POST → { allowed, pro, used, limit }    registra uno swipe; allowed=false se il limite
 *                                           di oggi (ora italiana) è già raggiunto
 * Limitati: host, creator e jolly con account Base (3 al giorno). Gli altri ruoli: nessun limite.
 *
 * Apple 3.1.1: nell'app NON si promuove né si collega l'account a pagamento. Il campo `pro`
 * della risposta viene ignorato e al limite si mostra solo un messaggio neutro.
 */

import { apiGet, apiPost } from '../../services/api';

/** Messaggio neutro mostrato quando il limite di oggi è raggiunto (nessun invito all'upgrade). */
export const KOLBED_SWIPE_LIMIT_TITLE = 'Limite giornaliero';
export const KOLBED_SWIPE_LIMIT_MESSAGE = 'Hai raggiunto il limite giornaliero, torna domani';

/** Ruoli a cui il sito applica il limite (gli altri hanno swipe illimitati). */
export const KOLBED_LIMITED_ROLES = ['host', 'creator', 'jolly'] as const;

export interface KolbedSwipeQuota {
  used: number;
  /** null = nessun limite per questo account */
  limit: number | null;
}

export interface KolbedSwipeCheck {
  allowed: boolean;
  /** Stato aggiornato dal server, null se la richiesta non è andata a buon fine */
  quota: KolbedSwipeQuota | null;
}

interface SwipeApiResponse {
  allowed?: unknown;
  used?: unknown;
  limit?: unknown;
}

function toQuota(res: SwipeApiResponse | null | undefined): KolbedSwipeQuota | null {
  if (!res || typeof res !== 'object') return null;
  const used = Number(res.used);
  const limit = res.limit === null || res.limit === undefined ? null : Number(res.limit);
  return {
    used: Number.isFinite(used) && used > 0 ? used : 0,
    limit: limit !== null && Number.isFinite(limit) ? limit : null,
  };
}

/** true se con questo stato non si possono fare altri swipe oggi. */
export function isKolbedSwipeLimitReached(quota: KolbedSwipeQuota | null | undefined): boolean {
  return !!quota && quota.limit !== null && quota.used >= quota.limit;
}

/** Stato corrente (GET). null se non disponibile: in quel caso si chiede al server a ogni swipe. */
export async function fetchKolbedSwipeQuota(): Promise<KolbedSwipeQuota | null> {
  try {
    return toQuota(await apiGet<SwipeApiResponse>('/api/kol-bed/swipe'));
  } catch (err) {
    console.warn('[kolbed] stato swipe non disponibile:', (err as Error)?.message);
    return null;
  }
}

/**
 * Registra uno swipe (POST). Il server decide: allowed=false solo con una risposta esplicita.
 * Errori di rete / server: lo swipe è consentito (come il sito, che senza stato non blocca).
 */
export async function registerKolbedSwipe(): Promise<KolbedSwipeCheck> {
  try {
    const res = await apiPost<SwipeApiResponse>('/api/kol-bed/swipe');
    const quota = toQuota(res);
    return { allowed: res?.allowed !== false, quota };
  } catch (err) {
    console.warn('[kolbed] swipe non registrato:', (err as Error)?.message);
    return { allowed: true, quota: null };
  }
}
