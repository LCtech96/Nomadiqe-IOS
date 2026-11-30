/**
 * Permessi per ruolo + toggle admin (porting di lib/permissions.ts e
 * lib/post-login-redirect.ts del sito, limitato a ciò che serve all'app).
 *
 * PRINCIPI (come sul sito):
 * - Il ruolo si legge dal profilo DB (GET /api/profile/me), mai da cache locali.
 * - Admin (allowlist email del sito) → accesso sempre consentito.
 * - Toggle admin per-utente (home_enabled, dashboard_enabled, explore_enabled,
 *   ql_embed_enabled, calendar_enabled): campo null/assente → fallback storico.
 * - Il server resta l'unica vera barriera: qui si decide solo cosa mostrare.
 *
 * Mappatura con la navigazione dell'app:
 *   home → HomeTab · explore → ExploreTab · kolBed → KOLBEDTab
 *   createPost → tab "Create" (FAB +) · dashboard → voce Dashboard in Profilo
 *   calendar → calendario host
 */

import type { UserProfile, UserRole } from '../types/user';
import { normalizeUserRole, isOnboardingCompleted } from '../types/user';

/** Admin del sito (allineato a lib/admin.ts → ADMIN_EMAILS). */
const SITE_ADMIN_EMAILS = ['luca@facevoice.ai', 'lucacorrao1996@gmail.com'];

export function isSiteAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return SITE_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export type AppFeature = 'home' | 'explore' | 'dashboard' | 'kolBed' | 'calendar' | 'createPost';

export type FeatureAccess = Record<AppFeature, boolean>;

/** Profilo minimo per le regole (riga di `profiles`). */
export type PermissionProfile = Partial<
  Pick<
    UserProfile,
    | 'role'
    | 'email'
    | 'onboarding_completed'
    | 'payment_activation_approved'
    | 'creator_verified_at'
    | 'jolly_approval_status'
    | 'home_enabled'
    | 'dashboard_enabled'
    | 'explore_enabled'
    | 'ql_embed_enabled'
    | 'calendar_enabled'
    | 'link_only_path'
  >
>;

const ALL_FEATURES: AppFeature[] = ['home', 'explore', 'dashboard', 'kolBed', 'calendar', 'createPost'];

/** Matrice base ruolo → feature (lib/permissions.ts → ROLE_PERMISSIONS). */
const ROLE_PERMISSIONS: Record<NonNullable<UserRole>, FeatureAccess> = {
  traveler: { home: true, explore: true, dashboard: true, kolBed: false, calendar: false, createPost: false },
  host: { home: true, explore: true, dashboard: true, kolBed: true, calendar: true, createPost: true },
  creator: { home: true, explore: true, dashboard: true, kolBed: true, calendar: false, createPost: true },
  manager: { home: true, explore: true, dashboard: true, kolBed: true, calendar: false, createPost: false },
  jolly: { home: true, explore: true, dashboard: true, kolBed: true, calendar: false, createPost: true },
  cleaner: { home: true, explore: true, dashboard: true, kolBed: true, calendar: false, createPost: false },
};

/** Ruolo assente/ignoto (lib/permissions.ts → DEFAULT_PERMISSIONS). */
const DEFAULT_PERMISSIONS: FeatureAccess = {
  home: true,
  explore: true,
  dashboard: true,
  kolBed: true,
  calendar: false,
  createPost: false,
};

/** Toggle booleano: valore presente → quello; null/assente → fallback storico. */
function toggle(value: boolean | null | undefined, legacyFallback: boolean): boolean {
  return typeof value === 'boolean' ? value : legacyFallback;
}

/** Jolly in attesa/rifiutato dall'admin: sul sito è confinato su /profile. */
export function isJollyPendingApproval(profile?: PermissionProfile | null, email?: string | null): boolean {
  if (isSiteAdminEmail(email ?? profile?.email)) return false;
  if (normalizeUserRole(profile?.role) !== 'jolly') return false;
  const approval = String(profile?.jolly_approval_status ?? '').trim().toLowerCase();
  return approval === 'pending' || approval === 'rejected';
}

/** Regole contestuali applicate dopo la matrice (lib/permissions.ts → contextualRule). */
function contextualRule(role: NonNullable<UserRole>, feature: AppFeature, p: PermissionProfile): boolean {
  if (role === 'host') {
    const completed = isOnboardingCompleted(p);
    const paymentApproved = !!p.payment_activation_approved;
    const gated = completed || paymentApproved;
    switch (feature) {
      case 'home':
        if (toggle(p.home_enabled, false)) return true;
        return !gated;
      case 'explore':
        return toggle(p.explore_enabled, false);
      case 'dashboard':
        return !gated || toggle(p.dashboard_enabled, true);
      case 'kolBed':
        return !gated || toggle(p.ql_embed_enabled, !paymentApproved);
      case 'calendar':
        return gated && toggle(p.calendar_enabled, false);
      case 'createPost':
        return gated;
      default:
        return true;
    }
  }

  if (role === 'creator' || role === 'jolly') {
    switch (feature) {
      case 'home':
        return toggle(p.home_enabled, true);
      case 'explore':
        return toggle(p.explore_enabled, true);
      case 'dashboard':
        return toggle(p.dashboard_enabled, true);
      case 'kolBed':
        return toggle(p.ql_embed_enabled, true);
      default:
        break;
    }
  }

  if (role === 'traveler' && feature === 'explore') {
    return toggle(p.explore_enabled, true);
  }

  if (role === 'creator' && feature === 'createPost') {
    return !!p.creator_verified_at;
  }

  return true;
}

/**
 * Check centrale: la feature è visibile per questo profilo?
 * `email` = email della sessione (fallback: profile.email da /api/profile/me).
 */
export function canUserAccess(
  profile: PermissionProfile | null | undefined,
  feature: AppFeature,
  email?: string | null
): boolean {
  if (isSiteAdminEmail(email ?? profile?.email)) return true;
  const role = normalizeUserRole(profile?.role);
  if (!role) return DEFAULT_PERMISSIONS[feature];
  if (!ROLE_PERMISSIONS[role][feature]) return false;
  // Jolly non approvato: solo Profilo (come getJollyApprovalRedirect del sito)
  if (isJollyPendingApproval(profile, email)) return false;
  return contextualRule(role, feature, profile ?? {});
}

/** Tutte le feature in un colpo (usato da AuthContext → permissions). */
export function getFeatureAccess(profile: PermissionProfile | null | undefined, email?: string | null): FeatureAccess {
  const out = {} as FeatureAccess;
  for (const f of ALL_FEATURES) out[f] = canUserAccess(profile, f, email);
  return out;
}

/**
 * Path interno del sito a cui l'utente "solo link" è limitato, o null.
 * Accetta solo path interni ("/...") come sanitizeInternalRedirect del sito.
 */
export function getLinkOnlyPath(profile?: PermissionProfile | null): string | null {
  const raw = profile?.link_only_path;
  if (!raw || typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('://') || value.length > 600) return null;
  return value;
}

/**
 * L'utente deve passare dall'onboarding?
 * - ruolo assente → sì
 * - traveler → no (come il sito: getPostLoginPath porta i traveler su /home;
 *   l'onboarding dell'app non ha lo step traveler)
 * - jolly approvato dall'admin → no anche se onboarding_completed è false
 * - altri ruoli → finché onboarding_completed è false
 */
export function needsOnboarding(profile?: PermissionProfile | null): boolean {
  const role = normalizeUserRole(profile?.role);
  if (!role) return true;
  if (role === 'traveler') return false;
  if (role === 'jolly' && String(profile?.jolly_approval_status ?? '').trim().toLowerCase() === 'approved') {
    return false;
  }
  return !isOnboardingCompleted(profile);
}

/**
 * Tab iniziale dell'app (come getPostLoginPath del sito):
 * jolly → Profilo (vetrina servizi / banner attesa); Home se consentita;
 * altrimenti Profilo (dove il sito reindirizza chi ha i toggle spenti).
 */
export function getInitialMainTab(
  profile: PermissionProfile | null | undefined,
  access: FeatureAccess
): 'HomeTab' | 'ProfileTab' {
  if (normalizeUserRole(profile?.role) === 'jolly') return 'ProfileTab';
  return access.home ? 'HomeTab' : 'ProfileTab';
}
