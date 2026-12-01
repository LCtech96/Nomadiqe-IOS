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
