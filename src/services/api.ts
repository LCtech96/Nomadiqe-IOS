/**
 * API Client - API del sito Nomadiqe (Next.js, https://www.nomadiqe.com/api/...)
 *
 * Le route del sito accettano la sessione NextAuth (cookie, solo web) OPPURE
 * l'header `Authorization: Bearer <access_token Supabase>` (lib/auth-request.ts
 * → getAuthenticatedUser). L'app usa sempre il Bearer della sessione Supabase.
 *
 * Uso:
 *   const profile = await apiGet<UserProfile>('/api/profile/me');
 *   await apiPost('/api/profile/update', { full_name: 'Mario' });
 *   await apiFetch('/api/follow', { method: 'POST', body: { action: 'follow', followingId } });
 *   // Upload multipart: passare un FormData come body (Content-Type lo imposta fetch)
 *
 * Errori: ogni risposta non 2xx (o errore di rete/timeout) lancia ApiError
 * { status, message, code? }. status 0 = rete/timeout. Le route del sito
 * rispondono con { error: "messaggio" } (a volte anche { code }).
 * Su 401 di una richiesta partita CON il Bearer si tenta UNA volta
 * supabase.auth.refreshSession() e si ripete la richiesta (senza token: nessun refresh).
 * Il timeout copre sia la risposta sia la lettura del corpo.
 */

import { config } from '../constants/config';
import { supabase } from './supabase';

export type ApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type ApiQueryValue = string | number | boolean | null | undefined;

export interface ApiFetchOptions {
  method?: ApiMethod;
  /** Oggetto serializzato in JSON, oppure FormData (upload multipart) inviato così com'è */
  body?: unknown;
  /** Query string; valori null/undefined vengono omessi */
  query?: Record<string, ApiQueryValue>;
  /** Per annullare la richiesta (es. smontaggio schermata) */
  signal?: AbortSignal;
  /** Header aggiuntivi */
  headers?: Record<string, string>;
  /** Default true: aggiunge il Bearer della sessione Supabase. false per route pubbliche */
  auth?: boolean;
  /** Timeout in ms (default config.api.timeout) */
  timeoutMs?: number;
}

/** Errore tipizzato delle API del sito. status 0 = errore di rete o timeout. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  /** Corpo della risposta (JSON o testo) se disponibile */
  readonly data?: unknown;

  constructor(status: number, message: string, code?: string, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError || (!!err && typeof err === 'object' && (err as { name?: string }).name === 'ApiError');
}

/** Costruisce l'URL assoluto di una route del sito (solo path relativi: il token non esce mai dal dominio). */
export function apiUrl(path: string, query?: Record<string, ApiQueryValue>): string {
  const base = config.api.baseUrl;
  let url: string;
  if (/^https?:\/\//i.test(path)) {
    if (!path.startsWith(base + '/')) {
      throw new ApiError(0, `URL non consentito per le API: ${path}`, 'invalid_url');
    }
    url = path;
  } else {
    url = base + (path.startsWith('/') ? path : `/${path}`);
  }
  if (query) {
    const qs = Object.entries(query)
      .filter(([, v]) => v !== null && v !== undefined)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
    if (qs) url += (url.includes('?') ? '&' : '?') + qs;
  }
  return url;
}

async function getAccessToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/** Refresh condiviso: più richieste in 401 contemporanee fanno un solo refresh. */
let refreshInFlight: Promise<string | null> | null = null;

function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const { data, error } = await supabase.auth.refreshSession();
        if (error) return null;
        return data.session?.access_token ?? null;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

function isFormData(body: unknown): body is FormData {
  return typeof FormData !== 'undefined' && body instanceof FormData;
}

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function errorFromResponse(status: number, data: unknown): ApiError {
  let message = '';
  let code: string | undefined;
  if (data && typeof data === 'object') {
    const d = data as { error?: unknown; message?: unknown; code?: unknown };
    if (typeof d.error === 'string') message = d.error;
    else if (d.error && typeof d.error === 'object' && typeof (d.error as { message?: unknown }).message === 'string') {
      message = (d.error as { message: string }).message;
    } else if (typeof d.message === 'string') message = d.message;
    if (typeof d.code === 'string') code = d.code;
    else if (d.error && typeof d.error === 'object' && typeof (d.error as { code?: unknown }).code === 'string') {
      // Envelope { error: { code, message } } delle nuove route del sito (SPEC §0.2.9)
      code = (d.error as { code: string }).code;
    }
  } else if (typeof data === 'string' && data.length < 300) {
    message = data;
  }
  return new ApiError(status, message || `Errore HTTP ${status}`, code, data);
}

/** Risposta già letta per intero (stato + corpo testuale). */
interface RawResponse {
  status: number;
  ok: boolean;
  text: string;
}

function abortError(): Error {
  const err = new Error('Richiesta annullata');
  err.name = 'AbortError';
  return err;
}

/**
 * Rifiuta la promise appena il signal viene annullato (timeout o chiamante), anche se
 * l'implementazione di fetch/res.text() ignora il signal (es. corpo già in lettura).
 */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort);
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function doFetch(
  url: string,
  options: ApiFetchOptions,
  token: string | null
): Promise<RawResponse> {
  const headers: Record<string, string> = { Accept: 'application/json', ...(options.headers ?? {}) };
  let body: FormData | string | undefined;
  if (options.body !== undefined && options.body !== null) {
    if (isFormData(options.body)) {
      body = options.body;
    } else {
      body = JSON.stringify(options.body);
      headers['Content-Type'] = 'application/json';
    }
  }
  if (token) headers.Authorization = `Bearer ${token}`;

  // Timeout + signal del chiamante su un unico AbortController
  const controller = new AbortController();
  const external = options.signal;
  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener('abort', onExternalAbort);
  }
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? config.api.timeout);

  try {
    const res = await untilAborted(
      fetch(url, {
        method: options.method ?? (body !== undefined ? 'POST' : 'GET'),
        headers,
        body,
        signal: controller.signal,
      }),
      controller.signal
    );
    // Il timeout resta attivo anche durante la lettura del corpo
    let text = '';
    try {
      text = await untilAborted(res.text(), controller.signal);
    } catch (err) {
      if (timedOut || external?.aborted) throw err;
      // Corpo illeggibile (connessione interrotta): per un 2xx è un errore di rete,
      // per un errore HTTP basta lo stato
      if (res.ok) throw new ApiError(0, 'Risposta del server incompleta', 'network_error');
    }
    return { status: res.status, ok: res.ok, text };
  } catch (err) {
    if (timedOut) throw new ApiError(0, 'Timeout della richiesta', 'timeout');
    // Annullata dal chiamante: rilancia l'AbortError
    if (external?.aborted) throw err;
    if (isApiError(err)) throw err;
    throw new ApiError(0, (err as Error)?.message || 'Errore di rete', 'network_error');
  } finally {
    clearTimeout(timer);
    if (external) external.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Chiama una route del sito e restituisce il JSON parsato (null se corpo vuoto).
 * Lancia ApiError se la risposta non è 2xx.
 */
export async function apiFetch<T = unknown>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const url = apiUrl(path, options.query);
  const useAuth = options.auth !== false;

  let token = useAuth ? await getAccessToken() : null;
  let res = await doFetch(url, options, token);

  // Token scaduto/revocato: un solo tentativo di refresh, poi si ripete la richiesta.
  // Solo se il Bearer è stato davvero inviato: senza sessione un 401 è la risposta definitiva
  if (res.status === 401 && token) {
    const refreshed = await refreshAccessToken();
    if (refreshed && refreshed !== token) {
      token = refreshed;
      res = await doFetch(url, options, token);
    }
  }

  const data = parseBody(res.text);
  if (!res.ok) throw errorFromResponse(res.status, data);
  return data as T;
}

/** GET con query opzionale. */
export function apiGet<T = unknown>(
  path: string,
  query?: Record<string, ApiQueryValue>,
  options: Omit<ApiFetchOptions, 'method' | 'body' | 'query'> = {}
): Promise<T> {
  return apiFetch<T>(path, { ...options, method: 'GET', query });
}

/** POST con body JSON (o FormData). */
export function apiPost<T = unknown>(
  path: string,
  body?: unknown,
  options: Omit<ApiFetchOptions, 'method' | 'body'> = {}
): Promise<T> {
  return apiFetch<T>(path, { ...options, method: 'POST', body: body ?? {} });
}

export default apiFetch;
