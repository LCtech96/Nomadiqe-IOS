/**
 * User Types - Nomadiqe
 * Allineati alla tabella `profiles` di PRODUZIONE (stesso progetto Supabase del sito).
 *
 * - Il proprio profilo completo (anche colonne sensibili come email/telefono)
 *   arriva da GET /api/profile/me (vedi ProfilesService.getMyProfile).
 * - I profili altrui si leggono dal client solo con le colonne pubbliche
 *   (PROFILE_PUBLIC_COLUMNS in services/profiles.service.ts): niente email/PII.
 * - I campi marcati "legacy app" NON esistono in produzione: restano opzionali
 *   solo per non rompere le schermate che li leggono (valgono sempre undefined).
 */

/** Ruoli reali dell'enum Postgres `user_role` (allineato a lib/permissions.ts del sito). */
export type UserRole = 'traveler' | 'host' | 'creator' | 'jolly' | 'manager' | 'cleaner' | null;

/** Elenco dei ruoli validi (null escluso). */
export const USER_ROLES: NonNullable<UserRole>[] = ['traveler', 'host', 'creator', 'jolly', 'manager', 'cleaner'];

/** Normalizza il ruolo letto dal DB (null se assente o sconosciuto). */
export function normalizeUserRole(role?: string | null): UserRole {
  if (!role) return null;
  const r = String(role).trim().toLowerCase() as NonNullable<UserRole>;
  return USER_ROLES.includes(r) ? r : null;
}

/** Stato approvazione admin del jolly (migration 150). */
export type JollyApprovalStatus = 'pending' | 'approved' | 'rejected' | null;

export interface UserProfile {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  bio: string | null;
  role: UserRole;

  // Onboarding
  onboarding_completed: boolean;
  onboarding_step?: number | string | null;
  preferred_language?: string | null;

  // Punti / livelli
  points: number;
  total_xp?: number | null;
  current_tier?: string | null;
  is_legendary_nomad?: boolean | null;
  host_level?: number | string | null;
  creator_level?: number | string | null;
  structure_level?: number | string | null;
  ai_actions_count?: number | null;

  // Approvazioni admin per ruolo
  /** Creator approvato dall'admin (abilita il FAB "+" e le offerte) */
  creator_verified_at?: string | null;
  creator_verified_by?: string | null;
  jolly_approval_status?: JollyApprovalStatus | string | null;
  /** Host sbloccato dall'admin (pagamenti/attivazione) */
  payment_activation_approved?: boolean | null;
  kol_bed_beta_unlocked?: boolean | null;

  // Toggle admin per-utente (migration 153-166): null/assente = comportamento storico
  home_enabled?: boolean | null;
  dashboard_enabled?: boolean | null;
  explore_enabled?: boolean | null;
  ql_embed_enabled?: boolean | null;
  calendar_enabled?: boolean | null;
  invite_cta_enabled?: boolean | null;

  /**
   * Traveler registrato da un link condiviso (migration 159): può vedere SOLO
   * questa pagina del sito (path interno, es. "/services/abc"). null = utente normale.
   */
  link_only_path?: string | null;

  // Profilo pubblico
  profile_hidden?: boolean | null;
  presentation_video_url?: string | null;
  profile_gallery_urls?: string[] | null;
  username_changed_at?: string | null;
  home_city?: string | null;
  nearest_airport_iata?: string | null;
  referral_code?: string | null;

  // Host / pagamenti
  booking_type?: string | null;
  host_payment_model?: string | null;
  stripe_onboarding_complete?: boolean | null;
  nomadiqe_commission_percent?: number | null;
  payment_plan?: string | null;
  payment_subscription_status?: string | null;
  payment_subscription_expires_at?: string | null;

  // Timestamps
  created_at: string;
  updated_at: string;
  signup_date?: string | null;
  last_activity?: string | null;

  // Colonne sensibili: presenti SOLO nel proprio profilo (GET /api/profile/me)
  email?: string | null;
  phone_number?: string | null;
  birth_date?: string | null;
  nationality_country_code?: string | null;
  residence_address?: string | null;
  residence_city?: string | null;
  residence_country?: string | null;

  // ── Legacy app: colonne NON presenti in produzione (sempre undefined) ──
  bio_links_approved?: boolean | null;
  /** cleaner | property_manager | assistenza | autista | fornitore | restaurant | excursions | boat_excursions | home_products */
  jolly_subcategory?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  followers_count?: number;
  following_count?: number;
  creator_category?: 'micro_influencer' | 'influencer' | 'ugc_creator' | null;
  creator_structure_preferences?: string[] | null;
  social_links?: Record<string, string | null> | null;
  creator_status?: 'pending' | 'approved' | 'rejected' | null;
  admin_approved_opportunities?: string[] | null;
  /** ISO date for age (KOL&BED card) */
  date_of_birth?: string | null;
  /** Languages spoken (locale codes); first = mother tongue (KOL&BED) */
  content_language?: string[] | null;
  /** Creator cover/gallery images (first = cover). Fallback: [avatar_url] */
  profile_cover_images?: string[] | null;
  /** Tier dell'host per il matching creator: basic | medium | luxury */
  host_tier?: 'basic' | 'medium' | 'luxury' | null;
  /** L'host accetta collaborazioni a pagamento (cross-tier con compensazione) */
  accepts_paid_collaborations?: boolean | null;
  is_verified?: boolean;
  is_active?: boolean;
  last_seen_at?: string | null;
}

/** true se onboarding_completed è vero (tollera anche la stringa "true"). */
export function isOnboardingCompleted(profile?: { onboarding_completed?: boolean | null } | null): boolean {
  const v = profile?.onboarding_completed as unknown;
  return v === true || String(v).toLowerCase() === 'true';
}

export interface SocialAccount {
  id: string;
  user_id: string;
  platform: 'instagram' | 'tiktok' | 'youtube' | 'twitter' | 'facebook';
  username: string;
  follower_count: number | null;
  is_verified: boolean;
  profile_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreatorNiche {
  id: string;
  user_id: string;
  niche: string;
  created_at: string;
}

export interface CreatorProfile extends UserProfile {
  role: 'creator';
  social_accounts: SocialAccount[];
  niches: CreatorNiche[];
  average_engagement_rate: number | null;
  content_language: string[];
  /** Niches for display (e.g. from creator_niches table or denormalized) */
  niches_display?: string[];
}

export interface HostProfile extends UserProfile {
  role: 'host';
  properties_count: number;
  average_rating: number | null;
  total_reviews: number;
}

export interface JollyProfile extends UserProfile {
  role: 'jolly';
  services_count: number;
  service_categories: string[];
}
