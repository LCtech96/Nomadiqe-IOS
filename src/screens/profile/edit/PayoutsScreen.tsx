/**
 * Pagamenti (ProfileStack 'AccountPayouts', params { autoStart? }): collegamento dell'account
 * Stripe Connect per host, creator e jolly, nell'app. Sostituisce "Attiva i pagamenti dal tuo
 * profilo sul sito" e la destinazione /profile?stripe=setup della notifica "Pagamenti approvati"
 * (con autoStart la configurazione parte da sola se l'account non è ancora collegato, come il sito).
 * Card condivisa: components/payments/StripePayoutsCard (API /api/stripe/create-connect-account,
 * /api/stripe/check-onboarding, /api/profile/me con il Bearer dell'app).
 */

import React, { useCallback, useState } from 'react';
import { ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { StripePayoutsCard } from '../../../components/payments/StripePayoutsCard';
import { useAuth } from '../../../contexts/AuthContext';
import { theme } from '../../../theme';
import type { PayoutStatus } from '../../../services/jollyServices.service';
import type { ProfileScreenProps } from '../../../types/navigation';
import { EmptyState, Notice, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

const TEXTS = {
  title: 'Pagamenti',
  info: 'I pagamenti dei clienti arrivano direttamente sul tuo account Stripe. La configurazione si fa sulla pagina sicura di Stripe e poi torni nell\'app.',
  notAvailable: 'Pagamenti non disponibili',
  notAvailableHint: 'Il collegamento a Stripe è riservato a host, creator e jolly.',
};

const PAYOUT_ROLES = new Set(['host', 'creator', 'jolly']);

export default function PayoutsScreen({ navigation, route }: ProfileScreenProps<'AccountPayouts'>) {
  const { profile, refreshProfile } = useAuth();
  const p = useBookingPalette();
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const autoStart = route.params?.autoStart === true;
  const role = String(profile?.role ?? '').trim().toLowerCase();
  const allowed = PAYOUT_ROLES.has(role);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    setRefreshKey((k) => k + 1);
    try {
      await refreshProfile();
    } catch {
      // lo stato della card si ricarica comunque
    } finally {
      setRefreshing(false);
    }
  }, [refreshProfile]);

  // A configurazione completata il profilo dell'app si allinea (prenotazioni: "Accetta e invia link")
  const onStatusChange = useCallback(
    (s: PayoutStatus) => {
      if (s.hasAccount && s.onboardingComplete && profile?.stripe_onboarding_complete !== true) {
        refreshProfile().catch(() => {});
      }
    },
    [profile?.stripe_onboarding_complete, refreshProfile]
  );

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} />
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={
          allowed ? (
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />
          ) : undefined
        }
      >
        {allowed ? (
          <>
            <StripePayoutsCard refreshKey={refreshKey} autoStart={autoStart} onStatusChange={onStatusChange} />
            <Notice icon="information-circle-outline" tone="info">
              {TEXTS.info}
            </Notice>
          </>
        ) : (
          <EmptyState icon="card-outline" text={TEXTS.notAvailable} hint={TEXTS.notAvailableHint} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
