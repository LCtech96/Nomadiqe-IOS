/**
 * Account Service
 * Eliminazione dell'account dall'app (App Store 5.1.1(v)).
 *
 * L'eliminazione usa la RPC `delete_user_account()` di produzione (stessa del sito,
 * components/navbar.tsx → handleDeleteProfile; SQL in supabase/23_CREA_FUNZIONE_DELETE_USER_ACCOUNT.sql):
 * SECURITY DEFINER, agisce SOLO su auth.uid() ed elimina in un'unica transazione
 * push_subscriptions, like, preferiti, messaggi, post e commenti, follow, punti/XP,
 * recensioni, prenotazioni (come viaggiatore e sulle proprie strutture), collaborazioni,
 * richieste di servizio, strutture, notifiche, il profilo e infine l'utente in auth.users.
 * Se un passo fallisce la funzione solleva un'eccezione e non elimina nulla.
 *
 * Prima di eliminare, l'app blocca i casi che vanno gestiti sul sito o con l'assistenza
 * (getAccountDeletionBlockers): abbonamento Stripe attivo (Account Pro / piano annuale)
 * e account Stripe Connect collegato per ricevere i pagamenti.
 *
 * Token push: PRIMA della RPC l'app cancella dal server il token Expo di questa
 * installazione (DELETE /api/notifications/expo-token, services/push.service.ts), finché il
 * Bearer è ancora valido; dopo l'eliminazione il server non accetterebbe più la richiesta.
 * (expo_push_tokens ha comunque ON DELETE CASCADE su auth.users.) Se la RPC fallisce
 * l'account resta com'è e il token viene registrato di nuovo in silenzio.
 *
 * Accettazione di Termini, Privacy e Regole della community (App Store 1.2): una volta
 * per account dopo il login (TermsAcceptanceScreen, mostrata da RootNavigator), salvata in
 * AsyncStorage per id utente + TERMS_ACCEPTANCE_VERSION. Il sito non ha ancora un'API o un
 * campo per registrare il consenso dell'app: per ora resta sul dispositivo (nessun campo
 * inventato). Se lo storage non funziona l'utente non resta mai bloccato: l'accettazione
 * vale comunque per l'avvio corrente e l'errore finisce solo nei log.
 */

import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from './supabase';
import { registerPushToken, unregisterPushToken } from './push.service';
import { config } from '../constants/config';
import type { UserProfile } from '../types';

/** Pagine legali del sito (app/legal/* di Nomadiqe-nuovo): Impostazioni e accettazione dei Termini. */
export const LEGAL_URLS = {
  terms: `${config.website.baseUrl}/legal/terms`,
  privacy: `${config.website.baseUrl}/legal/privacy`,
  /** "Codice di Condotta Utenti": regole della community, tolleranza zero (sezione 15) */
  communityRules: `${config.website.baseUrl}/legal/user-conduct`,
  all: `${config.website.baseUrl}/legal`,
} as const;

/** Parola da digitare per confermare l'eliminazione (secondo passaggio). */
export const ACCOUNT_DELETE_CONFIRM_WORD = 'ELIMINA';

/** Indirizzo di assistenza pubblicato sul sito. */
export const ACCOUNT_SUPPORT_EMAIL = 'support@nomadiqe.com';

/**
 * Stati Stripe di un abbonamento ancora "vivo" (Stripe può ancora addebitare):
 * vedi app/api/stripe/webhook/route.ts del sito (payment_subscription_status = subscription.status).
 * 'grandfathered' NON è incluso: è il piano gratuito degli host storici, senza abbonamento Stripe.
 */
const LIVE_SUBSCRIPTION_STATUSES = new Set(['active', 'trialing', 'past_due', 'unpaid']);

/** Motivi per cui l'eliminazione va completata prima sul sito / con l'assistenza. */
export type AccountDeletionBlocker = 'subscription' | 'payouts';

type DeletionCheckFields = Pick<
  UserProfile,
  'payment_subscription_status' | 'stripe_onboarding_complete' | 'role'
>;

/**
 * Controlli prima dell'eliminazione:
 * - 'subscription' → abbonamento Stripe attivo (Account Pro o piano annuale): va disdetto sul sito
 * - 'payouts'      → Stripe Connect collegato (stripe_onboarding_complete): pagamenti/payout
 *                    in sospeso da chiudere con l'assistenza prima di eliminare l'account
 */
export function getAccountDeletionBlockers(
  profile: DeletionCheckFields | null | undefined
): AccountDeletionBlocker[] {
  if (!profile) return [];
  const blockers: AccountDeletionBlocker[] = [];
  const status = String(profile.payment_subscription_status ?? '').trim().toLowerCase();
  if (LIVE_SUBSCRIPTION_STATUSES.has(status)) blockers.push('subscription');
  if (profile.stripe_onboarding_complete === true) blockers.push('payouts');
  return blockers;
}

/** Errore dell'eliminazione: il messaggio tecnico resta nei log, non in UI. */
export class AccountDeletionError extends Error {
  constructor(message: string, readonly original?: unknown) {
    super(message);
    this.name = 'AccountDeletionError';
  }
}

export class AccountService {
  /**
   * Pagina del sito dove si gestiscono abbonamento e pagamenti
   * (app/profile/page.tsx: ProSubscriptionStatus + StripeConfiguraPagamenti;
   * per i Jolly la card Stripe è in /dashboard/jolly).
   */
  static websiteManageUrl(role?: string | null): string {
    const path = role === 'jolly' ? '/dashboard/jolly' : '/profile';
    return `${config.website.baseUrl}${path}`;
  }

  /** mailto: per chiedere all'assistenza l'eliminazione dell'account (casi bloccati). */
  static supportDeletionMailto(username?: string | null): string {
    const subject = 'Richiesta eliminazione account';
    const body = username
      ? `Ciao, vorrei eliminare il mio account Nomadiqe (@${username}).`
      : 'Ciao, vorrei eliminare il mio account Nomadiqe.';
    return `mailto:${ACCOUNT_SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  /**
   * Elimina definitivamente l'account dell'utente corrente, poi chiude la sessione.
   *  1. cancella dal server il token push di questa installazione (Bearer ancora valido);
   *     non blocca mai l'eliminazione: al massimo PUSH_UNREGISTER_TIMEOUT_MS, errori nei log
   *  2. RPC delete_user_account
   *  3. uscita solo in locale (scope 'local'): l'utente non esiste più su Supabase Auth, una
   *     chiamata di logout al server potrebbe fallire e lasciare l'app "dentro" con un account
   *     eliminato. SIGNED_OUT → AuthContext azzera profilo e navigazione.
   * Lancia AccountDeletionError se la RPC fallisce (in quel caso nulla è stato eliminato).
   */
  static async deleteMyAccount(): Promise<void> {
    const userId = await currentUserId();

    // 1. Token push: dopo l'eliminazione la DELETE non sarebbe più autorizzata
    try {
      await withTimeout(unregisterPushToken(), PUSH_UNREGISTER_TIMEOUT_MS);
    } catch (err) {
      console.warn('[account] cancellazione token push prima dell\'eliminazione non riuscita:', err);
    }

    // 2. Eliminazione
    let error: { message?: string } | null = null;
    try {
      ({ error } = await supabase.rpc('delete_user_account'));
    } catch (err) {
      error = { message: err instanceof Error ? err.message : String(err) };
    }
    if (error) {
      console.error('[account] delete_user_account fallita:', error.message);
      // Nulla è stato eliminato: l'utente resta dentro, si ripristina il token push (senza richieste a schermo)
      if (userId) {
        registerPushToken(userId, { prompt: 'never', force: true }).catch(() => undefined);
      }
      throw new AccountDeletionError(error.message || 'delete_user_account failed', error);
    }

    // Pulizia locale dei dati legati all'account eliminato (best effort)
    if (userId) await clearTermsAcceptance(userId);

    // 3. Uscita locale (l'hook di push.service non trova più token da cancellare)
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch (err) {
      // L'account è già eliminato: al prossimo avvio il refresh token non sarà più valido
      console.warn('[account] signOut locale dopo eliminazione non riuscito:', err);
    }
  }
}

/** L'eliminazione non aspetta la DELETE del token push più di così (apiFetch ha già 5 s di timeout). */
const PUSH_UNREGISTER_TIMEOUT_MS = 7000;

/** Id dell'utente della sessione locale (nessuna chiamata di rete). */
async function currentUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch (_) {
    return null;
  }
}

/** Risolve con undefined se la promessa non termina entro `ms` (non la annulla). */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// ---------------------------------------------------------------------------
// Accettazione di Termini, Privacy e Regole della community (App Store 1.2)
// ---------------------------------------------------------------------------

/**
 * Versione dei documenti da accettare nell'app. Aumentarla (es. data della nuova versione)
 * quando Termini, Privacy o Regole della community cambiano in modo sostanziale: tutti gli
 * account dovranno accettarli di nuovo al prossimo avvio.
 */
export const TERMS_ACCEPTANCE_VERSION = '2026-11-30';

/** Chiave AsyncStorage per utente: { version, acceptedAt } */
const termsKey = (userId: string) => `nomadiqe.terms.accepted.${userId}`;
/** Lettura/scrittura dello storage: oltre questo tempo si va avanti comunque */
const TERMS_STORAGE_TIMEOUT_MS = 3000;

/** Accettazioni di questo avvio (valgono anche se il salvataggio su AsyncStorage è fallito) */
const termsAcceptedInSession = new Set<string>();
const sessionTermsKey = (userId: string) => `${userId}|${TERMS_ACCEPTANCE_VERSION}`;

interface StoredTermsAcceptance {
  version: string;
  acceptedAt: string;
}

/**
 * true se l'utente ha già accettato la versione corrente su questo dispositivo.
 * Se lo storage non risponde o fallisce → false (si mostra di nuovo la schermata, che non blocca).
 */
export async function hasAcceptedTerms(userId: string): Promise<boolean> {
  if (termsAcceptedInSession.has(sessionTermsKey(userId))) return true;
  try {
    const raw = await withTimeout(AsyncStorage.getItem(termsKey(userId)), TERMS_STORAGE_TIMEOUT_MS);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<StoredTermsAcceptance> | null;
    const accepted = parsed?.version === TERMS_ACCEPTANCE_VERSION;
    if (accepted) termsAcceptedInSession.add(sessionTermsKey(userId));
    return accepted;
  } catch (err) {
    console.warn('[terms] lettura accettazione non riuscita:', err);
    return false;
  }
}

/**
 * Registra l'accettazione della versione corrente. Non lancia mai e non blocca:
 * se il salvataggio fallisce (o non risponde) l'accettazione vale comunque per questo avvio.
 * false se non è stato possibile salvarla sul dispositivo.
 */
export async function saveTermsAcceptance(userId: string): Promise<boolean> {
  termsAcceptedInSession.add(sessionTermsKey(userId));
  const value: StoredTermsAcceptance = {
    version: TERMS_ACCEPTANCE_VERSION,
    acceptedAt: new Date().toISOString(),
  };
  try {
    const done = await withTimeout(
      AsyncStorage.setItem(termsKey(userId), JSON.stringify(value)).then(() => true),
      TERMS_STORAGE_TIMEOUT_MS
    );
    if (!done) {
      console.warn('[terms] salvataggio accettazione senza risposta: si continua');
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[terms] salvataggio accettazione non riuscito: si continua', err);
    return false;
  }
}

/** Dimentica l'accettazione (account eliminato). Non lancia mai. */
async function clearTermsAcceptance(userId: string): Promise<void> {
  termsAcceptedInSession.delete(sessionTermsKey(userId));
  try {
    await withTimeout(AsyncStorage.removeItem(termsKey(userId)), TERMS_STORAGE_TIMEOUT_MS);
  } catch (_) {
    // ignore
  }
}

export type TermsAcceptanceStatus = 'loading' | 'required' | 'accepted';

/**
 * Stato dell'accettazione per RootNavigator: 'loading' durante la lettura dello storage,
 * 'required' se va mostrata TermsAcceptanceScreen, 'accepted' altrimenti.
 * Al cambio di utente lo stato torna subito 'loading' (niente lampi dell'app principale).
 * `accept()` salva e sblocca sempre, anche se lo storage fallisce.
 */
export function useTermsAcceptance(userId: string | null): {
  status: TermsAcceptanceStatus;
  accept: () => Promise<void>;
} {
  const [state, setState] = useState<{ userId: string | null; status: TermsAcceptanceStatus }>({
    userId: null,
    status: 'loading',
  });

  useEffect(() => {
    if (!userId) return;
    if (termsAcceptedInSession.has(sessionTermsKey(userId))) {
      setState({ userId, status: 'accepted' });
      return;
    }
    let cancelled = false;
    hasAcceptedTerms(userId)
      .catch(() => false)
      .then((accepted) => {
        if (!cancelled) setState({ userId, status: accepted ? 'accepted' : 'required' });
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const accept = useCallback(async () => {
    if (!userId) return;
    await saveTermsAcceptance(userId);
    setState({ userId, status: 'accepted' });
  }, [userId]);

  let status: TermsAcceptanceStatus = 'loading';
  if (userId) {
    if (termsAcceptedInSession.has(sessionTermsKey(userId))) status = 'accepted';
    else if (state.userId === userId) status = state.status;
  }
  return { status, accept };
}
