/**
 * Root Navigator
 * Navigazione principale dell'app con gestione Auth/Onboarding/Main
 * e deep link struttura (nomadiqe://property/ID) per ospiti non loggati.
 * Deep link affiliato (nomadiqe://r/TOKEN): disattivato in Fase 1, le tabelle affiliate_*
 * non esistono in produzione (il codice di tracciamento resta in services/affiliate.service.ts).
 *
 * Gating (stesse regole del sito, vedi constants/permissions.ts):
 *   1. non loggato → Auth (o GuestStack da deep link struttura)
 *   2. loggato, profilo in caricamento → splash
 *   3. loggato, profilo NON caricato (rete/server) → schermata errore con "Riprova" (mai l'onboarding)
 *   4. Termini + Privacy + Regole della community non ancora accettati nell'app da questo
 *      account (App Store 1.2) → TermsAcceptanceScreen a schermo intero, una volta per
 *      utente + versione (services/account.service.ts → useTermsAcceptance). Vale anche per gli
 *      utenti "solo link": vedono contenuti degli utenti (strutture, profili) in modo nativo.
 *   5. link_only_path valorizzato → LinkOnlyStack (NavigationContainer separato, tipi in
 *      LinkOnlyAppStackParamList = LinkOnlyStackParamList + rotte di screens/linkonly).
 *      LinkOnlyHome risolve il percorso (account.service → parseLinkOnlyPath / resolveShareLink)
 *      e apre UNA volta la schermata nativa:
 *      /properties/<id> → PropertyDetail, /profile/<id> → UserProfile, /share/<hostId> →
 *      AccountLinkHostProperties, /r|/j|/c/<slug> → redirect pubblico del sito seguito e poi
 *      come sopra. Browser in-app (WebBrowser, mai Safari) solo per /services/<id> (nessuna
 *      schermata nativa pubblica dei servizi jolly) e per i percorsi sconosciuti.
 *      P11 PR-2 (SPEC §10 n. 5 e n. 46): dalla base anche "Le mie prenotazioni" (MyBookings →
 *      BookingDetail, pagamento e recensione) e "Account" (LinkOnlyAccount: documenti, Esci,
 *      Elimina account); chat solo con i propri host (LinkOnlyConversationScreen). L'utente
 *      resta sempre dentro LinkOnlyStack, anche dalle notifiche push.
 *   6. ruolo assente o onboarding non completato → Onboarding (traveler e jolly approvato esclusi)
 *   7. altrimenti → Main; tab iniziale Home se consentita dai toggle admin, altrimenti Profilo
 *
 * Notifiche push (services/push.service.ts → usePushNotifications): con Main montata si registra
 * il token Expo e il tocco su una notifica apre la schermata collegata tramite navigationRef.
 * Con LinkOnlyStack montato le notifiche usano linkOnlyNavigationRef e aprono solo le schermate
 * dello stack "solo link" (openLinkOnlyTarget).
 *
 * Documenti legali aggiornati (P10, SPEC §9.4): <LegalUpdateGate/> montato accanto al
 * NavigationContainer per gli utenti collegati nell'app principale e nello stack "solo link"
 * (non su splash, errore profilo, accettazione Termini e onboarding, che hanno già le loro
 * accettazioni).
 *
 * I link `pay/…` e `payouts/…` (ritorno dai pagamenti) vengono ignorati: li legge la sessione di
 * autenticazione aperta da checkoutSheet (isCheckoutReturnUrl). Logout: utils/safeSignOut.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { View, Text, Image, StyleSheet, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import type { ExploreScreenProps, ProfileScreenProps, RootStackParamList } from '../types/navigation';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useI18n } from '../contexts/I18nContext';
import { config } from '../constants/config';
import { getInitialMainTab, getLinkOnlyPath, needsOnboarding } from '../constants/permissions';
import { theme } from '../theme';
import { usePushNotifications } from '../services/push.service';
import { safeSignOut } from '../utils/safeSignOut';
import { useRevenueT } from '../i18n/revenue';
import {
  parseLinkOnlyPath,
  resolveShareLink,
  useTermsAcceptance,
  type LinkOnlyTarget,
} from '../services/account.service';
import { LegalUpdateGate } from '../components/legal/LegalUpdateGate';
import {
  getRememberedLinkOnlyTarget,
  rememberLinkOnlyTarget,
  type LinkOnlyAppScreenProps,
  type LinkOnlyAppStackParamList,
} from '../screens/linkonly/linkOnlyShared';
import { LinkOnlyBookingDetailScreen, LinkOnlyBookingsScreen } from '../screens/linkonly/LinkOnlyBookingsScreen';
import LinkOnlyConversationScreen from '../screens/linkonly/LinkOnlyConversationScreen';
import LinkOnlyAccountScreen from '../screens/linkonly/LinkOnlyAccountScreen';

// Import navigators
import { AuthStack } from './AuthStack';
import { GuestStack } from './GuestStack';
import { OnboardingStack } from './OnboardingStack';
import { MainTabs } from './MainTabs';

import CreatePostScreen from '../screens/home/CreatePostScreen';
import TermsAcceptanceScreen from '../screens/auth/TermsAcceptanceScreen';

// Stack degli utenti "solo link"
import LinkHostPropertiesScreen from '../screens/profile/edit/LinkHostPropertiesScreen';
import PropertyDetailScreen from '../screens/property/PropertyDetailScreen';
import BookingRequestScreen from '../screens/bookings/BookingRequestScreen';
import ViewUserProfileScreen from '../screens/profile/ViewUserProfileScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
const LinkOnlyNav = createNativeStackNavigator<LinkOnlyAppStackParamList>();

/** Ref del NavigationContainer: serve alle notifiche push per aprire la schermata collegata */
const navigationRef = createNavigationContainerRef<RootStackParamList>();
/** Ref del NavigationContainer dello stack "solo link" (notifiche push degli utenti "solo link") */
const linkOnlyNavigationRef = createNavigationContainerRef<LinkOnlyAppStackParamList>();

const scheme = config.app.shareScheme || 'nomadiqe';

/**
 * Ritorni dei pagamenti (SPEC §10, P11): `nomadiqe://pay/...` e `nomadiqe://payouts/...`
 * (anche nella forma Expo Go `exp://host/--/pay/...`) appartengono alla sessione di
 * autenticazione aperta da checkoutSheet (WebBrowser.openAuthSessionAsync), che li legge da sé.
 * RootNavigator non deve mai trattarli come deep link (né aprire il flusso ospite).
 */
function isCheckoutReturnUrl(url: string | null): boolean {
  if (!url) return false;
  const lower = url.trim().toLowerCase();
  let path: string;
  if (lower.startsWith(`${scheme.toLowerCase()}://`)) {
    path = lower.slice(scheme.length + 3);
  } else {
    const expoIndex = lower.indexOf('/--/');
    if (expoIndex < 0) return false;
    path = lower.slice(expoIndex + 4);
  }
  path = path.replace(/^\/+/, '');
  return /^(pay|payouts)(\/|\?|#|$)/.test(path);
}

function parsePropertyIdFromUrl(url: string | null): string | null {
  if (!url || isCheckoutReturnUrl(url)) return null;
  const prefix = `${scheme}://property/`;
  if (url.startsWith(prefix)) {
    const id = url.slice(prefix.length).split('?')[0].split('#')[0].trim();
    return id || null;
  }
  return null;
}

/** Testi delle schermate di stato (it/en: le chiavi i18n non coprono ancora questi casi) */
const STATUS_TEXTS = {
  it: {
    errorTitle: 'Impossibile caricare il profilo',
    errorBody: 'Controlla la connessione e riprova. Se il problema continua, esci e accedi di nuovo.',
    retry: 'Riprova',
    logout: 'Esci',
    linkOnlyTitle: 'Accesso dal link condiviso',
    linkOnlyBody:
      'Il tuo account è stato creato da un link condiviso: per ora puoi vedere questa pagina, le tue prenotazioni e il tuo account.',
    linkOnlyResolving: 'Apertura del link…',
    openLink: 'Apri',
    webNote: "Questa pagina si apre in una finestra dentro l'app.",
    invalidTitle: 'Link non più attivo',
    invalidBody:
      "Il link con cui ti sei registrato non è più attivo. Chiedi a chi te l'ha inviato un nuovo link, poi tocca Aggiorna.",
    reload: 'Aggiorna',
    openError: 'Impossibile aprire il link.',
  },
  en: {
    errorTitle: 'Could not load your profile',
    errorBody: 'Check your connection and try again. If the problem persists, sign out and sign in again.',
    retry: 'Try again',
    logout: 'Sign out',
    linkOnlyTitle: 'Access from a shared link',
    linkOnlyBody:
      'Your account was created from a shared link: for now you can view this page, your bookings and your account.',
    linkOnlyResolving: 'Opening the link…',
    openLink: 'Open',
    webNote: 'This page opens in a window inside the app.',
    invalidTitle: 'Link no longer active',
    invalidBody:
      'The link you signed up with is no longer active. Ask the person who sent it for a new link, then tap Refresh.',
    reload: 'Refresh',
    openError: 'Could not open the link.',
  },
} as const;

type StatusTexts = (typeof STATUS_TEXTS)['it'] | (typeof STATUS_TEXTS)['en'];

function useStatusTexts(): StatusTexts {
  const { locale } = useI18n();
  return String(locale).toLowerCase().startsWith('it') ? STATUS_TEXTS.it : STATUS_TEXTS.en;
}

function StatusScreen({
  title,
  body,
  detail,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
  tertiaryLabel,
  onTertiary,
  busy,
  extraActions,
}: {
  title: string;
  body: string;
  detail?: string | null;
  /** Senza etichetta (o con busy) il bottone principale non compare */
  primaryLabel?: string;
  onPrimary?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  tertiaryLabel?: string;
  onTertiary?: () => void;
  /** true → indicatore di caricamento al posto del bottone principale */
  busy?: boolean;
  /** Azioni aggiuntive (es. "Le mie prenotazioni", "Account" degli utenti "solo link"), prima di Esci */
  extraActions?: ReadonlyArray<{ label: string; onPress: () => void }>;
}) {
  const { isDark } = useTheme();
  const palette = isDark ? theme.colors.dark : theme.colors.light;
  return (
    <View style={[statusStyles.container, { backgroundColor: palette.background }]}>
      <Image source={require('../../assets/icon.png')} style={statusStyles.logo} resizeMode="contain" />
      <Text style={[statusStyles.title, { color: palette.label }]}>{title}</Text>
      <Text style={[statusStyles.body, { color: palette.secondaryLabel }]}>{body}</Text>
      {detail ? (
        <Text style={[statusStyles.detail, { color: palette.tertiaryLabel }]} numberOfLines={3}>
          {detail}
        </Text>
      ) : null}
      {busy ? (
        <ActivityIndicator style={statusStyles.busy} color={theme.colors.primary.blue} />
      ) : primaryLabel && onPrimary ? (
        <TouchableOpacity style={statusStyles.primaryButton} onPress={onPrimary} accessibilityRole="button">
          <Text style={statusStyles.primaryText}>{primaryLabel}</Text>
        </TouchableOpacity>
      ) : null}
      {secondaryLabel && onSecondary ? (
        <TouchableOpacity style={statusStyles.secondaryButton} onPress={onSecondary} accessibilityRole="button">
          <Text style={[statusStyles.secondaryText, { color: theme.colors.primary.blue }]}>{secondaryLabel}</Text>
        </TouchableOpacity>
      ) : null}
      {extraActions?.map((action) => (
        <TouchableOpacity
          key={action.label}
          style={statusStyles.secondaryButton}
          onPress={action.onPress}
          accessibilityRole="button"
        >
          <Text style={[statusStyles.secondaryText, { color: theme.colors.primary.blue }]}>{action.label}</Text>
        </TouchableOpacity>
      ))}
      {tertiaryLabel && onTertiary ? (
        <TouchableOpacity style={statusStyles.secondaryButton} onPress={onTertiary} accessibilityRole="button">
          <Text style={[statusStyles.secondaryText, { color: palette.secondaryLabel }]}>{tertiaryLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** Profilo non caricato (rete/server/401): riprova o esci. NON manda all'onboarding. */
function ProfileErrorScreen() {
  const { profileError, refreshProfile, signOut } = useAuth();
  const texts = useStatusTexts();
  return (
    <StatusScreen
      title={texts.errorTitle}
      body={texts.errorBody}
      detail={profileError}
      primaryLabel={texts.retry}
      onPrimary={() => {
        refreshProfile().catch(() => {});
      }}
      secondaryLabel={texts.logout}
      onSecondary={() => {
        safeSignOut(signOut);
      }}
    />
  );
}

/** Pagina del sito nel browser in-app (sheet di sistema, l'utente resta nell'app). */
async function openInAppBrowser(url: string, errorMessage: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url, {
      presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      dismissButtonStyle: 'close',
    });
  } catch (_) {
    Alert.alert(errorMessage);
  }
}

/** Destinazioni con una schermata nativa nello stack "solo link". */
type NativeLinkTarget = Extract<LinkOnlyTarget, { kind: 'property' | 'profile' | 'hostProperties' }>;

function isNativeLinkTarget(target: LinkOnlyTarget): target is NativeLinkTarget {
  return target.kind === 'property' || target.kind === 'profile' || target.kind === 'hostProperties';
}

/**
 * Base degli utenti "solo link" (LinkOnlyStack 'LinkOnlyHome', params { path }), come LinkOnlyGate
 * del sito: risolve link_only_path e apre UNA volta la schermata nativa con navigate (non replace:
 * la base resta sotto, così l'indietro della scheda struttura torna qui). Pulsanti: Apri (di nuovo),
 * Aggiorna (ricarica il profilo: se l'admin toglie il limite si passa all'app completa), Esci.
 * /services/<id> e i percorsi sconosciuti si aprono solo su richiesta, nel browser in-app.
 * P11 PR-2: anche "Le mie prenotazioni" (MyBookings) e "Account" (LinkOnlyAccount). La destinazione
 * di un link breve risolta qui viene ricordata (rememberLinkOnlyTarget): la chat la usa per sapere
 * chi è l'host del link senza chiedere di nuovo il redirect al sito (un altro clic contato).
 */
function LinkOnlyHomeScreen({ navigation, route }: LinkOnlyAppScreenProps<'LinkOnlyHome'>) {
  const { refreshProfile, signOut } = useAuth();
  const texts = useStatusTexts();
  const rt = useRevenueT();
  const path = route.params.path;
  const [target, setTarget] = useState<LinkOnlyTarget | null>(null);
  const autoOpenedRef = useRef(false);

  // Percorso → destinazione (i link brevi /r, /j, /c seguono il redirect pubblico del sito)
  useEffect(() => {
    let cancelled = false;
    const parsed = parseLinkOnlyPath(path);
    if (parsed.kind !== 'shareLink') {
      setTarget(parsed);
      return;
    }
    const remembered = getRememberedLinkOnlyTarget(path);
    if (remembered) {
      setTarget(remembered);
      return;
    }
    setTarget(null);
    resolveShareLink(parsed.path)
      .then((resolved) => {
        // Solo le destinazioni native (struttura, profilo, strutture dell'host): un ripiego sul
        // sito (rete assente) non va ricordato
        if (isNativeLinkTarget(resolved)) rememberLinkOnlyTarget(path, resolved);
        return resolved;
      })
      .catch((): LinkOnlyTarget => ({ kind: 'web', url: `${config.website.baseUrl}${parsed.path}` }))
      .then((resolved) => {
        if (!cancelled) setTarget(resolved);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  const accountActions = [
    { label: rt('onboarding.linkOnlyMyBookings'), onPress: () => navigation.navigate('MyBookings') },
    { label: rt('onboarding.linkOnlyAccount'), onPress: () => navigation.navigate('LinkOnlyAccount') },
  ];

  const openTarget = useCallback(
    (t: LinkOnlyTarget) => {
      switch (t.kind) {
        case 'property':
          // refSlug (link /r/<slug>) fino alla richiesta di prenotazione: attribuzione al creator
          navigation.navigate('PropertyDetail', {
            propertyId: t.propertyId,
            ...(t.refSlug ? { refSlug: t.refSlug } : {}),
          });
          return;
        case 'profile':
          navigation.navigate('UserProfile', { userId: t.userId });
          return;
        case 'hostProperties':
          navigation.navigate('AccountLinkHostProperties', {
            hostId: t.hostId,
            ...(t.refSlug ? { refSlug: t.refSlug } : {}),
          });
          return;
        case 'service':
        case 'web':
          openInAppBrowser(t.url, texts.openError);
          return;
        default:
          return;
      }
    },
    [navigation, texts.openError]
  );

  // Apertura automatica, una sola volta, delle destinazioni native
  useEffect(() => {
    if (!target || autoOpenedRef.current || !isNativeLinkTarget(target)) return;
    autoOpenedRef.current = true;
    openTarget(target);
  }, [target, openTarget]);

  const reload = () => {
    refreshProfile().catch(() => {});
  };
  const logout = () => {
    safeSignOut(signOut);
  };

  if (!target) {
    return (
      <StatusScreen
        title={texts.linkOnlyTitle}
        body={texts.linkOnlyResolving}
        busy
        extraActions={accountActions}
        tertiaryLabel={texts.logout}
        onTertiary={logout}
      />
    );
  }

  if (target.kind === 'invalid') {
    return (
      <StatusScreen
        title={texts.invalidTitle}
        body={texts.invalidBody}
        primaryLabel={texts.reload}
        onPrimary={reload}
        extraActions={accountActions}
        tertiaryLabel={texts.logout}
        onTertiary={logout}
      />
    );
  }

  const opensInBrowser = target.kind === 'service' || target.kind === 'web';
  return (
    <StatusScreen
      title={texts.linkOnlyTitle}
      body={texts.linkOnlyBody}
      detail={opensInBrowser ? texts.webNote : null}
      primaryLabel={texts.openLink}
      onPrimary={() => openTarget(target)}
      secondaryLabel={texts.reload}
      onSecondary={reload}
      extraActions={accountActions}
      tertiaryLabel={texts.logout}
      onTertiary={logout}
    />
  );
}

/** Stessi nomi dello stack Esplora: PropertyDetailScreen naviga verso 'UserProfile' e 'BookingRequest'. */
function LinkOnlyPropertyDetailScreen(props: LinkOnlyAppScreenProps<'PropertyDetail'>) {
  return <PropertyDetailScreen {...(props as unknown as ExploreScreenProps<'PropertyDetail'>)} />;
}

/** Alias 'ProfilePropertyDetail' (BookingDetailScreen apre la struttura con il nome dello stack Profilo). */
function LinkOnlyProfilePropertyDetailScreen(props: LinkOnlyAppScreenProps<'ProfilePropertyDetail'>) {
  return <PropertyDetailScreen {...(props as unknown as ExploreScreenProps<'PropertyDetail'>)} />;
}

/**
 * Senza tab (getParent() undefined) BookingRequestScreen mostra solo OK dopo l'invio e dice che la
 * risposta dell'host arriva via email; le prenotazioni restano raggiungibili dalla base
 * ("Le mie prenotazioni") e la chat con l'host da MyBookings / BookingDetail.
 */
function LinkOnlyBookingRequestScreen(props: LinkOnlyAppScreenProps<'BookingRequest'>) {
  return <BookingRequestScreen {...(props as unknown as ExploreScreenProps<'BookingRequest'>)} />;
}

/**
 * Profilo dell'host: gli helper di ViewUserProfileScreen aprono solo le rotte presenti qui
 * ("Scrivi" → 'Conversation', limitata ai propri host da LinkOnlyConversationScreen).
 */
function LinkOnlyUserProfileScreen(props: LinkOnlyAppScreenProps<'UserProfile'>) {
  return <ViewUserProfileScreen {...(props as unknown as ProfileScreenProps<'ViewUserProfile'>)} />;
}

/** Stack locale degli utenti "solo link" (montato in un NavigationContainer separato da Main). */
function LinkOnlyStack({ path }: { path: string }) {
  return (
    <LinkOnlyNav.Navigator
      screenOptions={{ headerShown: false, animation: 'slide_from_right' }}
      initialRouteName="LinkOnlyHome"
    >
      <LinkOnlyNav.Screen name="LinkOnlyHome" component={LinkOnlyHomeScreen} initialParams={{ path }} />
      <LinkOnlyNav.Screen name="AccountLinkHostProperties" component={LinkHostPropertiesScreen} />
      {/* Solo gesto dal bordo, come in Esplora: galleria e calendario scorrono in orizzontale */}
      <LinkOnlyNav.Screen
        name="PropertyDetail"
        component={LinkOnlyPropertyDetailScreen}
        options={{ gestureEnabled: true }}
      />
      <LinkOnlyNav.Screen name="BookingRequest" component={LinkOnlyBookingRequestScreen} />
      <LinkOnlyNav.Screen name="UserProfile" component={LinkOnlyUserProfileScreen} />
      {/* P11 PR-2 (SPEC §10 n. 5 e n. 46): prenotazioni, chat con i propri host, account */}
      <LinkOnlyNav.Screen name="MyBookings" component={LinkOnlyBookingsScreen} />
      <LinkOnlyNav.Screen name="BookingDetail" component={LinkOnlyBookingDetailScreen} />
      <LinkOnlyNav.Screen name="Conversation" component={LinkOnlyConversationScreen} />
      <LinkOnlyNav.Screen
        name="ProfilePropertyDetail"
        component={LinkOnlyProfilePropertyDetailScreen}
        options={{ gestureEnabled: true }}
      />
      <LinkOnlyNav.Screen name="LinkOnlyAccount" component={LinkOnlyAccountScreen} />
    </LinkOnlyNav.Navigator>
  );
}

export function RootNavigator() {
  const { user, profile, loading, profileStatus, permissions } = useAuth();
  const [initialGuestPropertyId, setInitialGuestPropertyId] = useState<string | null>(null);

  useEffect(() => {
    Linking.getInitialURL()
      .then((url) => {
        // pay/… e payouts/…: ritorno del pagamento, gestito dalla sessione di checkoutSheet
        if (isCheckoutReturnUrl(url ?? null)) return;
        const id = parsePropertyIdFromUrl(url ?? null);
        if (id) setInitialGuestPropertyId(id);
      })
      .catch(() => {});
  }, []);

  // Accettazione dei Termini (App Store 1.2): letta da AsyncStorage per l'utente loggato
  const terms = useTermsAcceptance(user?.id ?? null);

  // Loggato ma profilo non ancora arrivato: splash (evita il lampo dell'onboarding)
  const waitingProfile = !!user && !profile && (profileStatus === 'idle' || profileStatus === 'loading');
  // Loggato ma accettazione ancora in lettura (pochi ms; max 3 s se lo storage non risponde)
  const waitingTerms = !!user && terms.status === 'loading';
  const isLoading = Boolean(loading) || waitingProfile || waitingTerms;

  // Notifiche push: registrazione del token dopo il login e apertura della schermata al tocco.
  // Attive con l'app principale o con lo stack "solo link" montato (profilo pronto, Termini
  // accettati, niente onboarding). Utenti "solo link": ref del loro NavigationContainer e tocchi
  // limitati alle schermate di LinkOnlyStack (SPEC §10 n. 5)
  const [navigationReadyKey, setNavigationReadyKey] = useState(0);
  const pushLinkOnly = !!user && !!profile && !!getLinkOnlyPath(profile);
  const pushActive =
    !!user &&
    !!profile &&
    profileStatus === 'ready' &&
    !isLoading &&
    terms.status === 'accepted' &&
    (pushLinkOnly || !needsOnboarding(profile));
  usePushNotifications({
    userId: user?.id ?? null,
    active: pushActive,
    navigationRef: pushLinkOnly ? linkOnlyNavigationRef : navigationRef,
    navigationReadyKey,
    permissions,
    linkOnly: pushLinkOnly,
  });
  const onNavigationReady = useCallback(() => setNavigationReadyKey((k) => k + 1), []);

  if (isLoading) {
    return (
      <View style={loadingStyles.container}>
        <Image
          source={require('../../assets/icon.png')}
          style={loadingStyles.logo}
          resizeMode="contain"
        />
        <Text style={loadingStyles.title}>Nomadiqe</Text>
      </View>
    );
  }

  // Profilo non caricato: errore con "Riprova" (NON onboarding)
  if (user && profileStatus === 'error' && !profile) {
    return <ProfileErrorScreen />;
  }

  // Termini + Privacy + Regole della community da accettare (una volta per utente + versione),
  // prima dell'accesso "solo link", dell'onboarding e dell'app principale (App Store 1.2: anche gli
  // utenti "solo link" vedono contenuti degli utenti). accept() sblocca sempre, anche se lo storage fallisce
  if (user && terms.status === 'required') {
    return <TermsAcceptanceScreen onAccept={terms.accept} />;
  }

  // Accesso limitato al link condiviso (come LinkOnlyGate del sito): stack locale nativo.
  // key = percorso: se link_only_path cambia (Aggiorna) lo stack riparte dalla nuova base.
  const linkOnlyPath = user ? getLinkOnlyPath(profile) : null;
  if (user && linkOnlyPath) {
    return (
      <>
        <NavigationContainer key={linkOnlyPath} ref={linkOnlyNavigationRef} onReady={onNavigationReady}>
          <LinkOnlyStack path={linkOnlyPath} />
        </NavigationContainer>
        <LegalUpdateGate />
      </>
    );
  }

  const showOnboarding = !!user && needsOnboarding(profile);
  const initialTab = getInitialMainTab(profile, permissions);

  const screenOptions = { headerShown: false as const };
  const showGuestFlow = !user && initialGuestPropertyId;

  // Documenti legali aggiornati (P10): solo nell'app principale (l'onboarding ha le sue accettazioni)
  const showLegalGate = !!user && !showOnboarding;

  return (
    <>
      <NavigationContainer ref={navigationRef} onReady={onNavigationReady}>
        <Stack.Navigator screenOptions={screenOptions}>
          {!user ? (
            showGuestFlow ? (
              <Stack.Screen
                name="GuestStack"
                component={GuestStack}
                initialParams={{ propertyId: initialGuestPropertyId }}
              />
            ) : (
              <Stack.Screen name="Auth" component={AuthStack} />
            )
          ) : showOnboarding ? (
            // Ruolo assente o onboarding non completato (profilo assente → set-role lo crea)
            <Stack.Screen name="Onboarding" component={OnboardingStack} />
          ) : (
            // Authenticated and onboarded - Show Main app (tab iniziale secondo i toggle admin)
            <>
              <Stack.Screen name="Main" component={MainTabs} initialParams={{ screen: initialTab }} />
              {/* Modal screens */}
              <Stack.Screen
                name="CreatePost"
                component={CreatePostScreen}
                options={{
                  presentation: 'fullScreenModal',
                  animation: 'slide_from_bottom',
                }}
              />
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>
      {showLegalGate ? <LegalUpdateGate /> : null}
    </>
  );
}

const loadingStyles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  logo: {
    width: 120,
    height: 120,
    marginBottom: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#000',
  },
});

const statusStyles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  logo: {
    width: 88,
    height: 88,
    marginBottom: 24,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 12,
  },
  body: {
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 12,
  },
  detail: {
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 12,
  },
  busy: {
    marginTop: 20,
    marginBottom: 8,
  },
  primaryButton: {
    marginTop: 12,
    alignSelf: 'stretch',
    backgroundColor: theme.colors.primary.blue,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButton: {
    marginTop: 8,
    alignSelf: 'stretch',
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryText: {
    fontSize: 16,
    fontWeight: '500',
  },
});
