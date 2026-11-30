/**
 * App Configuration
 * Environment variables and constants
 *
 * Backend: l'app usa lo STESSO backend del sito (progetto Supabase di produzione
 * + API Next.js su www.nomadiqe.com). I valori sotto sono PUBBLICI per natura
 * (URL e chiave publishable, protetta da RLS/grant): se le variabili
 * EXPO_PUBLIC_* non sono impostate si usa la produzione, mai un placeholder.
 * Per puntare a staging/locale: impostare EXPO_PUBLIC_* nel file .env (vedi
 * SETUP_ENV.md e .env.example). Mai mettere qui chiavi segrete (sb_secret_*, service role).
 *
 * Nota: Expo sostituisce process.env.EXPO_PUBLIC_* solo con accesso statico
 * (process.env.EXPO_PUBLIC_NOME), quindi non leggere le variabili in modo dinamico.
 */

/** Valori pubblici di produzione (default quando l'env non li sovrascrive). */
export const PRODUCTION_PUBLIC_CONFIG = {
  supabaseUrl: 'https://umodgqcplvwmhfagihhu.supabase.co',
  supabaseAnonKey: 'sb_publishable_0q5HOrw3IY5tFxulm9n_PA_ZWhflwm1',
  apiBaseUrl: 'https://www.nomadiqe.com',
} as const;

/** Valore env ripulito, oppure il fallback se assente/vuoto. */
function envOr(value: string | undefined, fallback: string): string {
  const v = (value ?? '').trim();
  return v || fallback;
}

/** Toglie gli slash finali (le API si concatenano come `${baseUrl}/api/...`). */
function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

const supabaseUrl = stripTrailingSlash(
  envOr(process.env.EXPO_PUBLIC_SUPABASE_URL, PRODUCTION_PUBLIC_CONFIG.supabaseUrl)
);
const supabaseAnonKey = envOr(
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  PRODUCTION_PUBLIC_CONFIG.supabaseAnonKey
);
const apiBaseUrl = stripTrailingSlash(
  envOr(process.env.EXPO_PUBLIC_API_BASE_URL, PRODUCTION_PUBLIC_CONFIG.apiBaseUrl)
);

export const config = {
  // Supabase
  supabase: {
    url: supabaseUrl,
    anonKey: supabaseAnonKey,
    /** true se l'app punta al progetto Supabase di produzione */
    isProduction: supabaseUrl === PRODUCTION_PUBLIC_CONFIG.supabaseUrl,
  },

  // Sito web (stesso dominio delle API): usato per aprire pagine nel browser (es. link_only_path)
  website: {
    baseUrl: apiBaseUrl,
  },

  // App
  app: {
    name: 'Nomadiqe',
    version: '1.0.0',
    bundleId: 'com.nomadiqe.ios',
    /** Base URL per esportazione calendario iCal (Airbnb/Booking import). Es: https://xxx.supabase.co/functions/v1/ical-export */
    calendarExportBaseUrl: process.env.EXPO_PUBLIC_CALENDAR_EXPORT_BASE_URL || '',
    /** Schema deep link per condivisione struttura. Es: nomadiqe (→ nomadiqe://property/ID) */
    shareScheme: 'nomadiqe',
  },

  // API del sito (Next.js): `${baseUrl}/api/...`, autenticate con Bearer Supabase (vedi services/api.ts)
  api: {
    baseUrl: apiBaseUrl,
    timeout: 30000, // 30 seconds
  },

  // Upload
  upload: {
    maxImageSize: 10 * 1024 * 1024, // 10MB
    maxVideoSize: 100 * 1024 * 1024, // 100MB
    allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
    allowedVideoTypes: ['video/mp4', 'video/quicktime'],
  },

  // Property media (host)
  propertyMedia: {
    maxPhotosPerProperty: 50,
    maxVideosPerMonthPerProperty: 5,
  },

  // Pagination
  pagination: {
    defaultPageSize: 20,
    maxPageSize: 100,
  },

  // Map
  map: {
    defaultRegion: {
      latitude: 41.9028, // Rome
      longitude: 12.4964,
      latitudeDelta: 0.0922,
      longitudeDelta: 0.0421,
    },
  },

  // Social
  social: {
    minUsernameLength: 3,
    maxUsernameLength: 30,
    maxBioLength: 500,
    maxPostLength: 2000,
  },

  // Notifications
  notifications: {
    enabled: true,
  },
} as const;

export default config;
