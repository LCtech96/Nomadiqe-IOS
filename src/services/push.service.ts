/**
 * Push Service - notifiche push con Expo (expo-notifications)
 *
 * Flusso:
 *  - configurePushNotifications() all'avvio (App.tsx, fuori dai componenti): banner anche con
 *    l'app in primo piano, canale Android, cancellazione del token prima di ogni logout.
 *  - usePushNotifications() in RootNavigator: dopo il login (profilo pronto, app principale
 *    montata) chiede il permesso UNA sola volta, ottiene l'Expo push token (projectId da
 *    expo-constants → extra.eas.projectId) e lo registra sul sito:
 *      POST   /api/notifications/expo-token { token, platform: 'ios'|'android' } → { ok: true }
 *      DELETE /api/notifications/expo-token { token }                            → { ok: true }
 *    Al tocco di una notifica (data { url } oppure { type, related_id }) apre la schermata
 *    nativa collegata (resolvePushTarget + openAppTarget, usati anche dalla campanella):
 *    messaggi → conversazione, prenotazione → BookingDetail, collaborazione → dettaglio nativo
 *    (id da /collaborations/<id>) o lista "Le mie collaborazioni", /dashboard/* → Dashboard,
 *    prenotazioni host, struttura o dashboard jolly, post, profili, strutture, pannello admin,
 *    KOL&BED, Pagamenti (/profile?stripe=setup). I percorsi del sito senza schermata nativa
 *    (es. /communities) aprono la campanella, mai il sito; il browser in-app solo per legali/FAQ.
 *    Programma ricavi (SPEC §5.4, §6.5, P11 PR-2): /bookings/<id>[/pay] → BookingDetail (con
 *    `open` pay / review=1 / stayCheck=1), /dashboard/host/commissions → AccountHostDues,
 *    /collaborations/<id>?pay=1 → CollabPayment, /collaborations/<id>/delivery[/review] →
 *    CollabDelivery / CollabDeliveryReview, /admin-panel/revenue?section=… → schermate admin
 *    "Ricavi" native. Utenti "solo link": le notifiche aprono solo le schermate di LinkOnlyStack
 *    (openLinkOnlyTarget), mai Main.
 *  - Logout: il token viene cancellato dal server PRIMA che la sessione sia revocata
 *    (installSignOutHook): dopo supabase.auth.signOut() il Bearer non è più valido e la
 *    DELETE fallirebbe, lasciando arrivare sul telefono le notifiche dell'account uscito.
 *
 * Solo dispositivo fisico (expo-device): sul simulatore e sul web non si fa nulla.
 * Finché la migration non è applicata in produzione le route rispondono 503
 * { code: 'not_enabled' }: si scrive solo un log, mai un errore a schermo né un crash.
 * La scelta "Attiva notifiche" (NotificationsScreen) è salvata per utente in AsyncStorage.
 */

import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import * as WebBrowser from 'expo-web-browser';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { CommonActions, type NavigationAction } from '@react-navigation/native';

import { config } from '../constants/config';
import type { FeatureAccess } from '../constants/permissions';
import type { ExploreStackParamList, ProfileStackParamList } from '../types/navigation';
import type { LinkOnlyAppStackParamList } from '../screens/linkonly/linkOnlyShared';
import { apiFetch, isApiError } from './api';
import { supabase } from './supabase';
import { ProfilesService } from './profiles.service';
import { COLLAB_DETAIL_ROUTE, collabDetailParams } from './collaborationLists.service';

const EXPO_TOKEN_PATH = '/api/notifications/expo-token';

/** Permesso già chiesto almeno una volta su questo dispositivo ("chiedi una volta sola") */
const ASKED_KEY = 'nomadiqe.push.permissionAsked';
/** Ultimo token registrato sul server: { token, userId } */
const REGISTRATION_KEY = 'nomadiqe.push.registration';
/** Notifiche disattivate dall'utente nell'app (per utente) */
const disabledKey = (userId: string) => `nomadiqe.push.disabled.${userId}`;

/** Il logout non aspetta la DELETE del token più di così */
const SIGNOUT_UNREGISTER_TIMEOUT_MS = 5000;
/** Attesa dopo l'ingresso nell'app prima della richiesta di permesso (niente prompt sopra lo splash) */
const PROMPT_DELAY_MS = 1200;

export type PushPlatform = 'ios' | 'android';

export type PushRegisterResult =
  /** token inviato al server (o già inviato in questo avvio) */
  | 'registered'
  /** simulatore, web o Expo Go su Android: niente push remote */
  | 'unsupported'
  /** disattivate dall'utente con "Attiva notifiche" */
  | 'disabled'
  /** permesso di sistema negato */
  | 'denied'
  /** permesso mai concesso e richiesta non consentita in questo momento */
  | 'undetermined'
  /** server non ancora attivo (503 not_enabled) */
  | 'not_enabled'
  /** errore di rete/server o token Expo non ottenuto */
  | 'error';

export interface PushStatus {
  supported: boolean;
  permission: 'granted' | 'denied' | 'undetermined';
  /** false se iOS non mostrerà più la richiesta (serve Impostazioni) */
  canAskAgain: boolean;
  disabledByUser: boolean;
  /** token registrato sul server per questo utente da questa installazione */
  registered: boolean;
  /** false se il server ha risposto not_enabled; null se non ancora noto */
  serverEnabled: boolean | null;
}

interface StoredRegistration {
  token: string;
  userId: string;
}

// ---------------------------------------------------------------------------
// Stato in memoria
// ---------------------------------------------------------------------------

let configured = false;
let signOutHookInstalled = false;
/** Esito noto del server: false dopo un not_enabled, true dopo una registrazione riuscita */
let serverEnabled: boolean | null = null;
/** `${userId}|${token}` già registrato in questo avvio (una sola POST per avvio) */
let registeredKey: string | null = null;
/** Notifiche già aperte (stessa risposta da listener e da getLastNotificationResponse) */
const handledResponses = new Set<string>();

/** Coda: registrazione e cancellazione non si sovrappongono mai (es. toggle durante il login) */
let queue: Promise<unknown> = Promise.resolve();
function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

function log(message: string, detail?: unknown): void {
  const extra = detail instanceof Error ? detail.message : detail;
  console.log(`[push] ${message}`, extra ?? '');
}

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
// Supporto, permessi, storage
// ---------------------------------------------------------------------------

/** true solo su un dispositivo fisico iOS/Android in grado di ricevere push remote. */
export function isPushSupported(): boolean {
  if (!config.notifications.enabled) return false;
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return false;
  if (!Device.isDevice) return false;
  // Expo Go su Android non riceve più push remote (SDK 53+): serve una development build
  if (Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return false;
  }
  return true;
}

/** projectId EAS (app.json → expo.extra.eas.projectId) necessario per l'Expo push token. */
function getProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  const fromExtra = extra?.eas?.projectId;
  if (typeof fromExtra === 'string' && fromExtra) return fromExtra;
  const fromEas = Constants.easConfig?.projectId;
  return typeof fromEas === 'string' && fromEas ? fromEas : null;
}

interface PermissionState {
  status: PushStatus['permission'];
  canAskAgain: boolean;
}

function toPermissionState(p: Notifications.NotificationPermissionsStatus): PermissionState {
  const iosStatus = p.ios?.status;
  const granted =
    p.granted ||
    iosStatus === Notifications.IosAuthorizationStatus.AUTHORIZED ||
    iosStatus === Notifications.IosAuthorizationStatus.PROVISIONAL ||
    iosStatus === Notifications.IosAuthorizationStatus.EPHEMERAL;
  const status: PermissionState['status'] = granted
    ? 'granted'
    : String(p.status) === 'denied'
      ? 'denied'
      : 'undetermined';
  return { status, canAskAgain: p.canAskAgain !== false };
}

async function readPermission(): Promise<PermissionState> {
  return toPermissionState(await Notifications.getPermissionsAsync());
}

async function requestPermission(): Promise<PermissionState> {
  try {
    await AsyncStorage.setItem(ASKED_KEY, '1');
  } catch (_) {
    // ignore
  }
  const res = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  return toPermissionState(res);
}

async function wasPermissionAsked(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(ASKED_KEY)) === '1';
  } catch (_) {
    return false;
  }
}

async function isDisabledByUser(userId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(disabledKey(userId))) === '1';
  } catch (_) {
    return false;
  }
}

async function setDisabledByUser(userId: string, disabled: boolean): Promise<void> {
  try {
    if (disabled) await AsyncStorage.setItem(disabledKey(userId), '1');
    else await AsyncStorage.removeItem(disabledKey(userId));
  } catch (_) {
    // ignore
  }
}

async function readRegistration(): Promise<StoredRegistration | null> {
  try {
    const raw = await AsyncStorage.getItem(REGISTRATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredRegistration>;
    return typeof parsed?.token === 'string' && typeof parsed?.userId === 'string'
      ? { token: parsed.token, userId: parsed.userId }
      : null;
  } catch (_) {
    return null;
  }
}

async function writeRegistration(value: StoredRegistration | null): Promise<void> {
  try {
    if (value) await AsyncStorage.setItem(REGISTRATION_KEY, JSON.stringify(value));
    else await AsyncStorage.removeItem(REGISTRATION_KEY);
  } catch (_) {
    // ignore
  }
}

/**
 * true se la funzione non è ancora attiva sul server:
 * 503 { code: 'not_enabled' } (contratto) oppure 404 non JSON (route non ancora pubblicata).
 */
export function isPushNotEnabled(err: unknown): boolean {
  if (!isApiError(err)) return false;
  if (err.code === 'not_enabled') return true;
  if (err.status === 503 && !err.code) return true;
  if (err.status === 404 && (err.data === null || err.data === undefined || typeof err.data === 'string')) {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Registrazione / cancellazione del token
// ---------------------------------------------------------------------------

async function registerInternal(
  userId: string,
  prompt: 'once' | 'always' | 'never',
  force: boolean
): Promise<PushRegisterResult> {
  if (!isPushSupported()) return 'unsupported';
  if (await isDisabledByUser(userId)) return 'disabled';

  let permission = await readPermission();
  if (permission.status !== 'granted' && permission.canAskAgain) {
    const mayAsk = prompt === 'always' || (prompt === 'once' && !(await wasPermissionAsked()));
    if (mayAsk) permission = await requestPermission();
  }
  if (permission.status !== 'granted') {
    return permission.status === 'denied' ? 'denied' : 'undetermined';
  }

  const projectId = getProjectId();
  if (!projectId) {
    log('projectId EAS mancante (app.json → expo.extra.eas.projectId): token non richiesto');
    return 'error';
  }

  let token: string;
  try {
    token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch (err) {
    // Offline o servizio Expo non raggiungibile: si riprova al prossimo ritorno in primo piano
    log('Expo push token non ottenuto', err);
    return 'error';
  }
  if (!token) return 'error';

  const key = `${userId}|${token}`;
  if (!force && registeredKey === key) return 'registered';

  try {
    const platform: PushPlatform = Platform.OS === 'android' ? 'android' : 'ios';
    await apiFetch(EXPO_TOKEN_PATH, { method: 'POST', body: { token, platform } });
    serverEnabled = true;
    registeredKey = key;
    await writeRegistration({ token, userId });
    return 'registered';
  } catch (err) {
    if (isPushNotEnabled(err)) {
      serverEnabled = false;
      log('registrazione token non attiva sul server (not_enabled)');
      return 'not_enabled';
    }
    log('registrazione token non riuscita', err);
    return 'error';
  }
}

/**
 * Cancella dal server il token registrato da questa installazione.
 * true se il server non ha più il token (cancellato, mai salvato o funzione non attiva).
 */
async function unregisterInternal(clearOnFailure: boolean): Promise<boolean> {
  const stored = await readRegistration();
  registeredKey = null;
  if (!stored) return true;
  try {
    await apiFetch(EXPO_TOKEN_PATH, {
      method: 'DELETE',
      body: { token: stored.token },
      timeoutMs: SIGNOUT_UNREGISTER_TIMEOUT_MS,
    });
    await writeRegistration(null);
    return true;
  } catch (err) {
    if (isPushNotEnabled(err)) {
      serverEnabled = false;
      await writeRegistration(null);
      return true;
    }
    log('cancellazione token non riuscita', err);
    // Al logout non si può ritentare (sessione revocata): al prossimo login il server
    // riassegna comunque il token del dispositivo al nuovo account
    if (clearOnFailure) await writeRegistration(null);
    return false;
  }
}

/**
 * Registra il token push dell'utente loggato.
 * prompt: 'once' = chiede il permesso solo se mai chiesto prima su questo dispositivo;
 * 'always' = chiede se iOS lo consente ancora (toggle); 'never' = nessuna richiesta.
 */
export function registerPushToken(
  userId: string,
  options: { prompt?: 'once' | 'always' | 'never'; force?: boolean } = {}
): Promise<PushRegisterResult> {
  return runExclusive(() =>
    registerInternal(userId, options.prompt ?? 'never', options.force === true)
  ).catch((err) => {
    log('registrazione interrotta', err);
    return 'error' as const;
  });
}

/** Cancella il token dal server (usato prima del logout). Non lancia mai. */
export function unregisterPushToken(): Promise<void> {
  return runExclusive(() => unregisterInternal(true))
    .then(() => undefined)
    .catch((err) => log('cancellazione interrotta', err));
}

/** Stato per il toggle "Attiva notifiche". */
export async function getPushStatus(userId: string): Promise<PushStatus> {
  const supported = isPushSupported();
  if (!supported) {
    return {
      supported,
      permission: 'undetermined',
      canAskAgain: false,
      disabledByUser: false,
      registered: false,
      serverEnabled,
    };
  }
  const [permission, disabledByUser, stored] = await Promise.all([
    readPermission().catch((): PermissionState => ({ status: 'undetermined', canAskAgain: true })),
    isDisabledByUser(userId),
    readRegistration(),
  ]);
  return {
    supported,
    permission: permission.status,
    canAskAgain: permission.canAskAgain,
    disabledByUser,
    registered: !!stored && stored.userId === userId,
    serverEnabled,
  };
}

/** Toggle acceso: toglie la disattivazione, chiede il permesso se possibile e registra il token. */
export async function enablePush(userId: string): Promise<PushRegisterResult> {
  await setDisabledByUser(userId, false);
  return registerPushToken(userId, { prompt: 'always', force: true });
}

/**
 * Toggle spento: cancella il token dal server e ricorda la scelta.
 * false se il server non ha confermato (la scelta viene annullata: le push arriverebbero ancora).
 */
export async function disablePush(userId: string): Promise<boolean> {
  await setDisabledByUser(userId, true);
  const ok = await runExclusive(() => unregisterInternal(false)).catch(() => false);
  if (!ok) await setDisabledByUser(userId, false);
  return ok;
}

/** Apre le Impostazioni di iOS dell'app (permesso negato). */
export function openPushSettings(): void {
  Linking.openSettings().catch(() => {});
}

// ---------------------------------------------------------------------------
// Configurazione all'avvio
// ---------------------------------------------------------------------------

/**
 * Prima di ogni logout (qualunque schermata lo chiami: Impostazioni, eliminazione account,
 * schermate di errore, token non più valido) cancella il token push dal server finché il
 * Bearer è ancora valido. Il logout non viene mai bloccato: al massimo
 * SIGNOUT_UNREGISTER_TIMEOUT_MS di attesa, errori ignorati.
 */
function installSignOutHook(): void {
  if (signOutHookInstalled) return;
  signOutHookInstalled = true;
  const auth = supabase.auth;
  const originalSignOut = auth.signOut.bind(auth);
  const signOutWithPushCleanup: typeof auth.signOut = async (options) => {
    try {
      await withTimeout(unregisterPushToken(), SIGNOUT_UNREGISTER_TIMEOUT_MS);
    } catch (err) {
      log('cancellazione token prima del logout non riuscita', err);
    }
    return originalSignOut(options);
  };
  auth.signOut = signOutWithPushCleanup;
}

/**
 * Da chiamare una volta all'avvio (App.tsx, fuori dai componenti): notifiche mostrate come
 * banner anche con l'app aperta, canale Android, pulizia del token al logout.
 */
export function configurePushNotifications(): void {
  if (configured) return;
  configured = true;
  if (!config.notifications.enabled || Platform.OS === 'web') return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch (err) {
    log('handler notifiche non impostato', err);
  }
  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync('default', {
      name: 'Notifiche',
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: '#4F46E5',
    }).catch(() => {});
  }
  installSignOutHook();
}

// ---------------------------------------------------------------------------
// Tocco su una notifica → destinazione
// ---------------------------------------------------------------------------

export type PushTarget =
  | { kind: 'conversation'; recipientId: string; recipientName: string | null }
  | { kind: 'messages' }
  /**
   * Dettaglio prenotazione; `open` = azione da aprire subito (SPEC §5.4):
   * 'pay' (/bookings/<id>/pay), 'review' (?review=1), 'stayCheck' (?stayCheck=1)
   */
  | { kind: 'booking'; bookingId: string; open?: BookingOpenAction }
  /** Prenotazioni del viaggiatore (/bookings senza id) */
  | { kind: 'myBookings' }
  /** Commissioni dovute dall'host (/dashboard/host/commissions → AccountHostDues) */
  | { kind: 'hostDues' }
  /** Dettaglio nativo di una collaborazione (id della tabella unificata collaboration_requests) */
  | { kind: 'collaboration'; collaborationId: string }
  /** Pagamento quota + cauzione del creator (/collaborations/<id>?pay=1 → CollabPayment) */
  | { kind: 'collabPayment'; collaborationId: string }
  /** Consegna dei contenuti del creator (/collaborations/<id>/delivery → CollabDelivery) */
  | { kind: 'collabDelivery'; collaborationId: string }
  /** Verifica della consegna da parte dell'host (/collaborations/<id>/delivery/review) */
  | { kind: 'collabDeliveryReview'; collaborationId: string }
  /** Lista nativa "Le mie collaborazioni" */
  | { kind: 'collaborations' }
  /** Dashboard; collab = notifica di collaborazione (senza Dashboard si apre la lista collaborazioni) */
  | { kind: 'dashboard'; collab: boolean }
  | { kind: 'hostBookings' }
  | { kind: 'hostStructure'; propertyId: string | null }
  | { kind: 'jollyDashboard' }
  | { kind: 'jollyBooking'; transactionId: string }
  | { kind: 'ownProfile' }
  /** Pagamenti Stripe Connect nativi (/profile?stripe=…); autoStart = "Pagamenti approvati" (stripe=setup) */
  | { kind: 'payments'; autoStart: boolean }
  | { kind: 'admin'; userId: string | null; section: 'home' | 'collaborations' | 'chat' }
  /** Schermate admin "Ricavi" (/admin-panel/revenue?section=…) */
  | { kind: 'adminRevenue'; screen: AdminRevenueScreen; queue: string | null; stream: string | null }
  | { kind: 'kolbed' }
  | { kind: 'post'; postId: string }
  | { kind: 'profile'; userId: string }
  | { kind: 'property'; propertyId: string }
  | { kind: 'notifications' }
  /** Solo pagine legali / FAQ del sito (browser in-app): mai flussi utente */
  | { kind: 'web'; url: string };

/** Azione aperta subito dal dettaglio prenotazione (parametro `open` di BookingDetail). */
export type BookingOpenAction = 'pay' | 'review' | 'stayCheck';

/** Schermate admin "Ricavi" native (registrate da revenueRoutes.tsx nello stack del Profilo). */
export type AdminRevenueScreen =
  | 'AdminRevenue'
  | 'AdminRevenueSettings'
  | 'AdminLedger'
  | 'AdminDeposits'
  | 'AdminDues'
  | 'AdminShuttleReviews'
  | 'AdminRevenueAudit';

/** ?section= di /admin-panel/revenue → schermata nativa (slug inglesi e italiani tollerati). */
const ADMIN_REVENUE_SECTIONS: Readonly<Record<string, AdminRevenueScreen>> = {
  overview: 'AdminRevenue',
  deposits: 'AdminDeposits',
  deposit: 'AdminDeposits',
  cauzioni: 'AdminDeposits',
  dues: 'AdminDues',
  commissions: 'AdminDues',
  commissioni: 'AdminDues',
  settings: 'AdminRevenueSettings',
  impostazioni: 'AdminRevenueSettings',
  scheduled: 'AdminRevenueSettings',
  rates: 'AdminRevenueSettings',
  ledger: 'AdminLedger',
  movimenti: 'AdminLedger',
  audit: 'AdminRevenueAudit',
  shuttle: 'AdminShuttleReviews',
  'shuttle-reviews': 'AdminShuttleReviews',
  shuttle_reviews: 'AdminShuttleReviews',
};

function isTruthyFlag(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}

/** Valori brevi e sicuri per i filtri (queue/stream) delle schermate admin. */
function safeSlug(value: string | undefined): string | null {
  if (!value) return null;
  return /^[A-Za-z0-9_-]{1,40}$/.test(value) ? value : null;
}

/**
 * Pagine del sito che possono restare nel browser in-app: documenti legali e FAQ.
 * Ogni altro percorso senza schermata nativa (es. /communities, /services/<id>, /share/<id>)
 * NON apre il sito (che chiederebbe un nuovo accesso): la notifica resta nella campanella.
 */
function isWebExceptionPath(seg: string[]): boolean {
  return seg[0] === 'legal' || seg[0] === 'faq';
}

function str(value: unknown): string | null {
  if (typeof value === 'string') {
    const v = value.trim();
    return v || null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/** Id accettati nelle destinazioni (uuid e simili): niente stringhe arbitrarie nei parametri */
function safeId(value: string | null | undefined): string | null {
  if (!value) return null;
  let v = value;
  try {
    v = decodeURIComponent(value);
  } catch (_) {
    return null;
  }
  return /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Solo uuid (id di profili): /profile/<slug> del sito non è un id utente */
function uuidOf(value: string | null | undefined): string | null {
  const v = safeId(value);
  return v && UUID_RE.test(v) ? v : null;
}

/**
 * Tipi di notifica il cui related_id (se presente) è l'id della tabella UNIFICATA
 * collaboration_requests. Mai 'collaboration' / 'collaboration_contract_accepted' /
 * host_collaboration_request / creator_collaboration_request: i loro id (data.collaboration_id,
 * contratti, legacy_id) sono di tabelle legacy e il dettaglio risponderebbe 404.
 */
function isUnifiedCollabType(type: string): boolean {
  return type === 'collab_funnel_step' || type === 'unified_collab_request' || type.startsWith('jolly_booking');
}

function hostOf(url: string): string | null {
  const m = /^https:\/\/([^/?#:]+)/i.exec(url);
  return m ? m[1].toLowerCase().replace(/^www\./, '') : null;
}

const WEBSITE_HOST = hostOf(config.website.baseUrl);

/**
 * Path del sito ('/messages?x=1') da un url relativo o assoluto dello stesso dominio.
 * Url di altri domini → null (una push non deve poter aprire siti esterni).
 */
function toSitePath(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  if (rawUrl.startsWith('/') && !rawUrl.startsWith('//')) return rawUrl;
  const host = hostOf(rawUrl);
  if (!host || !WEBSITE_HOST || host !== WEBSITE_HOST) return null;
  const m = /^https:\/\/[^/?#]+(.*)$/i.exec(rawUrl);
  const rest = m ? m[1] : '';
  return rest.startsWith('/') ? rest : `/${rest}`;
}

function parseQuery(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  const q = path.split('#')[0].split('?')[1];
  if (!q) return out;
  for (const part of q.split('&')) {
    const [k, v = ''] = part.split('=');
    if (!k) continue;
    try {
      out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
    } catch (_) {
      // ignore
    }
  }
  return out;
}

/**
 * Destinazione nell'app dei dati di una notifica ({ url } e/o { type, related_id, ... }),
 * usata sia dalle push sia dalla campanella (NotificationsScreen), con i payload del sito:
 *  - messaggi: type 'message', related_id = mittente (trigger send_message_notification)
 *  - collaborazioni: url /collaborations/<id> (lib/collab-notify.ts, request-unified),
 *    data.collab_id / request_id, related_id solo per i tipi della tabella unificata;
 *    /collaborations e /dashboard/collaboration-contracts → lista; altri tipi *collab* → Dashboard
 *  - /dashboard/*: prenotazioni host, struttura, dashboard o prenotazione jolly, altrimenti Dashboard
 *  - prenotazioni: booking_id oppure type *booking* con related_id
 *  - /profile → profilo dell'utente; /profile?stripe=setup → Pagamenti (Stripe); /profile/<uuid> → profilo pubblico
 *  - altri percorsi del sito senza schermata nativa → campanella (mai il sito); browser in-app solo legali/FAQ
 *  - /admin-panel[...] → pannello admin nativo; /kol-bed → tab KOL&BED
 *  - programma ricavi (SPEC §5.4, §6.5): /bookings/<id>/pay | ?review=1 | ?stayCheck=1 →
 *    BookingDetail con `open`; /dashboard/host/commissions → AccountHostDues;
 *    /collaborations/<id>?pay=1 → CollabPayment; /collaborations/<id>/delivery[/review] →
 *    CollabDelivery / CollabDeliveryReview; /admin-panel/revenue?section=deposits|dues|settings|
 *    ledger|audit|shuttle → schermata admin "Ricavi" (senza section → AdminRevenue)
 */
export function resolvePushTarget(data: Record<string, unknown> | null | undefined): PushTarget {
  const d = data ?? {};
  const type = (str(d.type) ?? str(d.notification_type) ?? '').toLowerCase();
  const relatedId = str(d.related_id) ?? str(d.relatedId);
  const path = toSitePath(str(d.url));
  const pathname = path ? path.split(/[?#]/)[0] : '';
  const seg = pathname.split('/').filter(Boolean);
  const query = path ? parseQuery(path) : {};
  const webUrl = path && path !== '/' ? `${config.website.baseUrl}${path}` : null;

  // Messaggi → conversazione con il mittente (o lista messaggi)
  const isMessage = type === 'message' || type === 'new_message' || seg[0] === 'messages';
  if (isMessage) {
    const recipientId = safeId(
      str(d.sender_id) ??
        str(d.senderId) ??
        (type === 'message' || type === 'new_message' ? relatedId : null) ??
        query.user ??
        query.with ??
        null
    );
    if (recipientId) {
      return {
        kind: 'conversation',
        recipientId,
        recipientName: str(d.sender_name) ?? str(d.senderName),
      };
    }
    return { kind: 'messages' };
  }

  // Pannello admin del sito → pannello nativo (le schermate controllano da sole il ruolo admin).
  // Prima delle collaborazioni: admin.collab_digest / collab.refund_failed hanno "collab" nel
  // tipo ma l'url /admin-panel/revenue, che deve vincere sul fallback collaborazioni.
  if (seg[0] === 'admin-panel') {
    // /admin-panel/revenue?section=… e la sua destinazione sul sito /admin-panel?tab=ricavi&section=…
    if (seg[1] === 'revenue' || (!seg[1] && (query.tab === 'ricavi' || query.tab === 'revenue'))) {
      const sectionSlug = (query.section || seg[2] || '').toLowerCase();
      const screen: AdminRevenueScreen = Object.prototype.hasOwnProperty.call(ADMIN_REVENUE_SECTIONS, sectionSlug)
        ? ADMIN_REVENUE_SECTIONS[sectionSlug]
        : 'AdminRevenue';
      return {
        kind: 'adminRevenue',
        screen,
        queue: screen === 'AdminDeposits' ? safeSlug(query.queue) : null,
        stream: screen === 'AdminLedger' ? safeSlug(query.stream) : null,
      };
    }
    const section = seg[1] === 'collaborations' ? 'collaborations' : seg[1] === 'chat' ? 'chat' : 'home';
    return { kind: 'admin', userId: uuidOf(query.userId), section };
  }

  // Collaborazioni (incluse le prenotazioni di servizi jolly, che sono collaborazioni)
  const isCollabType = type.includes('collab') || type.startsWith('jolly_booking');
  const pathCollabId = seg[0] === 'collaborations' ? safeId(seg[1]) : null;
  if (pathCollabId) {
    // Programma ricavi (lib/collab-payments/notifications.ts → collabPath)
    if (seg[2] === 'delivery' && seg[3] === 'review') {
      return { kind: 'collabDeliveryReview', collaborationId: pathCollabId };
    }
    if (seg[2] === 'delivery') return { kind: 'collabDelivery', collaborationId: pathCollabId };
    if (seg[2] === 'pay' || isTruthyFlag(query.pay)) {
      return { kind: 'collabPayment', collaborationId: pathCollabId };
    }
  }
  const collaborationId =
    pathCollabId ??
    safeId(str(d.collab_id)) ??
    (type === 'unified_collab_request' ? safeId(str(d.request_id)) : null) ??
    (isUnifiedCollabType(type) ? safeId(relatedId) : null);
  if (collaborationId) return { kind: 'collaboration', collaborationId };
  if (seg[0] === 'collaborations') return { kind: 'collaborations' };

  // Pagine della dashboard del sito
  if (seg[0] === 'dashboard') {
    if (seg[1] === 'collaboration-contracts') return { kind: 'collaborations' };
    // Commissioni dovute dall'host (lib/stays/notifications.ts → DUES_PATH)
    if (seg[1] === 'host' && seg[2] === 'commissions') return { kind: 'hostDues' };
    if (seg[1] === 'host' && seg[2] === 'booking-requests') return { kind: 'hostBookings' };
    if (seg[1] === 'host' && seg[2] === 'properties') {
      const propertyId = seg[3] && seg[3] !== 'new' ? safeId(seg[3]) : null;
      return { kind: 'hostStructure', propertyId };
    }
    if (seg[1] === 'jolly') {
      const transactionId = seg[2] === 'bookings' ? safeId(seg[3]) : null;
      return transactionId ? { kind: 'jollyBooking', transactionId } : { kind: 'jollyDashboard' };
    }
    return { kind: 'dashboard', collab: isCollabType };
  }
  // Notifiche di collaborazione senza un url riconosciuto (mai il sito)
  if (isCollabType) return { kind: 'dashboard', collab: true };

  // Prenotazioni di soggiorni
  const bookingId = safeId(
    str(d.booking_id) ??
      str(d.bookingId) ??
      (type.includes('booking') ? relatedId : null) ??
      (seg[0] === 'bookings' ? seg[1] ?? null : null)
  );
  if (bookingId) {
    // lib/stays/notifications.ts → bookingPath: /bookings/<id>/pay, ?review=1, ?stayCheck=1
    const samePathBooking = seg[0] === 'bookings' && safeId(seg[1]) === bookingId;
    let open: BookingOpenAction | undefined;
    if (samePathBooking && seg[2] === 'pay') open = 'pay';
    else if (isTruthyFlag(query.review)) open = 'review';
    else if (isTruthyFlag(query.stayCheck) || isTruthyFlag(query.stay_check)) open = 'stayCheck';
    return open ? { kind: 'booking', bookingId, open } : { kind: 'booking', bookingId };
  }
  if (seg[0] === 'bookings' && !seg[1]) return { kind: 'myBookings' };

  if (seg[0] === 'posts' && safeId(seg[1])) return { kind: 'post', postId: safeId(seg[1])! };
  if (seg[0] === 'profile') {
    if (!seg[1]) {
      // "Pagamenti approvati – Configura il tuo account Stripe" (/profile?stripe=setup) e ritorni da
      // Stripe: schermata nativa Pagamenti (con setup la configurazione parte da sola, come il sito)
      if (query.stripe) return { kind: 'payments', autoStart: query.stripe === 'setup' };
      return { kind: 'ownProfile' };
    }
    const userId = uuidOf(seg[1]);
    if (userId) return { kind: 'profile', userId };
  }
  if (seg[0] === 'properties' && safeId(seg[1])) {
    return { kind: 'property', propertyId: safeId(seg[1])! };
  }

  if (seg[0] === 'kol-bed') return { kind: 'kolbed' };
  if (seg[0] === 'notifications') return { kind: 'notifications' };

  const related = safeId(relatedId);
  if (related) {
    if (type.includes('post') || type.includes('like') || type.includes('comment')) {
      return { kind: 'post', postId: related };
    }
    if (type.includes('follow') || type.includes('profile')) return { kind: 'profile', userId: related };
    if (type.includes('property')) return { kind: 'property', propertyId: related };
  }

  // Percorsi del sito senza schermata nativa: solo legali/FAQ nel browser in-app, il resto mai sul sito
  if (webUrl && isWebExceptionPath(seg)) return { kind: 'web', url: webUrl };
  return { kind: 'notifications' };
}

/**
 * Target 'web': solo pagine legali / FAQ del sito, nel browser in-app (SFSafariViewController).
 * Le destinazioni con una schermata nativa e i flussi utente non passano mai di qui.
 */
async function openWebsite(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch (_) {
    Linking.openURL(url).catch(() => {});
  }
}

/** Nome da mostrare nell'intestazione della conversazione (profilo pubblico del mittente). */
async function fetchDisplayName(userId: string): Promise<string | null> {
  try {
    const res = await withTimeout(ProfilesService.getProfilesByIds([userId]), 4000);
    const p = res?.[0];
    return p ? str(p.full_name) ?? str(p.username) : null;
  } catch (_) {
    return null;
  }
}

/**
 * Ref del NavigationContainer usato dal hook: quello dell'app principale (RootStackParamList)
 * oppure quello dello stack "solo link" (LinkOnlyAppStackParamList). Basta questo sottoinsieme.
 */
export interface PushNavigationRef {
  isReady(): boolean;
  dispatch(action: NavigationAction): void;
}

/**
 * Navigazione minima per aprire una destinazione: il ref del NavigationContainer (push) oppure
 * la `navigation` di una schermata (campanella): l'azione 'Main' risale fino allo stack radice.
 */
export interface AppTargetNavigator {
  dispatch(action: NavigationAction): void;
}

/** Schermata dello stack del profilo; `initial: false` lascia sotto la radice del tab (Indietro → Profilo). */
function navigateInProfile<K extends keyof ProfileStackParamList>(
  nav: AppTargetNavigator,
  screen: K,
  params?: ProfileStackParamList[K]
): void {
  nav.dispatch(
    CommonActions.navigate({
      name: 'Main',
      params: { screen: 'ProfileTab', params: { screen, params, initial: false } },
    })
  );
}

/** Schermata dello stack Esplora (stessa regola di navigateInProfile). */
function navigateInExplore<K extends keyof ExploreStackParamList>(
  nav: AppTargetNavigator,
  screen: K,
  params?: ExploreStackParamList[K]
): void {
  nav.dispatch(
    CommonActions.navigate({
      name: 'Main',
      params: { screen: 'ExploreTab', params: { screen, params, initial: false } },
    })
  );
}

/** Radice della tab Profilo (profilo dell'utente): `pop` torna alla schermata esistente invece di aggiungerne una. */
function openProfileRoot(nav: AppTargetNavigator): void {
  nav.dispatch(
    CommonActions.navigate({
      name: 'Main',
      params: { screen: 'ProfileTab', params: { screen: 'Profile', pop: true } },
    })
  );
}

/**
 * Parametri di BookingDetail con l'azione `open` facoltativa. `open` non è (ancora) dichiarato
 * nella rotta di types/navigation.ts: BookingDetailScreen lo legge comunque (readOpenParam).
 * Variabile tipizzata a parte (non un letterale) così il controllo delle proprietà in eccesso
 * non scatta, e continua a compilare quando la rotta dichiarerà `open?`.
 */
function bookingDetailParams(target: {
  bookingId: string;
  open?: BookingOpenAction;
}): ProfileStackParamList['BookingDetail'] {
  if (!target.open) return { bookingId: target.bookingId };
  const params: { bookingId: string; open: BookingOpenAction } = {
    bookingId: target.bookingId,
    open: target.open,
  };
  return params;
}

/** Schermate admin "Ricavi" (stack del Profilo); filtri queue/stream solo dove previsti. */
function openAdminRevenue(
  nav: AppTargetNavigator,
  target: Extract<PushTarget, { kind: 'adminRevenue' }>
): void {
  switch (target.screen) {
    case 'AdminDeposits':
      navigateInProfile(nav, 'AdminDeposits', target.queue ? { queue: target.queue } : {});
      return;
    case 'AdminLedger':
      navigateInProfile(nav, 'AdminLedger', target.stream ? { stream: target.stream } : {});
      return;
    default:
      navigateInProfile(nav, target.screen);
  }
}

/**
 * Apre nell'app la destinazione di una notifica (push o campanella).
 * Ogni destinazione ha una schermata nativa; solo 'web' (pagine legali / FAQ) usa il browser in-app.
 */
export async function openAppTarget(
  target: PushTarget,
  nav: AppTargetNavigator,
  permissions: FeatureAccess
): Promise<void> {
  switch (target.kind) {
    case 'conversation': {
      const name = target.recipientName ?? (await fetchDisplayName(target.recipientId)) ?? 'Conversazione';
      navigateInProfile(nav, 'Conversation', {
        recipientId: target.recipientId,
        recipientName: name,
      });
      return;
    }
    case 'messages':
      navigateInProfile(nav, 'MessagesList');
      return;
    case 'booking':
      navigateInProfile(nav, 'BookingDetail', bookingDetailParams(target));
      return;
    case 'myBookings':
      navigateInProfile(nav, 'MyBookings');
      return;
    case 'hostDues':
      navigateInProfile(nav, 'AccountHostDues');
      return;
    case 'collaboration':
      navigateInProfile(nav, COLLAB_DETAIL_ROUTE, collabDetailParams(target.collaborationId));
      return;
    case 'collabPayment':
      navigateInProfile(nav, 'CollabPayment', { collaborationId: target.collaborationId });
      return;
    case 'collabDelivery':
      navigateInProfile(nav, 'CollabDelivery', { collaborationId: target.collaborationId });
      return;
    case 'collabDeliveryReview':
      navigateInProfile(nav, 'CollabDeliveryReview', { collaborationId: target.collaborationId });
      return;
    case 'collaborations':
      navigateInProfile(nav, 'CollabList');
      return;
    case 'dashboard':
      // Dashboard nascosta per l'utente (toggle admin): collaborazioni → lista, altro → profilo
      if (permissions.dashboard) navigateInProfile(nav, 'Dashboard');
      else if (target.collab) navigateInProfile(nav, 'CollabList');
      else openProfileRoot(nav);
      return;
    case 'hostBookings':
      navigateInProfile(nav, 'HostBookings');
      return;
    case 'hostStructure':
      if (target.propertyId) navigateInProfile(nav, 'HostStructureView', { propertyId: target.propertyId });
      else navigateInProfile(nav, 'HostStructure', {});
      return;
    // Strumenti jolly solo con la Dashboard consentita (come il caso 'dashboard' e la guardia
    // /dashboard/jolly del sito): jolly in attesa/rifiutato o con la Dashboard spenta → profilo
    case 'jollyDashboard':
      if (permissions.dashboard) navigateInProfile(nav, 'JollyDashboard');
      else openProfileRoot(nav);
      return;
    case 'jollyBooking':
      if (permissions.dashboard) navigateInProfile(nav, 'JollyBookingDetail', { transactionId: target.transactionId });
      else openProfileRoot(nav);
      return;
    case 'ownProfile':
      openProfileRoot(nav);
      return;
    case 'payments':
      navigateInProfile(nav, 'AccountPayouts', { autoStart: target.autoStart });
      return;
    case 'admin':
      if (target.userId) navigateInProfile(nav, 'AdminUserDetail', { userId: target.userId });
      else if (target.section === 'collaborations') navigateInProfile(nav, 'AdminCollaborations');
      else if (target.section === 'chat') navigateInProfile(nav, 'AdminChat');
      else navigateInProfile(nav, 'AdminHome');
      return;
    case 'adminRevenue':
      openAdminRevenue(nav, target);
      return;
    case 'kolbed':
      if (permissions.kolBed) {
        nav.dispatch(CommonActions.navigate({ name: 'Main', params: { screen: 'KOLBEDTab' } }));
      } else if (permissions.dashboard) {
        navigateInProfile(nav, 'Dashboard');
      } else {
        navigateInProfile(nav, 'CollabList');
      }
      return;
    case 'post':
      navigateInProfile(nav, 'PostDetail', { postId: target.postId });
      return;
    case 'profile':
      navigateInProfile(nav, 'ViewUserProfile', { userId: target.userId });
      return;
    case 'property':
      // Senza Esplora (di solito host): scheda struttura nella tab Profilo, mai il sito
      if (permissions.explore) navigateInExplore(nav, 'PropertyDetail', { propertyId: target.propertyId });
      else navigateInProfile(nav, 'ProfilePropertyDetail', { propertyId: target.propertyId });
      return;
    case 'notifications':
      navigateInProfile(nav, 'Notifications');
      return;
    case 'web':
      await openWebsite(target.url);
      return;
  }
}

/** Schermata dello stack "solo link" (radice del suo NavigationContainer). */
function navigateInLinkOnly<K extends keyof LinkOnlyAppStackParamList>(
  nav: AppTargetNavigator,
  screen: K,
  params?: LinkOnlyAppStackParamList[K]
): void {
  nav.dispatch(CommonActions.navigate({ name: screen, params: params as object | undefined }));
}

/**
 * Destinazione di una notifica per un utente "solo link" (SPEC §10 #5, #46): resta sempre dentro
 * LinkOnlyStack (prenotazioni, dettaglio prenotazione, chat con i propri host, struttura, profilo,
 * account). Le destinazioni senza una schermata "solo link" (dashboard, collaborazioni, admin…)
 * non fanno nulla: l'utente resta dove si trova, mai Main né il sito.
 */
export async function openLinkOnlyTarget(target: PushTarget, nav: AppTargetNavigator): Promise<void> {
  switch (target.kind) {
    case 'booking':
      navigateInLinkOnly(
        nav,
        'BookingDetail',
        target.open ? { bookingId: target.bookingId, open: target.open } : { bookingId: target.bookingId }
      );
      return;
    case 'myBookings':
    case 'messages':
      navigateInLinkOnly(nav, 'MyBookings');
      return;
    case 'conversation': {
      const name = target.recipientName ?? (await fetchDisplayName(target.recipientId)) ?? 'Conversazione';
      // LinkOnlyConversationScreen apre la chat solo con gli host dell'utente
      navigateInLinkOnly(nav, 'Conversation', { recipientId: target.recipientId, recipientName: name });
      return;
    }
    case 'property':
      navigateInLinkOnly(nav, 'PropertyDetail', { propertyId: target.propertyId });
      return;
    case 'profile':
      navigateInLinkOnly(nav, 'UserProfile', { userId: target.userId });
      return;
    case 'ownProfile':
      navigateInLinkOnly(nav, 'LinkOnlyAccount');
      return;
    case 'web':
      await openWebsite(target.url);
      return;
    default:
      return;
  }
}

/** Solo il tocco sulla notifica (non le azioni "ignora"). */
function isTapResponse(response: Notifications.NotificationResponse): boolean {
  return response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER;
}

function responseId(response: Notifications.NotificationResponse): string {
  return response.notification.request.identifier || String(response.notification.date);
}

// ---------------------------------------------------------------------------
// Hook per RootNavigator
// ---------------------------------------------------------------------------

export interface UsePushNotificationsOptions {
  /** Utente loggato (null se non loggato) */
  userId: string | null;
  /** true quando l'app principale (Main) o lo stack "solo link" è montato: profilo pronto */
  active: boolean;
  /** Ref del NavigationContainer montato (app principale oppure stack "solo link") */
  navigationRef: PushNavigationRef;
  /** Cambia a ogni onReady di NavigationContainer (il container si rimonta dopo lo splash) */
  navigationReadyKey: number;
  /** Sezioni visibili (Dashboard / Explore) per scegliere la destinazione */
  permissions: FeatureAccess;
  /** Utente "solo link": le notifiche aprono solo le schermate di LinkOnlyStack (openLinkOnlyTarget) */
  linkOnly?: boolean;
}

/**
 * Registrazione del token dopo il login + apertura della schermata al tocco di una notifica.
 * Le notifiche toccate prima che l'app sia pronta (avvio da notifica, login in corso)
 * restano in attesa e vengono aperte appena Main è montata.
 */
export function usePushNotifications({
  userId,
  active,
  navigationRef,
  navigationReadyKey,
  permissions,
  linkOnly = false,
}: UsePushNotificationsOptions): void {
  const pendingRef = useRef<Notifications.NotificationResponse | null>(null);
  const [pendingTick, setPendingTick] = useState(0);
  const permissionsRef = useRef(permissions);
  permissionsRef.current = permissions;
  const linkOnlyRef = useRef(linkOnly);
  linkOnlyRef.current = linkOnly;

  // Registrazione: una richiesta di permesso dopo il login, poi silenziosa a ogni ritorno in primo piano
  useEffect(() => {
    if (!active || !userId || !isPushSupported()) return;
    const timer = setTimeout(() => {
      registerPushToken(userId, { prompt: 'once' }).then((result) => {
        if (result !== 'registered') log(`token non registrato: ${result}`);
      });
    }, PROMPT_DELAY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      // Es. permesso attivato dalle Impostazioni di iOS o rete tornata: nessuna richiesta a schermo.
      // Solo se il token non è ancora registrato in questo avvio e il server non ha detto not_enabled
      if (state !== 'active') return;
      if (serverEnabled === false || registeredKey?.startsWith(`${userId}|`)) return;
      registerPushToken(userId, { prompt: 'never' });
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [active, userId]);

  // Tocchi sulle notifiche (anche quello che ha avviato l'app)
  useEffect(() => {
    if (!config.notifications.enabled || Platform.OS === 'web') return;
    const enqueue = (response: Notifications.NotificationResponse | null) => {
      if (!response || !isTapResponse(response)) return;
      if (handledResponses.has(responseId(response))) return;
      pendingRef.current = response;
      setPendingTick((n) => n + 1);
    };
    let sub: { remove: () => void } | null = null;
    try {
      sub = Notifications.addNotificationResponseReceivedListener(enqueue);
    } catch (err) {
      log('listener notifiche non disponibile', err);
    }
    Notifications.getLastNotificationResponseAsync()
      .then(enqueue)
      .catch(() => {});
    return () => sub?.remove();
  }, []);

  // Apertura della destinazione appena l'app principale è pronta
  useEffect(() => {
    const response = pendingRef.current;
    if (!response || !active || !navigationRef.isReady()) return;
    // Piccolo ritardo: Main appena montata (es. subito dopo il login) deve registrare i tab
    const timer = setTimeout(() => {
      if (pendingRef.current !== response || !navigationRef.isReady()) return;
      pendingRef.current = null;
      const id = responseId(response);
      if (handledResponses.has(id)) return;
      handledResponses.add(id);
      Notifications.clearLastNotificationResponseAsync().catch(() => {});
      const data = response.notification.request.content.data as Record<string, unknown> | undefined;
      const target = resolvePushTarget(data);
      const opening = linkOnlyRef.current
        ? openLinkOnlyTarget(target, navigationRef)
        : openAppTarget(target, navigationRef, permissionsRef.current);
      opening.catch((err) => log('apertura notifica non riuscita', err));
    }, 350);
    return () => clearTimeout(timer);
  }, [pendingTick, active, navigationReadyKey, navigationRef, linkOnly]);
}
