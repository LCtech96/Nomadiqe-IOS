/**
 * Flag pubblici di runtime: GET /api/app-config del sito (SPEC §0.3, §11 P0).
 *
 * Risposta del sito (sottoinsieme pubblico delle impostazioni ricavi, cache 60 s lato server):
 *   { iapEnabled, iapProductIds, allowExpoGoReturn, appBrowserMode, travelerFastTrack,
 *     kolbedFreeDailySwipes, legalVersions }
 *
 * - Cache in memoria di 60 s; richieste concorrenti condividono un'unica fetch.
 * - Offline / route assente / risposta non valida: ultimo valore valido se c'è, altrimenti i
 *   DEFAULT (= seed di 198, cioè il comportamento di oggi; IAP sempre spento). Dopo un errore
 *   non si ritenta per 15 s, per non martellare il server.
 * - Route pubblica: nessun Bearer (auth: false).
 */

import { apiGet } from './api';

export type AppBrowserMode = 'auth_session' | 'browser';

export interface AppConfig {
  /** billing.ios_iap_enabled: vendita dei piani digitali con Apple IAP (mai in Expo Go). */
  iapEnabled: boolean;
  /** billing.ios_iap_product_ids: id dei prodotti App Store (null se non ancora creati). */
  iapProductIds: Record<string, string | null>;
  /** payments.allow_expo_go_return: il sito accetta return URL exp:// / exps:// (Expo Go). */
  allowExpoGoReturn: boolean;
  /** payments.app_browser_mode: come services/payments/checkoutSheet.ts apre la Checkout. */
  appBrowserMode: AppBrowserMode;
  /** onboarding.traveler_fast_track: i viaggiatori saltano l'approvazione della waitlist. */
  travelerFastTrack: boolean;
  /** kolbed.free_daily_swipes: swipe giornalieri per gli utenti senza Pro. */
  kolbedFreeDailySwipes: number;
  /** legal.current_versions: versione corrente di ogni documento legale. */
  legalVersions: Record<string, string>;
}

/** Valori seed di 198 (comportamento di oggi), usati finché il sito non risponde. */
export const DEFAULT_APP_CONFIG: Readonly<AppConfig> = Object.freeze({
  iapEnabled: false,
  iapProductIds: Object.freeze({
    pro_monthly: null,
    annual_host: null,
    annual_creator: null,
    annual_jolly: null,
  }) as Record<string, string | null>,
  allowExpoGoReturn: true,
  appBrowserMode: 'auth_session' as AppBrowserMode,
  travelerFastTrack: false,
  kolbedFreeDailySwipes: 3,
  legalVersions: Object.freeze({
    terms: '1.0',
    privacy: '1.0',
    host_terms: '1.0',
    cancellation: '1.0',
    creator_terms: '1.0',
    jolly_terms: '1.0',
    shuttle_terms: '1.0',
    community_rules: '1.0',
  }) as Record<string, string>,
});

const CACHE_TTL_MS = 60_000;
const ERROR_BACKOFF_MS = 15_000;
const REQUEST_TIMEOUT_MS = 8_000;

interface CacheEntry {
  value: AppConfig;
  fetchedAt: number;
}

let cache: CacheEntry | null = null;
let lastErrorAt = 0;
let inFlight: Promise<AppConfig> | null = null;
const listeners = new Set<(config: AppConfig) => void>();

function cloneDefaults(): AppConfig {
  return {
    ...DEFAULT_APP_CONFIG,
    iapProductIds: { ...DEFAULT_APP_CONFIG.iapProductIds },
    legalVersions: { ...DEFAULT_APP_CONFIG.legalVersions },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function asNonNegativeInt(value: unknown, fallback: number): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function asBrowserMode(value: unknown, fallback: AppBrowserMode): AppBrowserMode {
  return value === 'auth_session' || value === 'browser' ? value : fallback;
}

function asProductIds(value: unknown, fallback: Record<string, string | null>): Record<string, string | null> {
  if (!isRecord(value)) return { ...fallback };
  const out: Record<string, string | null> = { ...fallback };
  for (const [key, raw] of Object.entries(value)) {
    if (raw === null) out[key] = null;
    else if (typeof raw === 'string' && raw.trim()) out[key] = raw.trim();
  }
  return out;
}

function asVersions(value: unknown, fallback: Record<string, string>): Record<string, string> {
  if (!isRecord(value)) return { ...fallback };
  const out: Record<string, string> = { ...fallback };
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === 'string' && raw.trim()) out[key] = raw.trim();
    else if (typeof raw === 'number' && Number.isFinite(raw)) out[key] = String(raw);
  }
  return out;
}

/** Normalizza la risposta del sito: ogni campo assente o non valido prende il default. */
export function normalizeAppConfig(raw: unknown): AppConfig {
  const d = cloneDefaults();
  if (!isRecord(raw)) return d;
  return {
    iapEnabled: asBool(raw.iapEnabled, d.iapEnabled),
    iapProductIds: asProductIds(raw.iapProductIds, d.iapProductIds),
    allowExpoGoReturn: asBool(raw.allowExpoGoReturn, d.allowExpoGoReturn),
    appBrowserMode: asBrowserMode(raw.appBrowserMode, d.appBrowserMode),
    travelerFastTrack: asBool(raw.travelerFastTrack, d.travelerFastTrack),
    kolbedFreeDailySwipes: asNonNegativeInt(raw.kolbedFreeDailySwipes, d.kolbedFreeDailySwipes),
    legalVersions: asVersions(raw.legalVersions, d.legalVersions),
  };
}

function notify(config: AppConfig): void {
  listeners.forEach((listener) => {
    try {
      listener(config);
    } catch {
      // un listener rotto non deve bloccare gli altri
    }
  });
}

/** Valore disponibile subito (cache, anche scaduta), altrimenti i default. Non fa richieste. */
export function getCachedAppConfig(): AppConfig {
  return cache ? cache.value : cloneDefaults();
}

/** true se l'ultimo valore viene davvero dal sito (non dai default). */
export function hasServerAppConfig(): boolean {
  return cache !== null;
}

/**
 * Configurazione corrente: dalla cache se ha meno di 60 s, altrimenti da GET /api/app-config.
 * Non lancia mai: in caso di errore restituisce l'ultimo valore valido o i default.
 */
export async function getAppConfig(opts: { force?: boolean } = {}): Promise<AppConfig> {
  const now = Date.now();
  if (!opts.force && cache && now - cache.fetchedAt < CACHE_TTL_MS) return cache.value;
  if (!opts.force && now - lastErrorAt < ERROR_BACKOFF_MS) return getCachedAppConfig();
  if (inFlight) return inFlight;

  const request = (async (): Promise<AppConfig> => {
    try {
      const raw = await apiGet<unknown>('/api/app-config', undefined, {
        auth: false,
        timeoutMs: REQUEST_TIMEOUT_MS,
      });
      if (!isRecord(raw)) throw new Error('app-config: risposta non valida');
      const value = normalizeAppConfig(raw);
      cache = { value, fetchedAt: Date.now() };
      lastErrorAt = 0;
      notify(value);
      return value;
    } catch {
      lastErrorAt = Date.now();
      return getCachedAppConfig();
    } finally {
      inFlight = null;
    }
  })();
  inFlight = request;
  return request;
}

/** Ascolta i nuovi valori arrivati dal sito. Restituisce la funzione per smettere. */
export function subscribeAppConfig(listener: (config: AppConfig) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Svuota la cache (es. dopo il logout o nei test). */
export function clearAppConfigCache(): void {
  cache = null;
  lastErrorAt = 0;
}

export const AppConfigService = {
  get: getAppConfig,
  getCached: getCachedAppConfig,
  hasServerValue: hasServerAppConfig,
  subscribe: subscribeAppConfig,
  normalize: normalizeAppConfig,
  clearCache: clearAppConfigCache,
};

export default AppConfigService;
