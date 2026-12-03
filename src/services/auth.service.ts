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
// Registrazione: waitlist → approvazione → codice a 6 cifre via email → password
// creata NELL'APP (nessun passaggio dal sito).
//  - POST /api/auth/register-approved { delivery: 'code' } crea l'account (senza
//    password) e invia il codice; POST /api/auth/signup-code lo reinvia.
//  - Il codice (OTP "recovery" di Supabase, inviato solo alla casella dell'account)
//    si verifica con verifyOtp({ type: 'recovery' }) su un client isolato, poi
//    updateUser({ password }) e accesso (PasswordResetSession in modalità 'signup').
// Niente supabase.auth.signUp né OAuth con redirect nell'app: con signUp chiunque
// potrebbe pre-registrare l'email di un altro con una password propria (per questo
// Supabase Auth v2.198 cancella la password quando un account non confermato viene
// confermato via OTP: qui l'account non ha ancora una password, quindi non si perde
// nulla), e un redirect con token nell'URL permetterebbe il login CSRF.
// Il link /auth/verify-email?ct=... del sito continua a funzionare per chi
// si registra dal sito.
// ---------------------------------------------------------------------------

/** Ruoli richiedibili nella waitlist (app/api/waitlist/submit: validRoles). */
export const WAITLIST_ROLES = ['traveler', 'host', 'creator', 'jolly'] as const;
export type WaitlistRole = (typeof WAITLIST_ROLES)[number];

/**
 * Ruoli "fast-track": la richiesta nasce già approvata, quindi dopo l'invio si
 * registra subito l'account (come app/page.tsx → /auth/signup sul sito).
 * Il traveler si aggiunge quando onboarding.traveler_fast_track è attivo
 * (AuthService.getFastTrackWaitlistRoles(config.travelerFastTrack), SPEC §10 n. 1).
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

/** @deprecated Esito del vecchio GET /api/waitlist/role (vedi AuthService.getWaitlistStatus). */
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
  /**
   * true se la richiesta è (ora) approvata e si può registrare subito l'account
   * (ruoli fast-track, traveler con onboarding.traveler_fast_track). Assente con un server
   * che non lo restituisce ancora: vale allora la regola dei ruoli fast-track.
   */
  fastTrack?: boolean;
}

/** Esito di POST /api/auth/register-approved */
export type RegisterApprovedResult =
  /** Account creato: email con il codice per creare la password inviata */
  | { status: 'email_sent' }
  /**
   * Account già esistente (409): `resent` = richiesta di un nuovo codice accettata
   * (il codice arriva solo se l'account non ha ancora una password).
   */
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

/** Timeout di ogni chiamata best-effort dopo la creazione della password. */
const SIGNUP_FOLLOWUP_TIMEOUT_MS = 10000;

/**
 * Passi di "prima verifica" dopo che l'utente approvato ha creato la password
 * nell'app, come handleFirstVerificationComplete di /auth/verify-email del sito:
 *  1. POST /api/auth/email-verification { action: 'complete-first' }
 *  2. ruolo della waitlist approvata → POST /api/onboarding/set-role (solo se il
 *     profilo non ha ancora un ruolo; il server ricontrolla l'approvazione e
 *     applica i toggle di default), così RootNavigator apre l'onboarding giusto
 *  3. POST /api/booking/link-guest (prenotazioni pagate come ospite con la stessa email)
 * Usa l'access token della sessione appena ottenuta (prima del setSession sul client
 * dell'app, così l'onboarding parte con il ruolo già impostato). Non lancia mai:
 * se un passo fallisce l'utente sceglie il ruolo nell'onboarding (RoleSelection).
 */
async function completeApprovedSignup(accessToken: string): Promise<void> {
  // auth: false + header esplicito: la sessione non è ancora sul client dell'app
  const opts: { auth: boolean; headers: Record<string, string>; timeoutMs: number } = {
    auth: false,
    headers: { Authorization: `Bearer ${accessToken}` },
    timeoutMs: SIGNUP_FOLLOWUP_TIMEOUT_MS,
  };

  const completeFirst = apiPost('/api/auth/email-verification', { action: 'complete-first' }, opts).catch((err) =>
    console.warn('[auth] complete-first non riuscita:', (err as Error)?.message)
  );

  const applyWaitlistRole = (async () => {
    try {
      // SPEC §10 n. 49: endpoint autenticato (risponde solo per l'email della sessione),
      // non più il pubblico GET /api/waitlist/role
      const wl = await apiGet<{ approvedRole?: unknown; status?: unknown }>(
        '/api/onboarding/allowed-roles',
        undefined,
        opts
      );
      const status = typeof wl?.status === 'string' ? wl.status.trim().toLowerCase() : '';
      const role = typeof wl?.approvedRole === 'string' ? wl.approvedRole.trim().toLowerCase() : '';
      if (status !== 'approved' || !isWaitlistRole(role)) return;

      let currentRole: string | null = null;
      try {
        const profile = await apiGet<{ role?: unknown }>('/api/profile/me', undefined, opts);
        currentRole = typeof profile?.role === 'string' && profile.role.trim() ? profile.role : null;
      } catch (err) {
        // 404 = profilo non ancora creato: lo crea set-role
        if (!(isApiError(err) && err.status === 404)) throw err;
      }
      if (currentRole) return;
      await apiPost('/api/onboarding/set-role', { role }, opts);
    } catch (err) {
      console.warn('[auth] ruolo della waitlist non impostato:', (err as Error)?.message);
    }
  })();

  const linkGuest = apiPost('/api/booking/link-guest', {}, opts).catch((err) =>
    console.warn('[auth] link-guest non riuscita:', (err as Error)?.message)
  );

  await Promise.all([completeFirst, applyWaitlistRole, linkGuest]);
}

/**
 * - 'reset': recupero password (ForgotPassword)
 * - 'signup': prima password di un account approvato (VerifyEmail): dopo il
 *   salvataggio esegue anche i passi di prima verifica (completeApprovedSignup)
 */
export type PasswordSessionMode = 'reset' | 'signup';

/**
 * Sessione "codice + nuova password" (recupero password e creazione della prima
 * password): il codice OTP viene verificato su un client
 * Supabase ISOLATO (sessione solo in memoria, nessun refresh automatico).
 * Così la sessione dell'app non cambia finché la nuova password non è salvata:
 * altrimenti onAuthStateChange farebbe uscire subito dalle schermate di Auth
 * (RootNavigator) prima di poter scegliere la password. Se updateUser fallisce
 * (es. password debole) si può riprovare senza un nuovo codice.
 */
export class PasswordResetSession {
  private client: SupabaseClient | null;
  readonly email: string;
  readonly mode: PasswordSessionMode;

  private constructor(email: string, client: SupabaseClient, mode: PasswordSessionMode) {
    this.email = email;
    this.client = client;
    this.mode = mode;
  }

  /**
   * supabase.auth.verifyOtp({ email, token, type }) su un client isolato.
   *  - 'reset': type 'email', come /auth/reset-password-verify del sito (codice di signInWithOtp).
   *  - 'signup': il codice è l'OTP "recovery" generato dal server
   *    (admin.generateLink({ type: 'recovery' }) in app/api/auth/_lib/signup-code.ts), quindi
   *    si verifica con lo STESSO tipo, 'recovery': Supabase controlla proprio quel token,
   *    conferma l'account non ancora confermato e restituisce la sessione. Solo se il codice
   *    risulta non valido si riprova una volta con 'email' (accetta anche un codice di
   *    conferma arrivato da un altro flusso); errori di rete e limiti non vengono ritentati.
   */
  static async verify(email: string, code: string, mode: PasswordSessionMode = 'reset'): Promise<PasswordResetSession> {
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

    const types: ('recovery' | 'email')[] = mode === 'signup' ? ['recovery', 'email'] : ['email'];
    let invalidMessage = '';
    for (const type of types) {
      const { data, error } = await client.auth.verifyOtp({ email: normalizedEmail, token, type });
      if (error) {
        if (isNetworkError(error)) throw new AuthFlowError('network', error.message);
        if (isRateLimitError(error)) throw new AuthFlowError('rate_limit', error.message);
        // otp_expired / "Token has expired or is invalid": si prova il tipo successivo, se c'è
        invalidMessage = error.message;
        continue;
      }
      if (data.session) return new PasswordResetSession(normalizedEmail, client, mode);
    }
    throw new AuthFlowError('invalid_code', invalidMessage || undefined);
  }

  get isActive(): boolean {
    return this.client !== null;
  }

  /**
   * supabase.auth.updateUser({ password }) e poi accesso nell'app con la stessa
   * sessione (setSession sul client principale). `signedIn: false` se la
   * password è salvata ma l'accesso automatico non è riuscito: l'utente accede a mano.
   * In modalità 'signup', prima dell'accesso, esegue i passi di prima verifica
   * (completeApprovedSignup: complete-first, ruolo della waitlist, link-guest).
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
        if (this.mode === 'signup') {
          // Best effort, non lancia: ruolo e verifica pronti prima che RootNavigator carichi il profilo
          await completeApprovedSignup(session.access_token);
        }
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
   * @deprecated SPEC §10 n. 49: l'app non chiama più la route pubblica GET /api/waitlist/role
   * (rivelava ruolo, stato e nome di qualunque email). Prima dell'accesso lo stato si ricava da
   * /api/waitlist/check (approvata o no) e dall'esito di /api/waitlist/submit (duplicate);
   * dopo l'accesso da GET /api/onboarding/allowed-roles (OnboardingService.getAllowedRoles).
   * Resta per compatibilità e restituisce sempre { role: null, status: null }.
   */
  static async getWaitlistStatus(_email: string): Promise<WaitlistStatusResult> {
    return { role: null, status: null };
  }

  /**
   * Ruoli fast-track correnti (SPEC §10 n. 1): creator/jolly/host sempre; traveler solo se
   * l'impostazione onboarding.traveler_fast_track è attiva (/api/app-config → travelerFastTrack).
   */
  static getFastTrackWaitlistRoles(travelerFastTrack: boolean): readonly WaitlistRole[] {
    return travelerFastTrack ? [...FAST_TRACK_WAITLIST_ROLES, 'traveler'] : FAST_TRACK_WAITLIST_ROLES;
  }

  static isFastTrackWaitlistRole(role: string | null | undefined, travelerFastTrack: boolean): boolean {
    return isWaitlistRole(role) && AuthService.getFastTrackWaitlistRoles(travelerFastTrack).includes(role);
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
   * Per creator/jolly/host (e traveler con onboarding.traveler_fast_track) la richiesta nasce
   * già approvata: la risposta ha `fastTrack: true` e si registra subito l'account.
   * Lancia ApiError (status 400 con messaggio del sito) se i dati non sono validi.
   */
  static async submitWaitlistRequest(data: WaitlistSubmitData): Promise<WaitlistSubmitResult> {
    const referral = (data.referralCode ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const locale = websiteLocale(data.locale);
    const res = await apiPost<{ success?: boolean; duplicate?: boolean; fastTrack?: boolean }>(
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
    return {
      duplicate: !!res?.duplicate,
      ...(typeof res?.fastTrack === 'boolean' ? { fastTrack: res.fastTrack } : {}),
    };
  }

  /**
   * Email approvata → crea l'account:
   * POST /api/auth/register-approved { email, role?, delivery: 'code', locale? }.
   * Il sito invia un'email con un codice a 6 cifre: l'utente lo inserisce nell'app
   * (VerifyEmail) insieme alla nuova password. Gestisce come il sito i casi 409
   * (account già esistente) e 502 (email non partita): chiede un nuovo codice.
   */
  static async registerApprovedEmail(
    email: string,
    role?: string | null,
    options: { locale?: string | null } = {}
  ): Promise<RegisterApprovedResult> {
    const normalizedEmail = AuthService.normalizeEmail(email);
    const roleNorm = typeof role === 'string' && role.trim() ? role.trim().toLowerCase() : undefined;
    const locale = websiteLocale(options.locale);
    try {
      await apiPost(
        '/api/auth/register-approved',
        {
          email: normalizedEmail,
          ...(roleNorm ? { role: roleNorm } : {}),
          delivery: 'code',
          ...(locale ? { locale } : {}),
        },
        { auth: false }
      );
      return { status: 'email_sent' };
    } catch (err) {
      if (!isApiError(err)) throw err;
      if (err.status === 403) return { status: 'not_approved' };
      if (err.status === 409) {
        const resent = await AuthService.trySendSignupCode(normalizedEmail, locale);
        return { status: 'already_registered', resent };
      }
      const userCreated = !!(err.data && typeof err.data === 'object' && (err.data as { userCreated?: unknown }).userCreated);
      if (err.status === 502 && userCreated) {
        const resent = await AuthService.trySendSignupCode(normalizedEmail, locale);
        return { status: 'created_email_failed', resent };
      }
      throw err;
    }
  }

  /**
   * (Re)invia il codice a 6 cifre per creare la password nell'app:
   * POST /api/auth/signup-code { email, locale? } (route pubblica del sito).
   * Il server risponde sempre 200 (non rivela lo stato dell'account): il codice
   * arriva solo se l'account è approvato e non ha ancora una password, e al massimo
   * una volta al minuto. Fino a 3 tentativi solo per errori di rete/5xx.
   * Errori: AuthFlowError 'network' | 'rate_limit' | 'unknown'.
   */
  static async sendSignupCode(email: string, options: { locale?: string | null } = {}): Promise<void> {
    const normalizedEmail = AuthService.normalizeEmail(email);
    const locale = websiteLocale(options.locale);
    const body = { email: normalizedEmail, ...(locale ? { locale } : {}) };

    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await apiPost('/api/auth/signup-code', body, { auth: false });
        return;
      } catch (err) {
        lastError = err;
        const retryable = isApiError(err) && (err.status === 0 || err.status >= 500);
        if (!retryable || attempt === 3) break;
        await new Promise<void>((resolve) => setTimeout(() => resolve(), attempt * 500));
      }
    }
    if (isApiError(lastError)) {
      if (lastError.status === 0) throw new AuthFlowError('network', lastError.message);
      if (lastError.status === 429) throw new AuthFlowError('rate_limit', lastError.message);
      throw new AuthFlowError('unknown', lastError.message);
    }
    if (isNetworkError(lastError)) throw new AuthFlowError('network', errorInfo(lastError).message);
    throw new AuthFlowError('unknown', errorInfo(lastError).message);
  }

  private static async trySendSignupCode(email: string, locale?: string | null): Promise<boolean> {
    try {
      await AuthService.sendSignupCode(email, { locale });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Creazione della password, passo 2: verifica il codice ricevuto via email
   * (verifyOtp type 'recovery' su un client isolato, vedi PasswordResetSession.verify).
   * Poi `session.setNewPassword(password)` salva la password, completa la prima
   * verifica (ruolo della waitlist, ecc.) ed esegue l'accesso.
   * Da chiamare solo insieme alla password (come ForgotPassword): la verifica
   * conferma l'account, quindi va seguita subito da updateUser.
   */
  static verifySignupCode(email: string, code: string): Promise<PasswordResetSession> {
    return PasswordResetSession.verify(email, code, 'signup');
  }

  /**
   * @deprecated Il flusso dell'app usa il codice (sendSignupCode). Resta per compatibilità:
   * (re)invia l'email con il link per creare la password SUL SITO
   * POST /api/auth/send-verification-email { email, registrationRole?, locale? }.
   * Il link porta a /auth/verify-email?ct=... (nessun magic link Supabase).
   * Fino a 3 tentativi solo per errori di rete/5xx, come app/auth/signup del sito.
   */
  static async sendSignUpEmail(email: string, options: { role?: string | null; locale?: string | null } = {}): Promise<void> {
    const normalizedEmail = AuthService.normalizeEmail(email);
    // Senza ruolo il sito usa l'email generica (non si legge più /api/waitlist/role, SPEC §10 n. 49)
    const role = typeof options.role === 'string' && options.role.trim() ? options.role.trim().toLowerCase() : null;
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

  /**
   * @deprecated Alias di sendSignupCode (codice per creare la password nell'app).
   */
  static async resendVerificationEmail(email: string) {
    await AuthService.sendSignupCode(email);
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
