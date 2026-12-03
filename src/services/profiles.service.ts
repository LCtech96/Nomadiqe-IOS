/**
 * Profiles Service
 * Profilo dell'utente loggato (via API del sito), profili altrui (colonne pubbliche), follow.
 *
 * In produzione `profiles` NON ha SELECT a livello tabella: le colonne con dati
 * personali (email, telefono, residenza, documenti, Stripe) non sono leggibili
 * da anon/authenticated, quindi un select('*') dal client FALLISCE.
 * - Proprio profilo completo → GET /api/profile/me (getMyProfile)
 * - Modifiche al proprio profilo → POST /api/profile/update (updateOwnProfile / updateMyProfile)
 * - Profili altrui → select(PROFILE_PUBLIC_COLUMNS)
 *
 * Il client non scrive MAI direttamente su `profiles` (migration 198: i campi
 * privilegiati li scrive solo il server; le funzioni admin restano sul pannello del sito).
 */

import { supabase } from './supabase';
import { apiGet, apiPost, isApiError } from './api';
import { containsLink } from '../utils/bio';
import type { UserProfile } from '../types';
import type { UserRole } from '../types/user';

/**
 * Colonne di `profiles` leggibili con la anon key (allineato a lib/profile-columns.ts
 * del sito / migration 174). Usare SEMPRE questo al posto di '*'.
 */
export const PROFILE_PUBLIC_COLUMNS =
  'id, full_name, username, avatar_url, role, bio, onboarding_completed, ' +
  'onboarding_step, points, created_at, updated_at, username_changed_at, ' +
  'total_xp, current_tier, is_legendary_nomad, signup_date, last_activity, ' +
  'ai_actions_count, host_level, creator_level, presentation_video_url, ' +
  'creator_verified_at, creator_verified_by, structure_level, profile_hidden, ' +
  'stripe_onboarding_complete, referral_code, payment_activation_approved, ' +
  'booking_type, profile_gallery_urls, host_payment_model, ' +
  'nomadiqe_commission_percent, kol_bed_beta_unlocked, home_city, ' +
  'nearest_airport_iata, preferred_language, jolly_approval_status, ' +
  'ql_embed_enabled, dashboard_enabled, home_enabled, explore_enabled, ' +
  'link_only_path, payment_plan, payment_subscription_status, ' +
  'payment_subscription_expires_at, invite_cta_enabled, calendar_enabled';

/**
 * Campi accettati da POST /api/profile/update (allow-list di lib/profile-writes.ts del sito).
 * Un campo fuori lista fa rispondere 400 a tutta la richiesta: updateMyProfile li filtra.
 * username_changed_at è ignorato dal server (lo imposta lui al cambio username).
 */
export const PROFILE_API_UPDATABLE_FIELDS = [
  'full_name',
  'username',
  'bio',
  'avatar_url',
  'username_changed_at',
  'presentation_video_url',
  'profile_gallery_urls',
  'booking_type',
  'preferred_language',
  'onboarding_step',
  'phone_number',
  'birth_date',
  'nationality_country_code',
  'residence_address',
  'residence_city',
  'residence_country',
  'cin_url',
  'cir_url',
] as const;

/**
 * Patch del proprio profilo per updateOwnProfile (POST /api/profile/update).
 * role / onboarding_completed / pagamenti / toggle NON sono qui: li scrive solo il server
 * (cambio ruolo: OnboardingService.setRole; fine onboarding: le route di completamento).
 * Regole del server: username 3-30 caratteri [a-z0-9_] (normalizzato), al massimo un
 * cambio ogni 7 giorni (409); birth_date `YYYY-MM-DD`; nationality_country_code 2 lettere.
 */
export interface OwnProfilePatch {
  full_name?: string | null;
  username?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  presentation_video_url?: string | null;
  profile_gallery_urls?: string[] | null;
  booking_type?: 'immediate' | 'request';
  preferred_language?: string | null;
  onboarding_step?: number;
  phone_number?: string | null;
  birth_date?: string | null;
  nationality_country_code?: string | null;
  residence_address?: string | null;
  residence_city?: string | null;
  residence_country?: string | null;
  cin_url?: string | null;
  cir_url?: string | null;
}

/** Ruoli impostabili con POST /api/onboarding/set-role. */
const SET_ROLE_ROLES: NonNullable<UserRole>[] = ['host', 'creator', 'jolly', 'traveler'];

/** Campi tecnici che non si inviano mai (gestiti dal server). */
const SILENTLY_SKIPPED_FIELDS = new Set(['id', 'created_at', 'updated_at']);

/** Errore delle funzioni admin che l'app non esegue più (scritture su `profiles` solo dal server). */
const ADMIN_ONLY_ON_WEB_MESSAGE = "Non disponibile nell'app: usa il pannello admin del sito";

export interface ProfileUpdateResult {
  /** Campi richiesti ma NON salvati (nessuna API del sito li accetta / colonne assenti in produzione) */
  ignoredFields: string[];
}

export class ProfilesService {
  /**
   * Profilo completo dell'utente loggato (anche colonne sensibili) da GET /api/profile/me.
   * - null se il profilo non esiste ancora (404: lo crea /api/onboarding/set-role)
   * - lancia ApiError per errori di rete/server/401 (sessione non valida)
   */
  static async getMyProfile(signal?: AbortSignal): Promise<UserProfile | null> {
    try {
      return await apiGet<UserProfile>('/api/profile/me', undefined, { signal });
    } catch (err) {
      if (isApiError(err) && err.status === 404) return null;
      throw err;
    }
  }

  /**
   * Aggiorna il PROPRIO profilo con POST /api/profile/update e restituisce il profilo salvato
   * (null se il server non lo restituisce). I campi undefined non vengono inviati.
   * Errori: ApiError (400 campo non valido, 409 username occupato / cambiato da meno di 7 giorni,
   * 429 troppe richieste); il codice dell'errore è in `(err.data as any)?.error?.code`.
   */
  static async updateOwnProfile(patch: OwnProfilePatch): Promise<UserProfile | null> {
    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) payload[key] = value;
    }
    if (Object.keys(payload).length === 0) return null;
    const res = await apiPost<{ success?: boolean; profile?: UserProfile | null }>('/api/profile/update', payload);
    return res?.profile ?? null;
  }

  /**
   * Aggiorna il PROPRIO profilo passando dalle API del sito (niente update diretti su `profiles`):
   * 1. `role` → POST /api/onboarding/set-role (solo se diverso dall'attuale; azzera onboarding_completed)
   * 2. campi di PROFILE_API_UPDATABLE_FIELDS → POST /api/profile/update
   *    (per gli host i link in bio vengono messi in approvazione dal server)
   * 3. `onboarding_completed: true` → POST /api/onboarding/complete
   * Gli altri campi non sono salvabili: vengono ignorati e restituiti in `ignoredFields`.
   */
  static async updateMyProfile(updates: Partial<UserProfile>): Promise<ProfileUpdateResult> {
    const { role, onboarding_completed, ...rest } = updates;
    const ignoredFields: string[] = [];
    const apiPayload: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(rest)) {
      if (value === undefined || SILENTLY_SKIPPED_FIELDS.has(key)) continue;
      if ((PROFILE_API_UPDATABLE_FIELDS as readonly string[]).includes(key)) {
        apiPayload[key] = value;
      } else {
        ignoredFields.push(key);
      }
    }

    if (role !== undefined) {
      if (role && SET_ROLE_ROLES.includes(role)) {
        // set-role riapplica i default (onboarding_completed=false, toggle): chiamarlo solo se il ruolo cambia
        const current = await ProfilesService.getMyProfile();
        if (current?.role !== role) {
          await apiPost('/api/onboarding/set-role', { role });
        }
      } else {
        ignoredFields.push('role');
      }
    }

    if (Object.keys(apiPayload).length > 0) {
      await apiPost('/api/profile/update', apiPayload);
    }

    if (onboarding_completed === true) {
      await apiPost('/api/onboarding/complete');
    } else if (onboarding_completed !== undefined) {
      ignoredFields.push('onboarding_completed');
    }

    if (ignoredFields.length > 0) {
      console.warn('[profiles] campi non salvabili dall\'app (nessuna API del sito), ignorati:', ignoredFields.join(', '));
    }
    return { ignoredFields };
  }

  /**
   * @deprecated Il client non crea più righe in `profiles` (insert + select('*') fallisce in produzione).
   * Restituisce il proprio profilo da /api/profile/me, null se non esiste ancora
   * (verrà creato da POST /api/onboarding/set-role durante l'onboarding).
   */
  static async ensureProfile(
    _userId?: string,
    _email?: string,
    _fullName?: string | null,
    _username?: string | null
  ): Promise<UserProfile | null> {
    return ProfilesService.getMyProfile();
  }

  /**
   * Get profiles by IDs (per KOL&BED: host da mostrare a creator approvati)
   */
  static async getProfilesByIds(ids: string[]): Promise<UserProfile[]> {
    if (ids.length === 0) return [];
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_PUBLIC_COLUMNS)
      .in('id', ids)
      .not('profile_hidden', 'is', true)
      .order('full_name', { ascending: true });

    if (error) throw error;
    return (data as unknown as UserProfile[]) || [];
  }

  /**
   * Get profiles by roles (for KOL&BED: host sees creator+jolly, creator sees host+jolly, jolly sees host+creator)
   */
  static async getProfilesByRoles(roles: UserRole[]): Promise<UserProfile[]> {
    const valid = roles.filter((r): r is NonNullable<UserRole> => r != null);
    if (valid.length === 0) {
      return [];
    }
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_PUBLIC_COLUMNS)
      .in('role', valid)
      .not('profile_hidden', 'is', true)
      .order('full_name', { ascending: true });

    if (error) throw error;
    return (data as unknown as UserProfile[]) || [];
  }

  /**
   * Host che hanno aderito a KOL&BED: host_kol_bed_preferences con kolbed_tier valorizzato
   * (stesso filtro del deck "Host" del sito per i creator; tabella leggibile dal client).
   * Lancia in caso di errore: il chiamante decide (KOL&BED → nessun host mostrato).
   */
  static async getKolbedOptedInHostIds(): Promise<string[]> {
    const { data, error } = await supabase
      .from('host_kol_bed_preferences')
      .select('host_id')
      .not('kolbed_tier', 'is', null);
    if (error) throw error;
    const ids = ((data || []) as { host_id: string | null }[])
      .map((r) => r.host_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    return [...new Set(ids)];
  }

  /**
   * Get creator niches by user IDs (for KOL&BED card chips)
   * In produzione creator_niches non è leggibile dal client (nessun grant): fail-soft → {}.
   */
  static async getCreatorNichesByUserIds(userIds: string[]): Promise<Record<string, string[]>> {
    if (userIds.length === 0) return {};
    const { data, error } = await supabase
      .from('creator_niches')
      .select('user_id, niche')
      .in('user_id', userIds);
    if (error) {
      console.warn('[profiles] creator_niches non leggibile:', error.message);
      return {};
    }
    const map: Record<string, string[]> = {};
    for (const row of (data || []) as { user_id: string; niche: string }[]) {
      if (!map[row.user_id]) map[row.user_id] = [];
      map[row.user_id].push(row.niche);
    }
    return map;
  }

  /**
   * Segui un utente: POST /api/follow (in produzione `follows` non ha policy INSERT per il client).
   * followerId è ignorato dal server (usa l'utente del Bearer): resta per compatibilità.
   */
  static async follow(followerId: string, followingId: string): Promise<void> {
    if (followerId === followingId) return;
    await apiPost('/api/follow', { action: 'follow', followingId });
  }

  /**
   * Smetti di seguire: POST /api/follow (nessuna policy DELETE per il client in produzione)
   */
  static async unfollow(_followerId: string, followingId: string): Promise<void> {
    await apiPost('/api/follow', { action: 'unfollow', followingId });
  }

  /**
   * Verifica se currentUser segue targetUser
   */
  static async isFollowing(currentUserId: string, targetUserId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('follows')
      .select('id')
      .eq('follower_id', currentUserId)
      .eq('following_id', targetUserId)
      .maybeSingle();
    if (error) throw error;
    return !!data;
  }

  /**
   * Lista ID seguiti da userId (per badge o conteggi)
   */
  static async getFollowingIds(userId: string): Promise<string[]> {
    const { data, error } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', userId);
    if (error) throw error;
    return (data || []).map((r) => r.following_id);
  }

  /**
   * Lista ID follower di userId
   */
  static async getFollowerIds(userId: string): Promise<string[]> {
    const { data, error } = await supabase
      .from('follows')
      .select('follower_id')
      .eq('following_id', userId);
    if (error) throw error;
    return (data || []).map((r) => r.follower_id);
  }

  /**
   * Restituisce gli id profilo per le email date (es. admin).
   * In produzione la colonna email NON è leggibile dal client: la query fallisce e si
   * restituisce [] (le notifiche agli admin le generano le API del sito, es. /api/profile/update).
   */
  static async getProfileIdsByEmails(emails: string[]): Promise<string[]> {
    if (emails.length === 0) return [];
    const { data, error } = await supabase
      .from('profiles')
      .select('id')
      .in('email', emails.map((e) => e.toLowerCase().trim()));
    if (error) {
      console.warn('[profiles] ricerca per email non consentita dal client:', error.message);
      return [];
    }
    return (data || []).map((r) => r.id);
  }

  /**
   * Profili con bio non approvata per link (bio_links_approved = false, bio presente). Filtro link in app con containsLink.
   * @deprecated Non funziona in produzione (colonna bio_links_approved assente; approvazioni in bio_link_approvals lato sito).
   */
  static async getProfilesPendingBioLinkApproval(): Promise<UserProfile[]> {
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_PUBLIC_COLUMNS)
      .eq('bio_links_approved', false)
      .not('bio', 'is', null);

    if (error) throw error;
    const list = (data || []) as unknown as UserProfile[];
    return list.filter((p) => containsLink(p.bio));
  }

  /**
   * Approva i link nella bio di un profilo (admin)
   * @deprecated Il client non scrive più su `profiles` (migration 198): le approvazioni dei link
   * in bio si gestiscono dal pannello admin del sito (bio_link_approvals). Lancia sempre.
   */
  static async approveBioLinks(_profileId: string): Promise<void> {
    throw new Error(ADMIN_ONLY_ON_WEB_MESSAGE);
  }

  /**
   * Invio richiesta creator: categoria, preferenze strutture, link social + completa onboarding.
   * Passa da updateMyProfile: in produzione esiste solo onboarding_completed (→ /api/onboarding/complete);
   * creator_category / creator_structure_preferences / social_links / creator_status non esistono
   * e vengono ignorati (vedi ProfileUpdateResult.ignoredFields). Restituisce il profilo aggiornato.
   */
  static async submitCreatorApplication(
    _userId: string,
    data: {
      creator_category: 'micro_influencer' | 'influencer' | 'ugc_creator';
      creator_structure_preferences: string[];
      social_links: Record<string, string | null>;
    }
  ): Promise<UserProfile> {
    await ProfilesService.updateMyProfile({
      creator_category: data.creator_category,
      creator_structure_preferences: data.creator_structure_preferences,
      social_links: data.social_links,
      creator_status: 'pending',
      onboarding_completed: true,
    });
    const updated = await ProfilesService.getMyProfile();
    if (!updated) throw new Error('Profilo non trovato');
    return updated;
  }

  /**
   * Lista profili creator con richiesta (per admin): tutti quelli con role=creator e con dati creator compilati.
   * @deprecated Non funziona in produzione (creator_category assente, select('*') negato): usare il pannello admin del sito.
   */
  static async getCreatorApplicationsForAdmin(): Promise<UserProfile[]> {
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_PUBLIC_COLUMNS)
      .eq('role', 'creator')
      .not('creator_category', 'is', null)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data || []) as unknown as UserProfile[];
  }

  /**
   * Admin: approva o rifiuta un creator e imposta le opportunità (tipi strutture che potrà vedere in KOL&BED).
   * @deprecated Il client non scrive più su `profiles` (migration 198; colonne
   * creator_status/admin_approved_opportunities assenti in produzione): usare il pannello admin
   * del sito. Lancia sempre.
   */
  static async setCreatorApproval(
    _profileId: string,
    _status: 'approved' | 'rejected',
    _admin_approved_opportunities: string[] = []
  ): Promise<void> {
    throw new Error(ADMIN_ONLY_ON_WEB_MESSAGE);
  }
}
