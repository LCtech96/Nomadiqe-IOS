/**
 * Account Service
 * Eliminazione dell'account dall'app (App Store 5.1.1(v)), piano/abbonamento, follower e
 * lingue del creator, risoluzione dei link condivisi degli utenti "solo link".
 *
 * L'eliminazione usa la RPC `delete_user_account()` di produzione (stessa del sito,
 * components/navbar.tsx → handleDeleteProfile; SQL in supabase/23_CREA_FUNZIONE_DELETE_USER_ACCOUNT.sql):
 * SECURITY DEFINER, agisce SOLO su auth.uid() ed elimina in un'unica transazione
 * push_subscriptions, like, preferiti, messaggi, post e commenti, follow, punti/XP,
 * recensioni, prenotazioni (come viaggiatore e sulle proprie strutture), collaborazioni,
 * richieste di servizio, strutture, notifiche, il profilo e infine l'utente in auth.users.
 * Se un passo fallisce la funzione solleva un'eccezione e non elimina nulla.
 *
 * Prima di eliminare, l'app blocca i casi da chiudere prima (resolveAccountDeletionBlockers):
 *  - abbonamento Stripe che può ancora addebitare: Account Pro → disdetta nell'app
 *    (Impostazioni → Abbonamento, POST /api/payment-plan/pro); un Account Pro già disdetto
 *    (cancelAtPeriodEnd) non blocca più. Piano annuale → richiesta all'assistenza (il sito non
 *    ha né API né pagina per disdirlo).
 *  - account Stripe Connect collegato per ricevere i pagamenti → assistenza.
 *
 * Abbonamento (App Store 3.1.1): l'app mostra il piano e permette solo la disdetta
 * dell'Account Pro (GET/POST /api/payment-plan/pro, Bearer accettato dal sito). Nessun
 * acquisto, prezzo o link al checkout.
 *
 * Follower e lingue del creator: GET/POST /api/onboarding/creator/state (socialAccounts +
 * onboarding.content_languages in un'unica chiamata; il server valida tutto prima di scrivere).
 * ATTENZIONE: socialAccounts SOSTITUISCE gli account (le piattaforme non inviate vengono
 * cancellate): vanno sempre rimandati anche quelli che l'app non mostra.
 *
 * Utenti "solo link" (profiles.link_only_path): parseLinkOnlyPath / resolveShareLink
 * trasformano il percorso del sito in una schermata nativa (struttura, profilo, strutture
 * dell'host); i link brevi /r, /j, /c si risolvono seguendo il redirect pubblico del sito.
 *
 * Token push: PRIMA della RPC l'app cancella dal server il token Expo di questa
 * installazione (DELETE /api/notifications/expo-token, services/push.service.ts), finché il
 * Bearer è ancora valido; dopo l'eliminazione il server non accetterebbe più la richiesta.
 * (expo_push_tokens ha comunque ON DELETE CASCADE su auth.users.) Se la RPC fallisce
 * l'account resta com'è e il token viene registrato di nuovo in silenzio.
 *
 * Accettazione di Termini, Privacy e Regole della community (App Store 1.2): una volta
 * per account dopo il login (TermsAcceptanceScreen, mostrata da RootNavigator), salvata in
 * AsyncStorage per id utente + TERMS_ACCEPTANCE_VERSION; in più TermsAcceptanceScreen la
 * registra sul sito in background (POST /api/legal/accept, legal.service.acceptDocuments:
 * terms, privacy, community_rules; versione decisa dal server). Se lo storage non funziona
 * l'utente non resta mai bloccato: l'accettazione vale comunque per l'avvio corrente e
 * l'errore finisce solo nei log.
 */

import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from './supabase';
import { ApiError, apiGet, apiPost, isApiError } from './api';
import { legal as legalTexts } from '../i18n/revenue/legal';
import { registerPushToken, unregisterPushToken } from './push.service';
import { config } from '../constants/config';
import { normalizeLanguageCodes } from '../constants/spokenLanguages';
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

/** Motivi per cui l'eliminazione va completata prima (disdetta nell'app / assistenza). */
export type AccountDeletionBlocker = 'subscription' | 'payouts';

type DeletionCheckFields = Pick<
  UserProfile,
  'payment_subscription_status' | 'stripe_onboarding_complete' | 'role'
> &
  Partial<Pick<UserProfile, 'payment_plan'>>;

/**
 * Controlli prima dell'eliminazione (solo dati del profilo, senza rete):
 * - 'subscription' → abbonamento Stripe che può ancora addebitare (Account Pro o piano annuale)
 * - 'payouts'      → Stripe Connect collegato (stripe_onboarding_complete): pagamenti/payout
 *                    in sospeso da chiudere con l'assistenza prima di eliminare l'account
 * Per il flusso di eliminazione usare resolveAccountDeletionBlockers (considera la disdetta del Pro).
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

/**
 * Come getAccountDeletionBlockers, ma un Account Pro già disdetto (cancel_at_period_end su
 * Stripe, letto da GET /api/payment-plan/pro) NON blocca: dopo la disdetta Stripe lascia lo
 * stato 'active' fino a fine periodo, però non addebita più nulla. Se la verifica fallisce il
 * blocco resta (prudenza). Il piano annuale blocca sempre (si disdice con l'assistenza).
 */
export async function resolveAccountDeletionBlockers(
  profile: DeletionCheckFields | null | undefined
): Promise<AccountDeletionBlocker[]> {
  const blockers = getAccountDeletionBlockers(profile);
  if (!blockers.includes('subscription')) return blockers;
  if (normalizedPlan(profile?.payment_plan) !== 'pro') return blockers;
  try {
    const state = await AccountService.getProSubscription();
    if (state?.active === true && !state.admin && !state.granted && state.cancelAtPeriodEnd === true) {
      return blockers.filter((b) => b !== 'subscription');
    }
  } catch (err) {
    console.warn('[account] verifica disdetta Account Pro non riuscita:', (err as Error)?.message);
  }
  return blockers;
}

// ---------------------------------------------------------------------------
// Piano / abbonamento (solo visualizzazione e disdetta: App Store 3.1.1)
// ---------------------------------------------------------------------------

/** Risposta di GET/POST /api/payment-plan/pro (app/api/payment-plan/pro/route.ts del sito). */
export interface ProSubscriptionState {
  /** true se l'utente ha l'Account Pro (abbonamento Stripe, oppure incluso per admin / dato dall'admin) */
  active: boolean;
  /** Pro incluso perché admin del sito (nessun abbonamento) */
  admin?: boolean;
  /** Pro attivato da Nomadiqe (nessun abbonamento) */
  granted?: boolean;
  /** Fine del periodo pagato (rinnovo, oppure fine dopo la disdetta) */
  expiresAt?: string | null;
  /** true dopo la disdetta: non si rinnova e resta attivo fino a expiresAt */
  cancelAtPeriodEnd?: boolean;
}

/**
 * Tipo di piano dal profilo (migration 162 del sito):
 * - 'pro'           → Account Pro mensile (payment_plan = 'pro')
 * - 'annual'        → piano annuale (payment_plan = 'subscription', 299/199/799 €)
 * - 'grandfathered' → piano storico gratuito, senza abbonamento Stripe
 * - 'other'         → stato Stripe "vivo" ma piano non riconosciuto
 * - 'none'          → nessun abbonamento
 */
export type SubscriptionKind = 'pro' | 'annual' | 'grandfathered' | 'other' | 'none';

export interface SubscriptionSummary {
  kind: SubscriptionKind;
  /** payment_subscription_status in minuscolo ('' se assente) */
  status: string;
  /** true se Stripe può ancora addebitare (active, trialing, past_due, unpaid) */
  live: boolean;
  /** true se l'ultimo pagamento non è riuscito (past_due, unpaid) */
  paymentFailed: boolean;
  expiresAt: string | null;
}

type SubscriptionFields = Partial<
  Pick<UserProfile, 'payment_plan' | 'payment_subscription_status' | 'payment_subscription_expires_at'>
>;

function normalizedPlan(plan: string | null | undefined): string {
  return String(plan ?? '').trim().toLowerCase();
}

/** Riassunto del piano dal profilo (nessuna chiamata di rete). */
export function getSubscriptionSummary(profile: SubscriptionFields | null | undefined): SubscriptionSummary {
  const plan = normalizedPlan(profile?.payment_plan);
  const status = String(profile?.payment_subscription_status ?? '').trim().toLowerCase();
  const expiresAt = profile?.payment_subscription_expires_at ?? null;
  const live = LIVE_SUBSCRIPTION_STATUSES.has(status);
  const paymentFailed = status === 'past_due' || status === 'unpaid';
  let kind: SubscriptionKind;
  if (status === 'grandfathered') kind = 'grandfathered';
  else if (plan === 'pro') kind = 'pro';
  else if (plan === 'subscription') kind = 'annual';
  else kind = live ? 'other' : 'none';
  return { kind, status, live: kind === 'grandfathered' ? false : live, paymentFailed, expiresAt };
}

/** true se il profilo ha un piano da mostrare nella schermata Abbonamento (mai un punto d'acquisto). */
export function hasManageableSubscription(profile: SubscriptionFields | null | undefined): boolean {
  const plan = normalizedPlan(profile?.payment_plan);
  return plan === 'pro' || plan === 'subscription';
}

/** Assistenza WhatsApp riservata agli utenti Pro (stesso numero di components/pro-subscription-status.tsx del sito). */
export const PRO_SUPPORT_WHATSAPP_URL = 'https://wa.me/393514206353';

// ---------------------------------------------------------------------------
// Follower e lingue del creator
// ---------------------------------------------------------------------------

export interface CreatorSocialAccount {
  /** Piattaforma in minuscolo (instagram, tiktok, …; anche quelle che l'app non mostra, es. reddit) */
  platform: string;
  username: string;
  /** null se non indicato */
  follower_count: number | null;
}

export interface CreatorSocialProfile {
  accounts: CreatorSocialAccount[];
  /** Codici ISO 639-1, la prima è la madrelingua */
  languages: string[];
}

/** Account da salvare: senza follower_count il server conserva il valore già salvato. */
export interface CreatorSocialAccountInput {
  platform: string;
  username: string;
  follower_count?: number;
}

function toFollowerCount(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

// ---------------------------------------------------------------------------
// Utenti "solo link": percorso del sito → schermata nativa
// ---------------------------------------------------------------------------

/**
 * Destinazione di link_only_path:
 * - property / profile / hostProperties → schermata nativa (PropertyDetail, UserProfile,
 *   AccountLinkHostProperties)
 * - service → servizio jolly (/services/<id>): per ora nessuna schermata nativa pubblica,
 *   si apre nel browser in-app (url)
 * - shareLink → link breve /r, /j, /c da risolvere con resolveShareLink
 * - invalid → link disattivato o inesistente
 * - web → percorso sconosciuto: browser in-app (url)
 */
export type LinkOnlyTarget =
  | { kind: 'property'; propertyId: string; refSlug?: string }
  | { kind: 'profile'; userId: string }
  | { kind: 'hostProperties'; hostId: string; refSlug?: string }
  | { kind: 'service'; serviceId: string; packageId?: string; jref?: string; url: string }
  | { kind: 'shareLink'; path: string }
  | { kind: 'invalid' }
  | { kind: 'web'; url: string };

/** Id e slug accettati nei percorsi (stessa regola di safeId in push.service). */
const LINK_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const LINK_SLUG_RE = /^[A-Za-z0-9_-]{1,128}$/;

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch (_) {
    return null;
  }
}

function linkId(value: string | undefined, re: RegExp = LINK_ID_RE): string | null {
  if (!value) return null;
  const decoded = safeDecode(value);
  return decoded && re.test(decoded) ? decoded : null;
}

/** Divide un path interno in pathname e parametri della query (senza URLSearchParams: in RN è incompleto). */
function splitInternalPath(path: string): { pathname: string; query: Record<string, string> } {
  const hashIndex = path.indexOf('#');
  const noHash = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const qIndex = noHash.indexOf('?');
  const pathname = (qIndex === -1 ? noHash : noHash.slice(0, qIndex)) || '/';
  const query: Record<string, string> = {};
  if (qIndex !== -1) {
    for (const part of noHash.slice(qIndex + 1).split('&')) {
      if (!part) continue;
      const eq = part.indexOf('=');
      const key = safeDecode((eq === -1 ? part : part.slice(0, eq)).replace(/\+/g, ' '));
      const value = safeDecode((eq === -1 ? '' : part.slice(eq + 1)).replace(/\+/g, ' '));
      if (key && value !== null && !(key in query)) query[key] = value;
    }
  }
  return { pathname, query };
}

function websiteUrl(path: string): string {
  return `${config.website.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Percorso interno del sito (es. "/properties/<id>?ref_slug=…") → destinazione.
 * Riconosce /properties/<id>, /profile/<id>, /share/<hostId>, /services/<id> e i link brevi
 * /r|/j|/c/<slug>; tutto il resto (anche /book/…, che sul sito non esiste) → 'web'.
 */
export function parseLinkOnlyPath(path: string): LinkOnlyTarget {
  const raw = String(path ?? '').trim();
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('://')) {
    return { kind: 'web', url: websiteUrl('/') };
  }
  const { pathname, query } = splitInternalPath(raw);
  const segments = pathname.split('/').filter(Boolean);
  if (pathname === '/' && query.ref === 'invalid') return { kind: 'invalid' };
  if (segments.length === 2) {
    const [section, rawId] = segments;
    const refSlug = linkId(query.ref_slug, LINK_SLUG_RE) ?? undefined;
    switch (section) {
      case 'properties': {
        const propertyId = linkId(rawId);
        if (!propertyId) break;
        // Link dell'host con prezzi personalizzati firmati (?sig= con price_per_night / extras,
        // app/r/[slug]/route.ts): la scheda e la richiesta native mostrerebbero il prezzo standard
        // senza i costi del link, quindi finché non sono supportati resta la pagina del sito
        if (query.sig) return { kind: 'web', url: websiteUrl(raw) };
        return { kind: 'property', propertyId, ...(refSlug ? { refSlug } : {}) };
      }
      case 'profile': {
        const userId = linkId(rawId);
        if (userId) return { kind: 'profile', userId };
        break;
      }
      case 'share': {
        const hostId = linkId(rawId);
        if (hostId) return { kind: 'hostProperties', hostId, ...(refSlug ? { refSlug } : {}) };
        break;
      }
      case 'services': {
        const serviceId = linkId(rawId);
        if (serviceId) {
          const packageId = linkId(query.pkg) ?? undefined;
          const jref = linkId(query.jref, LINK_SLUG_RE) ?? undefined;
          return {
            kind: 'service',
            serviceId,
            ...(packageId ? { packageId } : {}),
            ...(jref ? { jref } : {}),
            url: websiteUrl(raw),
          };
        }
        break;
      }
      case 'r':
      case 'j':
      case 'c': {
        const slug = linkId(rawId, LINK_SLUG_RE);
        if (slug) return { kind: 'shareLink', path: `/${section}/${encodeURIComponent(slug)}` };
        break;
      }
      default:
        break;
    }
  }
  return { kind: 'web', url: websiteUrl(raw) };
}

/** URL assoluto del sito → path interno ("/…"), null se è di un altro dominio. */
function sitePathFromUrl(url: string): string | null {
  const match = /^https?:\/\/([^/?#]+)(.*)$/i.exec(String(url ?? '').trim());
  if (!match) return null;
  const host = match[1].toLowerCase();
  const baseHost = (/^https?:\/\/([^/?#]+)/i.exec(config.website.baseUrl)?.[1] ?? '').toLowerCase();
  if (host !== baseHost && !/(^|\.)nomadiqe\.com$/.test(host)) return null;
  const rest = match[2] || '/';
  return rest.startsWith('/') ? rest : `/${rest}`;
}

/** Timeout della risoluzione di un link breve (/r, /j, /c). */
const SHARE_LINK_TIMEOUT_MS = 8000;

/**
 * Risolve un link breve del sito (/r/<slug>, /j/<slug>, /c/<slug>: route pubbliche con redirect
 * 302) seguendo il redirect e leggendo l'URL finale. Come aprire il link nel browser, il sito
 * registra il click. Un solo salto: un secondo link breve, un errore o un URL finale non
 * riconosciuto → 'web' (browser in-app). Redirect alla home con ?ref=invalid → 'invalid'.
 */
export async function resolveShareLink(
  shortPath: string,
  timeoutMs: number = SHARE_LINK_TIMEOUT_MS
): Promise<LinkOnlyTarget> {
  const startUrl = websiteUrl(shortPath);
  const fallback: LinkOnlyTarget = { kind: 'web', url: startUrl };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let finalUrl = '';
  try {
    const res = await fetch(startUrl, {
      method: 'GET',
      // fetch di React Native segue già i redirect (comportamento predefinito)
      headers: { Accept: 'text/html' },
      signal: controller.signal,
    });
    finalUrl = res.url || '';
  } catch (err) {
    console.warn('[link-only] risoluzione link breve non riuscita:', (err as Error)?.message);
    return fallback;
  } finally {
    clearTimeout(timer);
  }
  const sitePath = finalUrl ? sitePathFromUrl(finalUrl) : null;
  if (!sitePath) return fallback;
  const { pathname, query } = splitInternalPath(sitePath);
  if (pathname === '/') return query.ref === 'invalid' ? { kind: 'invalid' } : fallback;
  const target = parseLinkOnlyPath(sitePath);
  return target.kind === 'shareLink' ? fallback : target;
}

/** Errore dell'eliminazione: il messaggio tecnico resta nei log, non in UI. */
export class AccountDeletionError extends Error {
  constructor(message: string, readonly original?: unknown) {
    super(message);
    this.name = 'AccountDeletionError';
  }
}

// ---------------------------------------------------------------------------
// /api/payment-plan/*: 403 web_only (SPEC §8.2, P10)
// ---------------------------------------------------------------------------

/**
 * true se il sito risponde 403 con codice `web_only` (piano digitale gestibile solo dal sito).
 * Il codice arriva nell'envelope { error: { code, message } } (SPEC §0.2.9) oppure, nelle
 * route più vecchie, come { code } di primo livello (ApiError.code).
 */
export function isPlanWebOnlyError(err: unknown): boolean {
  if (!isApiError(err) || err.status !== 403) return false;
  if (err.code === 'web_only') return true;
  const data = err.data;
  if (!data || typeof data !== 'object') return false;
  const envelope = (data as { error?: unknown }).error;
  return (
    !!envelope &&
    typeof envelope === 'object' &&
    (envelope as { code?: unknown }).code === 'web_only'
  );
}

/**
 * Chiamata a /api/payment-plan/*: un 403 web_only diventa ApiError(403, 'Gestisci il piano dal
 * sito.', 'web_only'), senza link né URL (App Store 3.1.1 / 3.1.3(b)). Gli altri errori passano
 * invariati.
 */
async function withPlanWebOnly<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (isPlanWebOnlyError(err)) {
      throw new ApiError(403, legalTexts.it.planManagedOnWeb, 'web_only', isApiError(err) ? err.data : undefined);
    }
    throw err;
  }
}

export class AccountService {
  /** Stato dell'Account Pro (GET /api/payment-plan/pro). 403 web_only → ApiError 'web_only'. */
  static async getProSubscription(): Promise<ProSubscriptionState> {
    const res = await withPlanWebOnly(() => apiGet<ProSubscriptionState | null>('/api/payment-plan/pro'));
    return normalizeProState(res);
  }

  /**
   * Disdetta dell'Account Pro (POST /api/payment-plan/pro): non si rinnova e resta attivo fino
   * a fine periodo già pagato, nessun rimborso parziale. Lancia ApiError (400 se non c'è un
   * Account Pro con abbonamento, 403 'web_only' se il sito lo gestisce solo dal web, 503/500 se
   * Stripe non risponde).
   */
  static async cancelProSubscription(): Promise<ProSubscriptionState> {
    const res = await withPlanWebOnly(() => apiPost<ProSubscriptionState | null>('/api/payment-plan/pro'));
    return normalizeProState(res);
  }

  /** mailto: per chiedere all'assistenza la disdetta del piano (annuale: il sito non ha un'API). */
  static supportSubscriptionMailto(username?: string | null, kind: SubscriptionKind = 'annual'): string {
    const subject = kind === 'annual' ? 'Richiesta disdetta piano annuale' : 'Assistenza abbonamento';
    const who = username ? ` (@${username})` : '';
    const body =
      kind === 'annual'
        ? `Ciao, vorrei disdire il piano annuale del mio account Nomadiqe${who}, così che non venga rinnovato.`
        : `Ciao, ho bisogno di aiuto con l'abbonamento del mio account Nomadiqe${who}.`;
    return `mailto:${ACCOUNT_SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  /**
   * Follower per social e lingue del creator (GET /api/onboarding/creator/state).
   * Restituisce TUTTI gli account salvati (anche le piattaforme che l'app non mostra).
   */
  static async getCreatorSocialProfile(): Promise<CreatorSocialProfile> {
    const res = await apiGet<{
      socialAccounts?: unknown;
      onboarding?: { content_languages?: unknown } | null;
    } | null>('/api/onboarding/creator/state');
    const rows = Array.isArray(res?.socialAccounts) ? (res?.socialAccounts as unknown[]) : [];
    const accounts: CreatorSocialAccount[] = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const r = row as { platform?: unknown; username?: unknown; follower_count?: unknown };
      const platform = String(r.platform ?? '').trim().toLowerCase();
      const username = String(r.username ?? '').trim();
      if (!platform || !username || accounts.some((a) => a.platform === platform)) continue;
      accounts.push({ platform, username, follower_count: toFollowerCount(r.follower_count) });
    }
    return { accounts, languages: normalizeLanguageCodes(res?.onboarding?.content_languages) };
  }

  /**
   * Salva follower e lingue in un'unica chiamata (POST /api/onboarding/creator/state:
   * il server valida account e lingue prima di qualsiasi scrittura).
   * `accounts` SOSTITUISCE tutti gli account social: includere anche quelli non modificati.
   * contentLanguagesSaved === false → follower salvati ma lingue no (migration 195 del sito assente).
   */
  static async saveCreatorSocialProfile(input: {
    accounts: CreatorSocialAccountInput[];
    languages: string[];
  }): Promise<{ contentLanguagesSaved?: boolean }> {
    const socialAccounts = input.accounts
      .map((a) => ({
        platform: a.platform.trim().toLowerCase(),
        username: a.username.trim(),
        ...(Number.isSafeInteger(a.follower_count) && (a.follower_count as number) >= 0
          ? { follower_count: a.follower_count }
          : {}),
      }))
      .filter((a) => a.platform && a.username);
    const res = await apiPost<{ success?: boolean; contentLanguagesSaved?: boolean } | null>(
      '/api/onboarding/creator/state',
      {
        onboarding: { content_languages: normalizeLanguageCodes(input.languages) },
        socialAccounts,
      }
    );
    return typeof res?.contentLanguagesSaved === 'boolean' ? { contentLanguagesSaved: res.contentLanguagesSaved } : {};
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

/** Risposta di /api/payment-plan/pro → stato tipizzato (campi sconosciuti scartati). */
function normalizeProState(res: Partial<ProSubscriptionState> | null | undefined): ProSubscriptionState {
  const expires = typeof res?.expiresAt === 'string' && res.expiresAt.trim() ? res.expiresAt : null;
  return {
    active: res?.active === true,
    ...(res?.admin === true ? { admin: true } : {}),
    ...(res?.granted === true ? { granted: true } : {}),
    expiresAt: expires,
    cancelAtPeriodEnd: res?.cancelAtPeriodEnd === true,
  };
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
