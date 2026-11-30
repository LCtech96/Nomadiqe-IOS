/**
 * Authentication Service
 * Handles all auth operations with Supabase
 */

import { createClient, isAuthWeakPasswordError, type SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { apiGet, apiPost, isApiError } from './api';
import { ProfilesService, type ProfileUpdateResult } from './profiles.service';
import { config } from '../constants/config';
import type { UserProfile } from '../types';

export interface SignInData {
  email: string;
  password: string;
}

// ---------------------------------------------------------------------------
// Registrazione (come il sito): waitlist → approvazione → link email → password sul sito.
// Niente supabase.auth.signUp né OAuth con redirect nell'app: Supabase Auth v2.198
// cancella la password se un account non confermato viene confermato con magic
// link/OTP, e un redirect con token nell'URL permetterebbe il login CSRF.
// ---------------------------------------------------------------------------

/** Ruoli richiedibili nella waitlist (app/api/waitlist/submit: validRoles). */
export const WAITLIST_ROLES = ['traveler', 'host', 'creator', 'jolly'] as const;
export type WaitlistRole = (typeof WAITLIST_ROLES)[number];

/**
 * Ruoli "fast-track": la richiesta nasce già approvata, quindi dopo l'invio si
 * registra subito l'account (come app/page.tsx → /auth/signup sul sito).
 */
export const FAST_TRACK_WAITLIST_ROLES: readonly WaitlistRole[] = ['creator', 'jolly', 'host'];

export function isWaitlistRole(value: unknown): value is WaitlistRole {
  return typeof value === 'string' && (WAITLIST_ROLES as readonly string[]).includes(value);
}

/** GET /api/waitlist/check */
export interface WaitlistCheckResult {
  /** Richiesta waitlist approvata */
  approved: boolean;
  /** Esiste già un account (riga profiles) con questa email */
  hasProfile: boolean;
}

/** GET /api/waitlist/role: status null = nessuna richiesta per questa email */
export interface WaitlistStatusResult {
  role: string | null;
  /** 'pending' | 'approved' | 'standby' | null */
  status: string | null;
}

export interface WaitlistSubmitData {
  email: string;
  phoneNumber: string;
  role: WaitlistRole;
  /** Codice invito (host/creator referral), facoltativo */
  referralCode?: string;
  /** Lingua dell'app: il sito salva preferred_language (it/en/ru/fr/de) */
  locale?: string;
}

export interface WaitlistSubmitResult {
  /** true se per questa email esisteva già una richiesta (non viene sovrascritta) */
  duplicate: boolean;
}

/** Esito di POST /api/auth/register-approved */
export type RegisterApprovedResult =
  /** Account creato: email con il link per creare la password inviata */
  | { status: 'email_sent' }
  /** Account già esistente (409): `resent` = link per creare la password rinviato */
  | { status: 'already_registered'; resent: boolean }
  /** Account creato ma email non partita (502): `resent` = secondo tentativo riuscito */
  | { status: 'created_email_failed'; resent: boolean }
  /** Email non (più) approvata nella waitlist (403) */
  | { status: 'not_approved' };

// ---------------------------------------------------------------------------
// Errori dei flussi di registrazione / recupero password
// ---------------------------------------------------------------------------

export type AuthFlowErrorCode =
  | 'network'
  | 'account_not_found'
  | 'rate_limit'
  | 'invalid_code'
  | 'weak_password'
  | 'same_password'
  | 'unknown';

/** Errore con un codice stabile, così le schermate mostrano messaggi tradotti. */
export class AuthFlowError extends Error {
  readonly code: AuthFlowErrorCode;

  constructor(code: AuthFlowErrorCode, message?: string) {
    super(message || code);
    this.name = 'AuthFlowError';
    this.code = code;
  }
}

export function isAuthFlowError(err: unknown): err is AuthFlowError {
  return err instanceof AuthFlowError || (!!err && typeof err === 'object' && (err as { name?: string }).name === 'AuthFlowError');
}

type AuthErrorLike = { code?: unknown; status?: unknown; message?: unknown; name?: unknown } | null | undefined;

function errorInfo(err: unknown) {
  const e = err as AuthErrorLike;
  return {
    code: typeof e?.code === 'string' ? e.code : '',
    status: typeof e?.status === 'number' ? e.status : 0,
    message: typeof e?.message === 'string' ? e.message : '',
    name: typeof e?.name === 'string' ? e.name : '',
  };
}

function isNetworkError(err: unknown): boolean {
  const { name, message } = errorInfo(err);
  if (isApiError(err)) return err.status === 0;
  return name === 'AuthRetryableFetchError' || /network request failed|failed to fetch/i.test(message);
}

function isRateLimitError(err: unknown): boolean {
  const { code, status, message } = errorInfo(err);
  return (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    status === 429 ||
    /rate limit|security purposes/i.test(message)
  );
}

/** Lingue delle email del sito (lib/i18n): le altre vengono ignorate lato server. */
const WEBSITE_EMAIL_LOCALES = ['it', 'en', 'ru', 'fr', 'de'];

function websiteLocale(locale?: string | null): string | undefined {
  const l = (locale ?? '').trim().toLowerCase().slice(0, 2);
  return WEBSITE_EMAIL_LOCALES.includes(l) ? l : undefined;
}

/** Formato del codice OTP inviato da Supabase: 6 cifre di default (il progetto può configurarne fino a 10). */
const OTP_CODE_REGEX = /^\d{6,10}$/;

/**
 * Sessione di recupero password: il codice OTP viene verificato su un client
 * Supabase ISOLATO (sessione solo in memoria, nessun refresh automatico).
 * Così la sessione dell'app non cambia finché la nuova password non è salvata:
 * altrimenti onAuthStateChange farebbe uscire subito dalle schermate di Auth
 * (RootNavigator) prima di poter scegliere la password. Se updateUser fallisce
 * (es. password debole) si può riprovare senza un nuovo codice.
 */
export class PasswordResetSession {
  private client: SupabaseClient | null;
  readonly email: string;

  private constructor(email: string, client: SupabaseClient) {
    this.email = email;
    this.client = client;
  }

  /** supabase.auth.verifyOtp({ email, token, type: 'email' }) come /auth/reset-password-verify del sito */
  static async verify(email: string, code: string): Promise<PasswordResetSession> {
    const normalizedEmail = AuthService.normalizeEmail(email);
    const token = code.replace(/\s+/g, '');
    if (!OTP_CODE_REGEX.test(token)) throw new AuthFlowError('invalid_code');

    const client = createClient(config.supabase.url, config.supabase.anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'nomadiqe-password-reset',
      },
    });

    const { data, error } = await client.auth.verifyOtp({ email: normalizedEmail, token, type: 'email' });
    if (error) {
      if (isNetworkError(error)) throw new AuthFlowError('network', error.message);
      if (isRateLimitError(error)) throw new AuthFlowError('rate_limit', error.message);
      // otp_expired / "Token has expired or is invalid"
      throw new AuthFlowError('invalid_code', error.message);
    }
    if (!data.session) throw new AuthFlowError('invalid_code');
    return new PasswordResetSession(normalizedEmail, client);
  }

  get isActive(): boolean {
    return this.client !== null;
  }

  /**
   * supabase.auth.updateUser({ password }) e poi accesso nell'app con la stessa
   * sessione (setSession sul client principale). `signedIn: false` se la
   * password è salvata ma l'accesso automatico non è riuscito: l'utente accede a mano.
   */
  async setNewPassword(password: string): Promise<{ signedIn: boolean }> {
    const client = this.client;
    if (!client) throw new AuthFlowError('invalid_code');

    const { error } = await client.auth.updateUser({ password });
    if (error) {
      const { code, message } = errorInfo(error);
      if (isNetworkError(error)) throw new AuthFlowError('network', message);
      if (code === 'same_password' || /different from the old password/i.test(message)) {
        throw new AuthFlowError('same_password', message);
      }
      if (
        isAuthWeakPasswordError(error) ||
        code === 'weak_password' ||
        (/password/i.test(message) && /least|weak|character/i.test(message))
      ) {
        throw new AuthFlowError('weak_password', message);
      }
      if (code === 'session_not_found' || code === 'session_expired' || code === 'bad_jwt') {
        // Sessione del codice scaduta: serve un nuovo codice
        this.client = null;
        throw new AuthFlowError('invalid_code', message);
      }
      throw new AuthFlowError('unknown', message);
    }

    // Password salvata: la sessione passa al client dell'app (AsyncStorage) → onAuthStateChange
    let signedIn = false;
    try {
      const { data } = await client.auth.getSession();
      const session = data.session;
      if (session) {
        const { error: setErr } = await supabase.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        });
        signedIn = !setErr;
      }
    } catch {
      signedIn = false;
    }
    // Niente signOut sul client isolato: revocherebbe la sessione appena passata all'app
    this.client = null;
    return { signedIn };
  }

  /** Abbandona il flusso (es. "Cambia email" o uscita dalla schermata). */
  dispose(): void {
    this.client = null;
  }
}

export class AuthService {
  /** Trim + minuscolo, come lib/email-normalize.ts del sito. */
  static normalizeEmail(email: string): string {
    return String(email ?? '').trim().toLowerCase();
  }

  /**
   * Stato dell'email: GET /api/waitlist/check?email= (route pubblica del sito).
   */
  static async checkWaitlistEmail(email: string): Promise<WaitlistCheckResult> {
    const data = await apiGet<{ approved?: boolean; hasProfile?: boolean }>(
      '/api/waitlist/check',
      { email: AuthService.normalizeEmail(email) },
      { auth: false }
    );
    return { approved: !!data?.approved, hasProfile: !!data?.hasProfile };
  }

  /**
   * Stato della richiesta waitlist: GET /api/waitlist/role?email=.
   * Non lancia mai: in caso di errore restituisce { role: null, status: null }.
   */
  static async getWaitlistStatus(email: string): Promise<WaitlistStatusResult> {
    try {
      const data = await apiGet<{ role?: unknown; status?: unknown }>(
        '/api/waitlist/role',
        { email: AuthService.normalizeEmail(email) },
        { auth: false }
      );
      return {
        role: typeof data?.role === 'string' && data.role.trim() ? data.role.trim().toLowerCase() : null,
        status: typeof data?.status === 'string' && data.status.trim() ? data.status.trim().toLowerCase() : null,
      };
    } catch {
      return { role: null, status: null };
    }
  }

  /**
   * Ruoli selezionabili nella waitlist: role_visibility (lettura pubblica dei ruoli
   * visibili, come la home del sito). Se la lettura fallisce o è vuota: tutti i ruoli.
   */
  static async getWaitlistRoles(): Promise<WaitlistRole[]> {
    try {
      const { data, error } = await supabase
        .from('role_visibility')
        .select('role')
        .eq('is_visible', true)
        .order('display_order', { ascending: true });
      if (error) throw error;
      const roles = (data ?? [])
        .map((r: { role?: unknown }) => (typeof r.role === 'string' ? r.role.trim().toLowerCase() : ''))
        .filter(isWaitlistRole);
      const unique = Array.from(new Set(roles));
      return unique.length > 0 ? unique : [...WAITLIST_ROLES];
    } catch {
      return [...WAITLIST_ROLES];
    }
  }

  /**
   * Richiesta di accesso: POST /api/waitlist/submit { email, phone_number, role, locale?, referral_code? }.
   * Per creator/jolly/host la richiesta nasce già approvata (FAST_TRACK_WAITLIST_ROLES).
   * Lancia ApiError (status 400 con messaggio del sito) se i dati non sono validi.
   */
  static async submitWaitlistRequest(data: WaitlistSubmitData): Promise<WaitlistSubmitResult> {
    const referral = (data.referralCode ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const locale = websiteLocale(data.locale);
    const res = await apiPost<{ success?: boolean; duplicate?: boolean }>(
      '/api/waitlist/submit',
      {
        email: AuthService.normalizeEmail(data.email),
        phone_number: data.phoneNumber.trim(),
        role: data.role,
        ...(locale ? { locale } : {}),
        ...(referral ? { referral_code: referral } : {}),
      },
      { auth: false }
    );
    return { duplicate: !!res?.duplicate };
  }

  /**
   * Email approvata → crea l'account: POST /api/auth/register-approved { email, role? }.
   * Il sito invia un'email con il link /auth/verify-email?ct=... dove l'utente crea
   * la password; poi accede nell'app con email e password. Gestisce come il sito
   * i casi 409 (account già esistente) e 502 (email non partita): rinvia il link.
   */
  static async registerApprovedEmail(email: string, role?: string | null): Promise<RegisterApprovedResult> {
    const normalizedEmail = AuthService.normalizeEmail(email);
    const roleNorm = typeof role === 'string' && role.trim() ? role.trim().toLowerCase() : undefined;
    try {
      await apiPost('/api/auth/register-approved', { email: normalizedEmail, ...(roleNorm ? { role: roleNorm } : {}) }, { auth: false });
      return { status: 'email_sent' };
    } catch (err) {
      if (!isApiError(err)) throw err;
      if (err.status === 403) return { status: 'not_approved' };
      if (err.status === 409) {
        const resent = await AuthService.trySendSignUpEmail(normalizedEmail, roleNorm);
        return { status: 'already_registered', resent };
      }
      const userCreated = !!(err.data && typeof err.data === 'object' && (err.data as { userCreated?: unknown }).userCreated);
      if (err.status === 502 && userCreated) {
        const resent = await AuthService.trySendSignUpEmail(normalizedEmail, roleNorm);
        return { status: 'created_email_failed', resent };
      }
      throw err;
    }
  }

  /**
   * (Re)invia l'email con il link per creare la password sul sito:
   * POST /api/auth/send-verification-email { email, registrationRole?, locale? }.
   * Il link porta a /auth/verify-email?ct=... (nessun magic link Supabase).
   * Fino a 3 tentativi solo per errori di rete/5xx, come app/auth/signup del sito.
   */
  static async sendSignUpEmail(email: string, options: { role?: string | null; locale?: string | null } = {}): Promise<void> {
    const normalizedEmail = AuthService.normalizeEmail(email);
    let role = typeof options.role === 'string' && options.role.trim() ? options.role.trim().toLowerCase() : null;
    if (!role) {
      // Il ruolo della waitlist personalizza l'email (es. versione per gli host)
      role = (await AuthService.getWaitlistStatus(normalizedEmail)).role;
    }
    const locale = websiteLocale(options.locale);
    const body = {
      email: normalizedEmail,
      ...(role ? { registrationRole: role } : {}),
      ...(locale ? { locale } : {}),
    };

    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await apiPost('/api/auth/send-verification-email', body, { auth: false });
        return;
      } catch (err) {
        lastError = err;
        const retryable = isApiError(err) && (err.status === 0 || err.status >= 500);
        if (!retryable || attempt === 3) break;
        await new Promise<void>((resolve) => setTimeout(() => resolve(), attempt * 500));
      }
    }
    throw lastError;
  }

  private static async trySendSignUpEmail(email: string, role?: string | null): Promise<boolean> {
    try {
      await AuthService.sendSignUpEmail(email, { role });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * @deprecated Alias di sendSignUpEmail: non usa più supabase.auth.resend('signup').
   */
  static async resendVerificationEmail(email: string) {
    await AuthService.sendSignUpEmail(email);
  }

  /**
   * Sign in with email and password
   */
  static async signIn(data: SignInData) {
    const { error, data: authData } = await supabase.auth.signInWithPassword({
      email: data.email,
      password: data.password,
    });

    if (error) throw error;
    return authData;
  }

  /**
   * Sign out
   */
  static async signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }

  /**
   * Get current user
   */
  static async getCurrentUser() {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error) throw error;
    return user;
  }

  /**
   * Get current user profile (GET /api/profile/me: select('*') su profiles è negato in produzione)
   */
  static async getCurrentProfile(): Promise<UserProfile | null> {
    return ProfilesService.getMyProfile();
  }

  /**
   * Recupero password, passo 1 (flusso OTP del sito, /auth/reset-password):
   * verifica che l'account esista (GET /api/waitlist/check → hasProfile: l'email
   * non è leggibile con la chiave pubblica) e invia il codice a 6 cifre con
   * supabase.auth.signInWithOtp({ shouldCreateUser: false }).
   * Nessun deep link: l'utente digita il codice nell'app (vedi PasswordResetSession).
   */
  static async sendPasswordResetCode(email: string): Promise<void> {
    const normalizedEmail = AuthService.normalizeEmail(email);

    let accountMissing = false;
    try {
      accountMissing = !(await AuthService.checkWaitlistEmail(normalizedEmail)).hasProfile;
    } catch {
      // Controllo non disponibile: si prova comunque l'invio (shouldCreateUser: false)
    }
    if (accountMissing) throw new AuthFlowError('account_not_found');

    const { error } = await supabase.auth.signInWithOtp({
      email: normalizedEmail,
      options: {
        shouldCreateUser: false,
        // Se l'utente tocca il link invece di digitare il codice, finisce sulla pagina del sito
        emailRedirectTo: `${config.website.baseUrl}/auth/reset-password-verify?email=${encodeURIComponent(normalizedEmail)}`,
      },
    });
    if (error) {
      const { code, message } = errorInfo(error);
      if (isNetworkError(error)) throw new AuthFlowError('network', message);
      if (isRateLimitError(error)) throw new AuthFlowError('rate_limit', message);
      if (code === 'otp_disabled' || code === 'user_not_found' || /signups not allowed/i.test(message)) {
        throw new AuthFlowError('account_not_found', message);
      }
      throw new AuthFlowError('unknown', message);
    }
  }

  /**
   * Recupero password, passo 2: verifica il codice ricevuto via email.
   * Poi `session.setNewPassword(password)` salva la password ed esegue l'accesso.
   */
  static verifyPasswordResetCode(email: string, code: string): Promise<PasswordResetSession> {
    return PasswordResetSession.verify(email, code);
  }

  /**
   * @deprecated Alias di sendPasswordResetCode (il vecchio link nomadiqe://reset-password
   * non era gestito da nessuna schermata).
   */
  static async resetPassword(email: string) {
    await AuthService.sendPasswordResetCode(email);
  }

  /**
   * Update password
   */
  static async updatePassword(newPassword: string) {
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) throw error;
  }

  /**
   * Update profile: aggiorna il PROPRIO profilo tramite le API del sito (vedi
   * ProfilesService.updateMyProfile). `userId` resta per compatibilità: il server
   * aggiorna sempre l'utente del Bearer. Campi non salvabili → result.ignoredFields.
   */
  static async updateProfile(_userId: string, updates: Partial<UserProfile>): Promise<ProfileUpdateResult> {
    return ProfilesService.updateMyProfile(updates);
  }

  /**
   * Upload avatar: carica l'immagine su Cloudinary tramite POST /api/upload/cloudinary
   * (come il sito, cartella nomadiqe/avatars; in produzione non esiste il bucket "avatars"),
   * poi salva avatar_url con POST /api/profile/update.
   * `base64` non serve più (upload multipart dall'URI locale): resta per compatibilità.
   */
  static async uploadAvatar(userId: string, imageUri: string, _base64?: string | null): Promise<string> {
    const rawExt = (imageUri.split('?')[0].split('.').pop() || '').toLowerCase();
    const ext = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : 'jpg';
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'heic' ? 'image/heic' : 'image/jpeg';
    const form = new FormData();
    // React Native: file come { uri, name, type }
    form.append('file', { uri: imageUri, name: `avatar.${ext}`, type: mime });
    form.append('folder', 'nomadiqe/avatars');

    const { url } = await apiPost<{ url?: string }>('/api/upload/cloudinary', form, { timeoutMs: 120000 });
    if (!url) throw new Error('Upload avatar non riuscito');

    await this.updateProfile(userId, { avatar_url: url });
    return url;
  }
}

export default AuthService;
