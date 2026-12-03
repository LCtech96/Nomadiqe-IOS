/**
 * Pagamenti in uscita (Stripe Connect) nell'app (SPEC §0.6 "Connect onboarding", §11 P4).
 *
 *   GET  /api/stripe/connect-status[?fresh=1]
 *        → { ready, missing, country, chargesEnabled, payoutsEnabled, detailsSubmitted,
 *            approvalRequired, approvalStatus, hasAccount, onboardingComplete, eligible, role,
 *            allowedCountries, defaultCountry }
 *   POST /api/stripe/create-connect-account { country?, appReturnUrl? } → { url }
 *        appReturnUrl = buildAppReturnUrl('payouts/return') (exp://…/--/payouts/return in Expo Go,
 *        nomadiqe://payouts/return nelle build): il sito lo valida e lo firma; Stripe torna su
 *        /stripe/return o /stripe/refresh, che rimandano all'app con status=success|refresh.
 *   Foglio: openPayoutsOnboarding (checkoutSheet, P0) = openAuthSessionAsync con sessione effimera.
 *
 * Nessun acquisto in-app: è l'incasso dei pagamenti dei clienti per servizi fisici.
 */

import { apiGet, apiPost, isApiError } from './api';
import { getAppConfig } from './appConfig.service';
import { buildAppReturnUrl, isExpoGo, openPayoutsOnboarding } from './payments/checkoutSheet';

export type PayoutMissing = 'approval' | 'account' | 'details' | 'charges' | 'payouts';

export type PayoutApprovalStatus = 'approved' | 'pending' | 'rejected' | 'not_requested';

export interface ConnectStatus {
  ready: boolean;
  missing: PayoutMissing[];
  country: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  approvalRequired: boolean;
  approvalStatus: PayoutApprovalStatus;
  /** Account Stripe collegato (anche se l'onboarding non è finito). */
  hasAccount: boolean;
  /** Flag storico del profilo (stripe_onboarding_complete). */
  onboardingComplete: boolean;
  /** Il ruolo può collegare un nuovo account in questa fase (host, jolly). */
  eligible: boolean;
  role: string | null;
  allowedCountries: string[];
  defaultCountry: string;
}

/** Stesso formato di PayoutStatus di jollyServices.service (usato da HostBookingsScreen). */
export interface LegacyPayoutStatus {
  hasAccount: boolean;
  onboardingComplete: boolean;
}

export type PayoutsOnboardingOutcome = 'success' | 'refresh' | 'dismissed';

export interface PayoutsOnboardingResult {
  outcome: PayoutsOnboardingOutcome;
  /** Stato riletto dal sito dopo la chiusura del foglio (null se la lettura è fallita). */
  status: ConnectStatus | null;
}

const MISSING_VALUES: readonly PayoutMissing[] = ['approval', 'account', 'details', 'charges', 'payouts'];
const APPROVAL_VALUES: readonly PayoutApprovalStatus[] = ['approved', 'pending', 'rejected', 'not_requested'];
const COUNTRY_RE = /^[A-Z]{2}$/;
const FALLBACK_COUNTRIES = ['IT', 'ES', 'FR', 'DE', 'PT', 'GR', 'HR', 'AT', 'NL', 'BE', 'IE', 'MT', 'CY', 'SI', 'LU'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Normalizza la risposta di connect-status (campi mancanti → valori prudenti). */
export function normalizeConnectStatus(raw: unknown): ConnectStatus {
  const r = isRecord(raw) ? raw : {};
  const missing = Array.isArray(r.missing)
    ? r.missing.filter((m): m is PayoutMissing => typeof m === 'string' && (MISSING_VALUES as readonly string[]).includes(m))
    : [];
  const approvalStatus =
    typeof r.approvalStatus === 'string' && (APPROVAL_VALUES as readonly string[]).includes(r.approvalStatus)
      ? (r.approvalStatus as PayoutApprovalStatus)
      : 'not_requested';
  const allowed = Array.isArray(r.allowedCountries)
    ? r.allowedCountries.filter((c): c is string => typeof c === 'string' && COUNTRY_RE.test(c))
    : [];
  const defaultCountry =
    typeof r.defaultCountry === 'string' && COUNTRY_RE.test(r.defaultCountry) ? r.defaultCountry : 'IT';
  return {
    ready: r.ready === true,
    missing,
    country: typeof r.country === 'string' && COUNTRY_RE.test(r.country) ? r.country : null,
    chargesEnabled: r.chargesEnabled === true,
    payoutsEnabled: r.payoutsEnabled === true,
    detailsSubmitted: r.detailsSubmitted === true,
    approvalRequired: r.approvalRequired !== false,
    approvalStatus,
    hasAccount: r.hasAccount === true,
    onboardingComplete: r.onboardingComplete === true,
    eligible: r.eligible === true,
    role: typeof r.role === 'string' ? r.role : null,
    allowedCountries: allowed.length > 0 ? allowed : FALLBACK_COUNTRIES,
    defaultCountry,
  };
}

/** Stato nel formato della vecchia card (hasAccount / onboardingComplete). */
export function toLegacyPayoutStatus(status: ConnectStatus): LegacyPayoutStatus {
  return {
    hasAccount: status.hasAccount,
    onboardingComplete: status.onboardingComplete || (status.hasAccount && status.detailsSubmitted && status.chargesEnabled),
  };
}

/** Codice d'errore del sito: `code` in cima (formato storico) o dentro `error` (busta nuova). */
export function payoutsErrorCode(err: unknown): string | null {
  if (!isApiError(err)) return null;
  if (err.code) return err.code;
  const data = err.data;
  if (isRecord(data) && isRecord(data.error) && typeof data.error.code === 'string') return data.error.code;
  return null;
}

export async function getConnectStatus(opts: { fresh?: boolean } = {}): Promise<ConnectStatus> {
  const raw = await apiGet<unknown>('/api/stripe/connect-status', opts.fresh ? { fresh: 1 } : undefined);
  return normalizeConnectStatus(raw);
}

/**
 * appReturnUrl da mandare al sito: il deep link 'payouts/return'. In Expo Go solo se il sito
 * ammette exp:// (payments.allow_expo_go_return), altrimenti nessuno (pagina /stripe/return?embed=app).
 */
export async function preparePayoutsReturnUrl(): Promise<string | undefined> {
  if (isExpoGo()) {
    try {
      const config = await getAppConfig();
      if (!config.allowExpoGoReturn) return undefined;
    } catch {
      return undefined;
    }
  }
  return buildAppReturnUrl('payouts/return');
}

/** Link di onboarding Stripe (lancia ApiError: 409 payout_not_ready, 403 forbidden, 503 piattaforma…). */
export async function createPayoutsOnboardingLink(opts: { country?: string | null } = {}): Promise<string> {
  const body: { country?: string; appReturnUrl?: string } = {};
  const country = typeof opts.country === 'string' ? opts.country.trim().toUpperCase() : '';
  if (COUNTRY_RE.test(country)) body.country = country;
  const appReturnUrl = await preparePayoutsReturnUrl();
  if (appReturnUrl) body.appReturnUrl = appReturnUrl;
  const res = await apiPost<{ url?: unknown } | null>('/api/stripe/create-connect-account', body);
  const url = res && typeof res.url === 'string' ? res.url : '';
  if (!/^https:\/\//i.test(url)) throw new Error('Link di configurazione non disponibile');
  return url;
}

/**
 * Onboarding completo: crea il link, apre il foglio, e se Stripe torna con status=refresh (link
 * scaduto) ricrea il link e riapre il foglio una volta (la pagina /stripe/refresh non crea mai link).
 * Alla fine rilegge GET /api/stripe/connect-status?fresh=1 (sincronizzato con Stripe).
 */
export async function runPayoutsOnboarding(
  opts: { country?: string | null; maxRefreshRetries?: number } = {}
): Promise<PayoutsOnboardingResult> {
  const maxRetries = Math.max(0, opts.maxRefreshRetries ?? 1);
  let retries = 0;
  let outcome: PayoutsOnboardingOutcome = 'dismissed';
  for (;;) {
    const url = await createPayoutsOnboardingLink({ country: opts.country });
    const ret = await openPayoutsOnboarding(url);
    if (ret === 'refresh' && retries < maxRetries) {
      retries += 1;
      continue;
    }
    outcome = ret === 'success' ? 'success' : ret === 'refresh' ? 'refresh' : 'dismissed';
    break;
  }
  let status: ConnectStatus | null = null;
  try {
    status = await getConnectStatus({ fresh: true });
  } catch {
    status = null;
  }
  return { outcome, status };
}

export const PayoutsService = {
  getConnectStatus,
  createPayoutsOnboardingLink,
  runPayoutsOnboarding,
  preparePayoutsReturnUrl,
  normalizeConnectStatus,
  toLegacyPayoutStatus,
  payoutsErrorCode,
};

export default PayoutsService;
