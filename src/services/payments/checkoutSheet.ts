/**
 * Pagamenti "reali" nell'app (soggiorni, commissioni host, quota + cauzione delle collaborazioni,
 * ordini di servizi jolly): Stripe Checkout ospitata, aperta in un foglio del browser in-app
 * (expo-web-browser), allo stesso prezzo del sito. SPEC §0.6 (iOS), §0.7.
 *
 * Funziona in Expo Go (nessun modulo nativo nuovo; il ritorno è exp://u.expo.dev/…/--/pay/return)
 * e nelle build EAS (nomadiqe://pay/return).
 *
 * Uso tipico (pacchetti P3/P5/P7):
 *   const launch = await prepareCheckout();                      // modalità + appReturnUrl
 *   const { url } = await apiPost<{ url: string }>('/api/…/checkout', { appReturnUrl: launch.appReturnUrl });
 *   const res = await openCheckout({ url, kind: 'stay', id: bookingId, isDone, ...launch });
 *   // res.outcome: 'success' | 'cancel' | 'dismissed' | 'pending'; res.status: stato di /api/pay/sync
 *
 * Modalità (payments.app_browser_mode da GET /api/app-config):
 *  - 'auth_session' (default): la creazione della Checkout manda appReturnUrl = buildAppReturnUrl();
 *    il foglio è WebBrowser.openAuthSessionAsync(url, appReturnUrl, { preferEphemeralSession: true })
 *    e si chiude da solo al redirect; lo stato arriva da parseReturnStatus.
 *  - 'browser': nessun appReturnUrl (la Checkout torna a /pay/result?embed=app);
 *    WebBrowser.openBrowserAsync(url) e l'esito si calcola alla chiusura del foglio.
 *  In Expo Go con payments.allow_expo_go_return = false si usa 'browser' (il sito rifiuterebbe exp://).
 *
 * In entrambe le modalità, dopo la chiusura: POST /api/pay/sync { kind, id } e, se serve, poll di
 * isDone() ogni 2 s per al massimo 20 s. L'esito vero lo decide sempre il server.
 */

import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import { makeRedirectUri } from 'expo-auth-session';

import { apiPost } from '../api';
import { getAppConfig, type AppBrowserMode } from '../appConfig.service';

/** Tipo di oggetto pagabile: 1:1 con gli nq_kind del sito (SPEC §0.6). */
export type PayKind = 'stay' | 'stay_due' | 'collab' | 'service' | 'plan' | 'featured';

export const PAY_KINDS: readonly PayKind[] = ['stay', 'stay_due', 'collab', 'service', 'plan', 'featured'];

/** `status` della return URL (refresh solo per il ritorno dall'onboarding Connect). */
export type ReturnStatus = 'success' | 'cancel' | 'refresh';

/** Percorsi di ritorno ammessi dal sito (isAllowedReturnUrl). */
export type AppReturnPath = 'pay/return' | 'payouts/return';

/** Risposta di POST /api/pay/sync (SPEC §0.5 syncCheckoutSession). */
export type PaySyncStatus = 'paid' | 'unpaid' | 'expired' | 'unknown';

/** Esito di openCheckout (SPEC §0.6). */
export type CheckoutOutcome = 'success' | 'cancel' | 'dismissed' | 'pending';

export type { AppBrowserMode };

/** Modalità di apertura e return URL da usare sia nella creazione della Checkout sia in openCheckout. */
export interface CheckoutLaunch {
  mode: AppBrowserMode;
  /** Da mandare come `appReturnUrl` alla route che crea la Checkout (assente in modalità 'browser'). */
  appReturnUrl?: string;
}

export interface OpenCheckoutOptions {
  /** URL della Checkout Stripe restituito dal sito (solo https). */
  url: string;
  kind: PayKind;
  /** id della riga pagabile (prenotazione, commissione, collaborazione, ordine…). */
  id: string;
  /** true quando la riga risulta pagata (es. rilettura dal sito). Facoltativo ma consigliato. */
  isDone?: () => Promise<boolean>;
  /** Modalità usata per creare la Checkout (prepareCheckout). Default: dalla configurazione. */
  mode?: AppBrowserMode;
  /** appReturnUrl mandato alla creazione della Checkout. Default: buildAppReturnUrl('pay/return'). */
  appReturnUrl?: string;
}

export interface OpenCheckoutResult {
  outcome: CheckoutOutcome;
  /** Stato secondo il server (POST /api/pay/sync; 'paid' anche se confermato da isDone). */
  status: PaySyncStatus;
  /** `status` letto dalla return URL (null se il foglio è stato chiuso senza redirect). */
  returnStatus: ReturnStatus | null;
}

export type CheckoutSheetErrorCode = 'invalid_url' | 'already_open' | 'open_failed';

/** Errore di apertura del foglio di pagamento (messaggio in italiano, mostrabile all'utente). */
export class CheckoutSheetError extends Error {
  readonly code: CheckoutSheetErrorCode;

  constructor(code: CheckoutSheetErrorCode, message: string) {
    super(message);
    this.name = 'CheckoutSheetError';
    this.code = code;
  }
}

export const APP_SCHEME = 'nomadiqe';

const POLL_INTERVAL_MS = 2_000;
const POLL_TIMEOUT_MS = 20_000;
const SYNC_TIMEOUT_MS = 15_000;

export function isPayKind(value: unknown): value is PayKind {
  return typeof value === 'string' && (PAY_KINDS as readonly string[]).includes(value);
}

/** true dentro Expo Go (dove i link di ritorno sono exp://…). */
export function isExpoGo(): boolean {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

/**
 * Deep link di ritorno dell'app (SPEC §0.6).
 *  - Expo Go: AuthSession.makeRedirectUri({ scheme: 'nomadiqe', path }) → exp://<host>/…/--/<path>
 *  - build EAS (anche development client): esattamente nomadiqe://<path>, l'unica forma che il
 *    sito accetta per lo schema dell'app.
 */
export function buildAppReturnUrl(path: AppReturnPath = 'pay/return'): string {
  if (isExpoGo()) {
    try {
      return makeRedirectUri({ scheme: APP_SCHEME, path });
    } catch {
      // ricade sullo schema dell'app
    }
  }
  return `${APP_SCHEME}://${path}`;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

/**
 * Legge `status` dalla query di un URL di ritorno, in modo tollerante (SPEC §0.6): gli URL di
 * Expo Go hanno già altri parametri (?channel-name=…), quindi si cerca `status` in qualunque
 * punto della query. Niente URL/URLSearchParams (incompleti in React Native con schemi custom).
 */
export function parseReturnStatus(url: string | null | undefined): ReturnStatus | null {
  if (typeof url !== 'string' || !url) return null;
  const q = url.indexOf('?');
  if (q < 0) return null;
  let query = url.slice(q + 1);
  const hash = query.indexOf('#');
  if (hash >= 0) query = query.slice(0, hash);
  let found: ReturnStatus | null = null;
  for (const part of query.split(/[?&]/)) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = safeDecode(eq >= 0 ? part.slice(0, eq) : part).trim();
    if (key !== 'status') continue;
    const value = safeDecode(eq >= 0 ? part.slice(eq + 1) : '').trim().toLowerCase();
    if (value === 'success' || value === 'cancel' || value === 'refresh') found = value;
  }
  return found;
}

/**
 * Modalità e return URL per la prossima Checkout. Da chiamare PRIMA della route che crea la
 * Checkout, passando `appReturnUrl` nel body, e poi passare lo stesso oggetto a openCheckout.
 */
export async function prepareCheckout(): Promise<CheckoutLaunch> {
  const config = await getAppConfig();
  let mode: AppBrowserMode = config.appBrowserMode;
  if (mode === 'auth_session' && isExpoGo() && !config.allowExpoGoReturn) mode = 'browser';
  if (mode === 'browser') return { mode };
  return { mode, appReturnUrl: buildAppReturnUrl('pay/return') };
}

/** Normalizza lo stato restituito da /api/pay/sync. */
function asSyncStatus(value: unknown): PaySyncStatus {
  return value === 'paid' || value === 'unpaid' || value === 'expired' ? value : 'unknown';
}

/**
 * POST /api/pay/sync { kind, id } → stato del pagamento secondo Stripe/server.
 * Non lancia mai: errori di rete, 403, 429… → 'unknown' (il webhook aggiornerà comunque la riga).
 */
export async function syncPayment(kind: PayKind, id: string): Promise<PaySyncStatus> {
  try {
    const res = await apiPost<{ status?: unknown } | null>('/api/pay/sync', { kind, id }, { timeoutMs: SYNC_TIMEOUT_MS });
    return asSyncStatus(res?.status);
  } catch {
    return 'unknown';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function safeIsDone(isDone: () => Promise<boolean>): Promise<boolean> {
  try {
    return (await isDone()) === true;
  } catch {
    return false;
  }
}

/** Poll di isDone() ogni 2 s per al massimo 20 s. */
async function pollUntilDone(isDone: () => Promise<boolean>): Promise<boolean> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  for (;;) {
    if (await safeIsDone(isDone)) return true;
    if (Date.now() + POLL_INTERVAL_MS > deadline) return false;
    await sleep(POLL_INTERVAL_MS);
  }
}

/**
 * Apre `url` in un foglio di autenticazione che si chiude da solo quando il browser raggiunge
 * `returnUrl` (stesso schema). Usato da openCheckout e utilizzabile per l'onboarding Connect
 * (P4: openPayoutsOnboarding). Sessione effimera: nessun cookie Safari condiviso e nessun avviso
 * "vuole usare stripe.com per accedere".
 */
export async function openReturnSheet(
  url: string,
  returnUrl: string
): Promise<{ returnStatus: ReturnStatus | null; redirected: boolean }> {
  const result = await WebBrowser.openAuthSessionAsync(url, returnUrl, { preferEphemeralSession: true });
  if (result.type === 'success' && 'url' in result) {
    return { returnStatus: parseReturnStatus(result.url), redirected: true };
  }
  return { returnStatus: null, redirected: false };
}

/**
 * Onboarding Stripe Connect (SPEC §0.6, P4): apre il link di onboarding e restituisce lo stato
 * del ritorno ('success', 'refresh' = link scaduto da ricreare, null = foglio chiuso). Il chiamante
 * poi legge GET /api/stripe/connect-status.
 */
export async function openPayoutsOnboarding(url: string): Promise<ReturnStatus | null> {
  if (!/^https:\/\//i.test(url)) {
    throw new CheckoutSheetError('invalid_url', 'Link di configurazione dei pagamenti non valido.');
  }
  try {
    const { returnStatus } = await openReturnSheet(url, buildAppReturnUrl('payouts/return'));
    return returnStatus;
  } catch {
    throw new CheckoutSheetError('open_failed', 'Impossibile aprire la configurazione dei pagamenti.');
  }
}

let checkoutInProgress = false;

/**
 * Apre la Checkout Stripe nel foglio in-app, poi verifica il pagamento con il server.
 *
 * Esiti:
 *  - 'success'   pagamento confermato (sync 'paid' oppure isDone() true)
 *  - 'cancel'    l'utente ha annullato dalla Checkout (status=cancel) e il server non lo vede pagato
 *  - 'pending'   Stripe è tornata con status=success ma il server non lo conferma ancora
 *                (il webhook arriverà: mostrare "Pagamento in verifica")
 *  - 'dismissed' foglio chiuso senza completare il pagamento
 * Lancia CheckoutSheetError solo se il foglio non si può aprire (URL non valido, altro
 * pagamento già aperto, errore del browser).
 */
export async function openCheckout(opts: OpenCheckoutOptions): Promise<OpenCheckoutResult> {
  if (typeof opts.url !== 'string' || !/^https:\/\//i.test(opts.url)) {
    throw new CheckoutSheetError('invalid_url', 'Link di pagamento non valido.');
  }
  if (checkoutInProgress) {
    throw new CheckoutSheetError('already_open', 'C’è già un pagamento aperto.');
  }
  checkoutInProgress = true;
  try {
    const mode: AppBrowserMode = opts.mode ?? (await prepareCheckout()).mode;

    // 1. Foglio del browser
    let returnStatus: ReturnStatus | null = null;
    try {
      if (mode === 'auth_session') {
        const returnUrl = opts.appReturnUrl || buildAppReturnUrl('pay/return');
        returnStatus = (await openReturnSheet(opts.url, returnUrl)).returnStatus;
      } else {
        await WebBrowser.openBrowserAsync(opts.url, {
          presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
        });
      }
    } catch {
      throw new CheckoutSheetError('open_failed', 'Impossibile aprire la pagina di pagamento.');
    }

    // 2. Verifica lato server (stesso codice di webhook e /api/pay/return)
    const status = await syncPayment(opts.kind, opts.id);
    if (status === 'paid') return { outcome: 'success', status, returnStatus };

    // 3. Annullato dalla Checkout (o ritorno Connect): nessuna attesa
    if (returnStatus === 'cancel' || returnStatus === 'refresh') {
      return { outcome: 'cancel', status, returnStatus };
    }

    // 4. Stripe dice "pagato" ma il server non lo vede ancora, oppure foglio chiuso senza che il
    //    server abbia potuto verificare: si attende la riga (webhook) fino a 20 s
    const shouldPoll = returnStatus === 'success' || status === 'unknown';
    if (opts.isDone && shouldPoll && (await pollUntilDone(opts.isDone))) {
      return { outcome: 'success', status: 'paid', returnStatus };
    }

    if (returnStatus === 'success') return { outcome: 'pending', status, returnStatus };
    return { outcome: 'dismissed', status, returnStatus };
  } finally {
    checkoutInProgress = false;
  }
}

export const CheckoutSheet = {
  buildAppReturnUrl,
  parseReturnStatus,
  prepareCheckout,
  openCheckout,
  openReturnSheet,
  openPayoutsOnboarding,
  syncPayment,
  isExpoGo,
};

export default CheckoutSheet;
