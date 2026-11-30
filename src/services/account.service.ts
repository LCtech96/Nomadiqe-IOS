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
 */

import { supabase } from './supabase';
import { config } from '../constants/config';
import type { UserProfile } from '../types';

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
   * La sessione si chiude solo in locale (scope 'local'): l'utente non esiste più su
   * Supabase Auth, una chiamata di logout al server potrebbe fallire e lasciare l'app
   * "dentro" con un account eliminato. SIGNED_OUT → AuthContext azzera profilo e navigazione.
   * Lancia AccountDeletionError se la RPC fallisce (in quel caso nulla è stato eliminato).
   */
  static async deleteMyAccount(): Promise<void> {
    const { error } = await supabase.rpc('delete_user_account');
    if (error) {
      console.error('[account] delete_user_account fallita:', error.message);
      throw new AccountDeletionError(error.message || 'delete_user_account failed', error);
    }
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch (err) {
      // L'account è già eliminato: al prossimo avvio il refresh token non sarà più valido
      console.warn('[account] signOut locale dopo eliminazione non riuscito:', err);
    }
  }
}
