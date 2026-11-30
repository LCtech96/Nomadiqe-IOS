/**
 * Auth Context
 * Gestisce lo stato dell'autenticazione (sessione Supabase + profilo).
 *
 * Nessun deep link imposta la sessione: un URL esterno con access_token/refresh_token
 * farebbe accedere l'app con l'account di qualcun altro (login CSRF). L'accesso avviene
 * solo con email+password (SignIn) o con il codice OTP del recupero password.
 *
 * Profilo: caricato da GET /api/profile/me (API del sito con Bearer Supabase),
 * NON con select('*') su profiles (negato in produzione per le colonne sensibili).
 * `profileStatus` distingue:
 *   - 'loading'  → caricamento in corso (RootNavigator mostra lo splash)
 *   - 'ready'    → profilo caricato
 *   - 'missing'  → nessuna riga in profiles (404): si va all'onboarding, set-role la crea
 *   - 'error'    → caricamento fallito (rete/server): RootNavigator mostra "Riprova", NON l'onboarding
 * `permissions` = visibilità delle sezioni per ruolo + toggle admin (constants/permissions.ts).
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '../services/supabase';
import { isApiError } from '../services/api';
import { AuthService } from '../services/auth.service';
import { ProfilesService } from '../services/profiles.service';
import { getFeatureAccess, type FeatureAccess } from '../constants/permissions';
import type { UserProfile } from '../types';

/** Messaggi di errore Supabase che richiedono logout locale (token non più valido) */
const isInvalidRefreshTokenError = (err: unknown): boolean => {
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: string }).message) : '';
  return /Invalid Refresh Token|Refresh Token Not Found|refresh_token/i.test(msg);
};

/** Se il refresh token non è più valido, cancella la sessione locale senza mostrare errore */
async function clearSessionIfInvalidToken(err: unknown): Promise<void> {
  if (!isInvalidRefreshTokenError(err)) return;
  try {
    await supabase.auth.signOut();
  } catch (_) {
    // ignore
  }
}

export type ProfileStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'error';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  /** true solo durante il primo controllo della sessione all'avvio */
  loading: boolean;
  profileStatus: ProfileStatus;
  /** Messaggio dell'ultimo errore di caricamento profilo (null se ok) */
  profileError: string | null;
  /** Sezioni visibili per ruolo + toggle admin (home, explore, dashboard, kolBed, calendar, createPost) */
  permissions: FeatureAccess;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Ricarica il profilo da /api/profile/me. null se assente o in errore (vedi profileStatus) */
  refreshProfile: () => Promise<UserProfile | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const m = String((err as { message: unknown }).message || '');
    if (m) return m;
  }
  return 'Errore sconosciuto';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>('idle');
  const [profileError, setProfileError] = useState<string | null>(null);

  /** Id utente per cui è stato richiesto il profilo (evita ricarichi a ogni TOKEN_REFRESHED) */
  const profileUserIdRef = useRef<string | null>(null);
  /** Id utente per cui c'è già un esito (ready/missing): i ricarichi successivi sono "silenziosi" */
  const loadedUserIdRef = useRef<string | null>(null);
  /** Numero richiesta: le risposte di richieste superate vengono ignorate */
  const requestSeqRef = useRef(0);

  // Per Supabase docs: gestire auto-refresh solo quando l'app è in foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        supabase.auth.startAutoRefresh();
      } else {
        supabase.auth.stopAutoRefresh();
      }
    });
    return () => sub.remove();
  }, []);

  const resetProfile = useCallback(() => {
    requestSeqRef.current += 1;
    profileUserIdRef.current = null;
    loadedUserIdRef.current = null;
    setProfile(null);
    setProfileStatus('idle');
    setProfileError(null);
  }, []);

  const loadProfile = useCallback(async (userId: string): Promise<UserProfile | null> => {
    const seq = ++requestSeqRef.current;
    profileUserIdRef.current = userId;
    // Esito già noto per questo utente: ricarico "silenzioso" (niente splash/errore a schermo intero,
    // così l'onboarding o le schermate aperte non vengono smontate da refreshProfile())
    const silent = loadedUserIdRef.current === userId;
    if (!silent) {
      setProfile(null);
      setProfileStatus('loading');
    }
    try {
      const data = await ProfilesService.getMyProfile();
      if (seq !== requestSeqRef.current) return data;
      loadedUserIdRef.current = userId;
      setProfile(data);
      setProfileStatus(data ? 'ready' : 'missing');
      setProfileError(null);
      return data;
    } catch (err) {
      if (seq !== requestSeqRef.current) return null;
      // Nota: se il refresh token non è più valido supabase-js emette SIGNED_OUT da solo;
      // un 401 qui con sessione valida indica un problema lato server/config → schermata errore.
      console.error('Error loading profile:', err);
      setProfileError(
        isApiError(err) && err.status === 401
          ? 'Sessione non accettata dal server (401). Riprova o esci e accedi di nuovo.'
          : errorMessage(err)
      );
      // Con un esito già noto si tiene lo stato attuale (es. refresh dopo una modifica fallito per rete)
      if (!silent) setProfileStatus('error');
      return null;
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let subscription: { unsubscribe: () => void } | null = null;
    let cancelled = false;
    /** Utente con caricamento profilo già programmato (getSession e INITIAL_SESSION arrivano entrambi) */
    let scheduledUserId: string | null = null;

    /** Applica una sessione: ricarica il profilo solo se cambia l'utente */
    const applySession = (next: Session | null, forceReload = false) => {
      if (cancelled) return;
      setSession(next);
      setUser(next?.user ?? null);
      const uid = next?.user?.id ?? null;
      if (!uid) {
        resetProfile();
        setLoading(false);
        return;
      }
      if (forceReload || (profileUserIdRef.current !== uid && scheduledUserId !== uid)) {
        scheduledUserId = uid;
        // Fuori dalla callback di onAuthStateChange: chiamare supabase.auth dentro la callback può bloccarsi
        setTimeout(() => {
          scheduledUserId = null;
          if (!cancelled) loadProfile(uid);
        }, 0);
      }
    };

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => applySession(session))
      .catch(async (err) => {
        if (isInvalidRefreshTokenError(err)) {
          await clearSessionIfInvalidToken(err);
          applySession(null);
        } else {
          console.warn('Auth getSession failed:', err?.message);
        }
        setLoading(false);
      });

    try {
      const { data: { subscription: sub } } = supabase.auth.onAuthStateChange((event, session) => {
        // TOKEN_REFRESHED: stesso utente, aggiorna solo la sessione; USER_UPDATED: ricarica il profilo
        applySession(session, event === 'USER_UPDATED');
      });
      subscription = sub;
    } catch (err) {
      console.warn('Auth onAuthStateChange failed:', err);
      setLoading(false);
    }

    return () => {
      cancelled = true;
      subscription?.unsubscribe?.();
    };
  }, [loadProfile, resetProfile]);

  const signIn = async (email: string, password: string) => {
    await AuthService.signIn({ email, password });
  };

  const signOut = async () => {
    await AuthService.signOut();
    resetProfile();
  };

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    const uid = user?.id;
    if (!uid) return null;
    return loadProfile(uid);
  }, [user?.id, loadProfile]);

  const permissions = useMemo(
    () => getFeatureAccess(profile, user?.email ?? profile?.email ?? null),
    [profile, user?.email]
  );

  const value: AuthContextType = {
    session,
    user,
    profile,
    loading,
    profileStatus,
    profileError,
    permissions,
    signIn,
    signOut,
    refreshProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
