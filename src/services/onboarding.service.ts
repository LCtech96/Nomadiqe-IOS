/**
 * Onboarding Service - chiamate alle API del sito usate dall'onboarding dell'app
 * (stesso backend del sito, Bearer Supabase: vedi services/api.ts).
 *
 * Il client NON scrive più direttamente su `profiles`, `properties` o `property_media`
 * (in produzione role/onboarding_completed li imposta solo il server e property_media non esiste):
 * - ruolo                → POST /api/onboarding/set-role (crea il profilo se manca)
 * - lingua preferita     → POST /api/onboarding/set-preferred-language
 * - nome/username/bio    → POST /api/profile/update
 * - fine onboarding      → POST /api/onboarding/complete (traveler: /complete-traveler-profile)
 * - onboarding creator   → POST /api/onboarding/creator/state + PUT /api/social-accounts
 * - foto                 → POST /api/upload/cloudinary
 * - struttura host       → POST /api/properties/create (solo ruolo host, prima di /complete)
 */

import { apiFetch, apiGet, apiPost } from './api';

/** Ruoli che l'utente può scegliere nell'onboarding (validRoles di /api/onboarding/set-role). */
export type OnboardingRole = 'traveler' | 'host' | 'creator' | 'jolly';
export const ONBOARDING_ROLES: OnboardingRole[] = ['traveler', 'host', 'creator', 'jolly'];

export function isOnboardingRole(role: unknown): role is OnboardingRole {
  return typeof role === 'string' && (ONBOARDING_ROLES as string[]).includes(role);
}

/** Lingue accettate da /api/onboarding/set-preferred-language (isSupportedLocale del sito). */
export const SITE_LOCALES = ['it', 'en', 'ru', 'fr', 'de'] as const;
export type SiteLocale = (typeof SITE_LOCALES)[number];

/** Cartelle Cloudinary usate dal sito (lib/upload: nomadiqe/<cartella>/<userId>). */
export const UPLOAD_FOLDERS = {
  avatars: 'nomadiqe/avatars',
  properties: 'nomadiqe/properties',
} as const;

/** Campi profilo accettati da POST /api/profile/update. */
export interface ProfileFieldsUpdate {
  full_name?: string | null;
  username?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
}

/** Body di POST /api/onboarding/creator/state (campi accettati dal server, il resto viene scartato). */
export interface CreatorStateUpdate {
  profile?: {
    full_name?: string | null;
    username?: string;
    bio?: string | null;
    avatar_url?: string;
    home_city?: string | null;
  };
  onboarding?: {
    /** base | medio | lusso */
    kol_bed_level?: 'base' | 'medio' | 'lusso';
    /** basic | medium | luxury */
    preferred_structure_levels?: string[];
    portfolio_urls?: string[];
    final_terms_accepted?: true;
    sponsor_content_consent?: boolean;
    /** Lingue parlate: codici ISO 639-1, la prima è la madrelingua (max 8) */
    content_languages?: string[];
  };
  /** true → il server imposta onboarding_completed = true */
  completeOnboarding?: boolean;
}

export interface SocialAccountInput {
  platform: string;
  /** username o URL del profilo (il server normalizza l'URL) */
  username: string;
  /** Numero di follower dichiarato dal creator (intero ≥ 0); assente → il server conserva il valore salvato */
  follower_count?: number;
}

/** Payload di POST /api/properties/create (obbligatori: name, property_type, address, city, country, price_per_night, max_guests). */
export interface CreatePropertyPayload {
  name: string;
  title?: string;
  description?: string;
  /** Valore enum del DB (apartment|house|b&b|hotel|villa|other) oppure tipo esteso: il server salva "other" e lo annota nella descrizione */
  property_type: string;
  address: string;
  city: string;
  country: string;
  latitude?: number | null;
  longitude?: number | null;
  price_per_night: number;
  max_guests: number;
  bedrooms?: number | null;
  bathrooms?: number | null;
  amenities?: string[];
  /** URL Cloudinary; con foto il server imposta media_approval_status = 'pending' (moderazione admin) */
  images?: string[];
  booking_type?: 'request' | 'immediate';
}

/** Riga `properties` restituita da /api/properties/create (colonne di produzione). */
export interface CreatedProperty {
  id: string;
  name?: string | null;
  title?: string | null;
  owner_id?: string;
  images?: string[] | null;
  price_per_night?: number | null;
  media_approval_status?: string | null;
  [key: string]: unknown;
}

function guessImageMime(uri: string, mimeType?: string | null): { ext: string; mime: string } {
  if (mimeType && /^image\/[a-z0-9.+-]+$/i.test(mimeType)) {
    const sub = mimeType.split('/')[1].toLowerCase();
    return { ext: sub === 'jpeg' ? 'jpg' : sub.replace(/[^a-z0-9]/g, '') || 'jpg', mime: mimeType };
  }
  const rawExt = (uri.split('?')[0].split('.').pop() || '').toLowerCase();
  const ext = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : 'jpg';
  const mime =
    ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'heic' ? 'image/heic' : 'image/jpeg';
  return { ext, mime };
}

export class OnboardingService {
  /**
   * Imposta il ruolo (crea il profilo se non esiste). Il server riporta onboarding_completed=false
   * e applica i toggle di default del ruolo. host/creator/jolly richiedono la waitlist approvata
   * per quel ruolo: altrimenti 403 con messaggio da mostrare all'utente (ApiError.message).
   */
  static async setRole(role: OnboardingRole): Promise<void> {
    await apiPost('/api/onboarding/set-role', { role });
  }

  /**
   * Salva la lingua preferita (best-effort: lingua non supportata dal sito, migration mancante
   * o errore di rete → false, l'onboarding prosegue comunque).
   */
  static async setPreferredLanguage(locale: string | null | undefined): Promise<boolean> {
    const normalized = String(locale ?? '').trim().toLowerCase();
    if (!(SITE_LOCALES as readonly string[]).includes(normalized)) return false;
    try {
      await apiPost('/api/onboarding/set-preferred-language', { locale: normalized });
      return true;
    } catch (err) {
      console.warn('[onboarding] lingua preferita non salvata:', (err as Error)?.message);
      return false;
    }
  }

  /** Nome, username, bio, avatar (POST /api/profile/update; per gli host i link in bio vanno in approvazione). */
  static async updateProfileFields(fields: ProfileFieldsUpdate): Promise<void> {
    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) payload[key] = value;
    }
    if (Object.keys(payload).length === 0) return;
    await apiPost('/api/profile/update', payload);
  }

  /** onboarding_completed = true (lo scrive il server). */
  static async completeOnboarding(): Promise<void> {
    await apiPost('/api/onboarding/complete');
  }

  /** Traveler: salva nome (obbligatorio) e avatar e completa l'onboarding in un'unica chiamata. */
  static async completeTravelerProfile(data: { full_name: string; avatar_url?: string | null }): Promise<void> {
    await apiPost('/api/onboarding/complete-traveler-profile', {
      full_name: data.full_name,
      ...(data.avatar_url !== undefined ? { avatar_url: data.avatar_url } : {}),
    });
  }

  /** Stato salvato dell'onboarding creator (profilo, creator_onboarding, social, video Instagram). */
  static async getCreatorState<T = Record<string, unknown>>(): Promise<T> {
    return apiGet<T>('/api/onboarding/creator/state');
  }

  /** Salva i passi dell'onboarding creator (profilo + creator_onboarding; completeOnboarding chiude l'onboarding). */
  static async saveCreatorState(body: CreatorStateUpdate): Promise<void> {
    await apiPost('/api/onboarding/creator/state', body);
  }

  /**
   * Sostituisce tutti gli account social dell'utente (PUT /api/social-accounts, come l'onboarding
   * creator del sito). follower_count (intero ≥ 0) viene inviato se presente; senza, il server
   * conserva il valore salvato.
   */
  static async replaceSocialAccounts(accounts: SocialAccountInput[]): Promise<void> {
    await apiFetch('/api/social-accounts', {
      method: 'PUT',
      body: {
        accounts: accounts
          .map((a) => ({
            platform: a.platform.trim(),
            username: a.username.trim(),
            ...(Number.isSafeInteger(a.follower_count) && (a.follower_count as number) >= 0
              ? { follower_count: a.follower_count }
              : {}),
          }))
          .filter((a) => a.platform && a.username),
      },
    });
  }

  /**
   * Carica un'immagine locale (URI di expo-image-picker) su Cloudinary tramite il sito.
   * Restituisce l'URL pubblico (secure_url).
   */
  static async uploadImage(
    uri: string,
    folder: string,
    file?: { mimeType?: string | null; fileName?: string | null }
  ): Promise<string> {
    const { ext, mime } = guessImageMime(uri, file?.mimeType);
    const name = file?.fileName && /\.[a-z0-9]{2,5}$/i.test(file.fileName) ? file.fileName : `image.${ext}`;
    const form = new FormData();
    // React Native: file come { uri, name, type }
    form.append('file', { uri, name, type: mime });
    form.append('folder', folder);
    const { url } = await apiPost<{ url?: string }>('/api/upload/cloudinary', form, { timeoutMs: 120000 });
    if (!url) throw new Error('Upload immagine non riuscito');
    return url;
  }

  /**
   * Coordinate di un indirizzo (GET /api/geocode/autocomplete, Nominatim lato sito).
   * Best-effort: null se non trovato o in errore (la struttura si crea comunque, senza pin).
   */
  static async geocode(query: string): Promise<{ latitude: number; longitude: number } | null> {
    const q = query.trim();
    if (q.length < 2) return null;
    try {
      const res = await apiGet<{ suggestions?: { lat?: string; lon?: string }[] }>(
        '/api/geocode/autocomplete',
        { q },
        { auth: false, timeoutMs: 15000 }
      );
      const first = res?.suggestions?.[0];
      const latitude = first?.lat != null ? parseFloat(first.lat) : NaN;
      const longitude = first?.lon != null ? parseFloat(first.lon) : NaN;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
      return { latitude, longitude };
    } catch (err) {
      console.warn('[onboarding] geocoding non riuscito:', (err as Error)?.message);
      return null;
    }
  }

  /**
   * Crea la struttura dell'host (POST /api/properties/create). Il server imposta owner_id,
   * title, media_approval_status e consente la chiamata solo al ruolo host: va fatta PRIMA di
   * /api/onboarding/complete (dopo, per gli host serve il toggle admin dashboard_enabled).
   */
  static async createProperty(payload: CreatePropertyPayload): Promise<CreatedProperty> {
    const res = await apiPost<{ data?: CreatedProperty }>('/api/properties/create', payload, { timeoutMs: 60000 });
    if (!res?.data?.id) throw new Error('Creazione struttura non riuscita');
    return res.data;
  }
}

export default OnboardingService;
