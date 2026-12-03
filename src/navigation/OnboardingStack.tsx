/**
 * Onboarding Stack Navigation
 * Stack per onboarding e selezione ruolo (API del sito: /api/onboarding/*, vedi services/onboarding.service.ts)
 *
 * Flusso:
 *   Welcome → (ruolo già assegnato? salta) RoleSelection (ruoli da GET /api/onboarding/allowed-roles)
 *   traveler → ProfileCompletion (complete-traveler-profile) → app
 *   jolly    → ProfileCompletion → JollyOnboarding (primo servizio con JollyServiceForm,
 *              POST /api/onboarding/jolly/submit) → app con il banner "in attesa di approvazione"
 *   creator  → ProfileCompletion → CreatorOnboarding (creator/state + social) → app
 *   host     → ProfileCompletion → tipo struttura → info → servizi → foto → collaborazioni
 *              → KOL&BED → prezzo (POST /api/properties/create) → HostOnboarding
 *              (POST /api/onboarding/host/complete) → HostInReview → app
 * JollySubcategory resta registrata ma è fuori dal flusso (jolly_subcategory non esiste in produzione).
 *
 * SPEC §10 PR-1 (P11):
 *  - n. 44: ogni schermata ha in alto a destra il menu "…" (OnboardingExitMenu: Esci, Elimina
 *    account), aggiunto con `screenLayout` senza toccare le singole schermate;
 *  - n. 16: lo stato del wizard host è salvato per utente (PropertyOnboardingProvider persistKey);
 *    all'avvio un host con una struttura già creata (stato salvato o strutture sul server) riparte
 *    da HostOnboarding, un host con onboarding_step ≥ 6 non completato da HostInReview;
 *  - n. 33: JollyServiceForm / JollyServiceCatalog (schermate del pacchetto jolly) sono montate
 *    anche qui, così il jolly crea il primo servizio prima dell'invio.
 */

import React, { useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ProfileStackParamList } from '../types/navigation';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  PropertyOnboardingProvider,
  hostOnboardingPersistKey,
  readPersistedPropertyOnboarding,
} from '../contexts/PropertyOnboardingContext';
import { PropertiesService } from '../services/properties.service';
import { isOnboardingCompleted } from '../types/user';
import type { UserProfile } from '../types';
import { theme } from '../theme';
import { OnboardingExitMenu } from '../components/onboarding/OnboardingExitMenu';

import WelcomeScreen from '../screens/onboarding/WelcomeScreen';
import RoleSelectionScreen from '../screens/onboarding/RoleSelectionScreen';
import JollySubcategoryScreen from '../screens/onboarding/JollySubcategoryScreen';
import ProfileCompletionScreen from '../screens/onboarding/ProfileCompletionScreen';
import HostPropertyTypeSelectionScreen from '../screens/onboarding/HostPropertyTypeSelectionScreen';
import HostPropertyBasicInfoScreen from '../screens/onboarding/HostPropertyBasicInfoScreen';
import HostPropertyAmenitiesScreen from '../screens/onboarding/HostPropertyAmenitiesScreen';
import HostPropertyPhotosScreen from '../screens/onboarding/HostPropertyPhotosScreen';
import HostCollaborationSettingsScreen from '../screens/onboarding/HostCollaborationSettingsScreen';
import HostKolbedProgramScreen from '../screens/onboarding/HostKolbedProgramScreen';
import HostBasePriceScreen from '../screens/onboarding/HostBasePriceScreen';
import HostOnboardingScreen from '../screens/onboarding/HostOnboardingScreen';
import HostInReviewScreen, { type HostOnboardingRouteParams } from '../screens/onboarding/HostInReviewScreen';
import CreatorOnboardingScreen from '../screens/onboarding/CreatorOnboardingScreen';
import JollyOnboardingScreen from '../screens/onboarding/JollyOnboardingScreen';
import JollyServiceFormScreen from '../screens/jolly/JollyServiceFormScreen';
import JollyServiceCatalogScreen from '../screens/jolly/JollyServiceCatalogScreen';

/** Rotte dello stack: onboarding + HostInReview + creazione del primo servizio jolly. */
export type OnboardingRoutes = HostOnboardingRouteParams &
  Pick<ProfileStackParamList, 'JollyServiceForm' | 'JollyServiceCatalog'>;

type InitialRoute = 'Welcome' | 'HostOnboarding' | 'HostInReview';

const Stack = createNativeStackNavigator<OnboardingRoutes>();

/** Oltre questo tempo si parte comunque dal Welcome (rete lenta / storage che non risponde). */
const INITIAL_ROUTE_TIMEOUT_MS = 4000;

/** Schermate con una propria intestazione completa (sottoflussi): niente menu "…". */
const ROUTES_WITHOUT_EXIT_MENU: ReadonlySet<string> = new Set(['JollyServiceForm', 'JollyServiceCatalog']);

/** Da dove riprendere l'onboarding host (SPEC §10 n. 16). Non lancia mai. */
async function resolveInitialRoute(profile: UserProfile | null, userId: string | null): Promise<InitialRoute> {
  if (!profile || !userId) return 'Welcome';
  const role = String(profile.role ?? '').trim().toLowerCase();
  if (role !== 'host' || isOnboardingCompleted(profile)) return 'Welcome';

  const step = Number(profile.onboarding_step);
  if (Number.isFinite(step) && step >= 6) return 'HostInReview';

  const saved = await readPersistedPropertyOnboarding(hostOnboardingPersistKey(userId));
  if (saved?.propertyId) return 'HostOnboarding';

  try {
    const properties = await PropertiesService.getPropertiesByHost(userId);
    if (properties.length > 0) return 'HostOnboarding';
  } catch {
    // strutture non lette: si riparte dal Welcome (HostBasePrice non ricrea se c'è propertyId)
  }
  return 'Welcome';
}

export function OnboardingStack() {
  const { user, profile } = useAuth();
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const userId = user?.id ?? null;
  const persistKey = userId ? hostOnboardingPersistKey(userId) : null;

  const [initialRoute, setInitialRoute] = useState<InitialRoute | null>(null);
  /** Il punto di partenza si calcola una volta: i refresh del profilo non rimontano lo stack */
  const resolvedForRef = useRef<string | null | undefined>(undefined);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  useEffect(() => {
    if (resolvedForRef.current === userId) return;
    resolvedForRef.current = userId;
    setInitialRoute(null);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<InitialRoute>((resolve) => {
      timer = setTimeout(() => resolve('Welcome'), INITIAL_ROUTE_TIMEOUT_MS);
    });
    Promise.race([resolveInitialRoute(profileRef.current, userId), timeout])
      .catch((): InitialRoute => 'Welcome')
      .then((route) => {
        if (timer) clearTimeout(timer);
        // Si applica solo se l'utente è ancora quello per cui è stato calcolato
        if (resolvedForRef.current === userId) setInitialRoute(route);
      });
  }, [userId]);

  if (!initialRoute) {
    return (
      <View
        style={[
          styles.loading,
          { backgroundColor: isDark ? theme.colors.dark.background : theme.colors.light.background },
        ]}
      >
        <ActivityIndicator color={theme.colors.primary.blue} />
      </View>
    );
  }

  return (
    // Stato del wizard struttura host condiviso tra le schermate Host* (salvato per utente)
    <PropertyOnboardingProvider persistKey={persistKey}>
      <Stack.Navigator
        initialRouteName={initialRoute}
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
        }}
        screenLayout={({ children, route }) => (
          <View style={styles.layout}>
            {children}
            {ROUTES_WITHOUT_EXIT_MENU.has(route.name) ? null : (
              <View pointerEvents="box-none" style={[styles.exitMenu, { top: insets.top + theme.spacing.sm }]}>
                <OnboardingExitMenu />
              </View>
            )}
          </View>
        )}
      >
        <Stack.Screen name="Welcome" component={WelcomeScreen} />
        <Stack.Screen name="RoleSelection" component={RoleSelectionScreen} />
        <Stack.Screen name="JollySubcategory" component={JollySubcategoryScreen} />
        <Stack.Screen name="ProfileCompletion" component={ProfileCompletionScreen} />
        <Stack.Screen name="HostPropertyTypeSelection" component={HostPropertyTypeSelectionScreen} />
        <Stack.Screen name="HostPropertyBasicInfo" component={HostPropertyBasicInfoScreen} />
        <Stack.Screen name="HostPropertyAmenities" component={HostPropertyAmenitiesScreen} />
        <Stack.Screen name="HostPropertyPhotos" component={HostPropertyPhotosScreen} />
        <Stack.Screen name="HostCollaborationSettings" component={HostCollaborationSettingsScreen} />
        <Stack.Screen name="HostKolbedProgram" component={HostKolbedProgramScreen} />
        <Stack.Screen name="HostBasePrice" component={HostBasePriceScreen} />
        <Stack.Screen name="HostOnboarding" component={HostOnboardingScreen} />
        <Stack.Screen name="HostInReview" component={HostInReviewScreen} options={{ gestureEnabled: false }} />
        <Stack.Screen name="CreatorOnboarding" component={CreatorOnboardingScreen} />
        <Stack.Screen name="JollyOnboarding" component={JollyOnboardingScreen} />
        <Stack.Screen name="JollyServiceForm" component={JollyServiceFormScreen} />
        <Stack.Screen name="JollyServiceCatalog" component={JollyServiceCatalogScreen} />
      </Stack.Navigator>
    </PropertyOnboardingProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  layout: { flex: 1 },
  exitMenu: {
    position: 'absolute',
    right: theme.spacing.screenPadding,
  },
});
