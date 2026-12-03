/**
 * Pagamenti (ProfileStack 'AccountPayouts', params { autoStart? }): collegamento dell'account
 * Stripe Connect nell'app (SPEC §0.6 "Connect onboarding", §11 P4). Sostituisce "Attiva i
 * pagamenti dal tuo profilo sul sito" e la destinazione /profile?stripe=setup della notifica
 * "Pagamenti approvati" (con autoStart la configurazione parte da sola se l'account non è ancora
 * collegato, come il sito).
 * Card condivisa: components/payments/StripePayoutsCard (GET /api/stripe/connect-status,
 * POST /api/stripe/create-connect-account con ritorno nell'app). Nuovi account: host e jolly
 * (creator in PR-2: la card mostra "a breve", un account creator già esistente resta visibile).
 */

import React, { useCallback, useState } from 'react';
import { ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { StripePayoutsCard } from '../../../components/payments/StripePayoutsCard';
import { useAuth } from '../../../contexts/AuthContext';
import { theme } from '../../../theme';
import { useRevenueT } from '../../../i18n/revenue';
import type { LegacyPayoutStatus } from '../../../services/payouts.service';
import type { ProfileScreenProps } from '../../../types/navigation';
import { EmptyState, Notice, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

const PAYOUT_ROLES = new Set(['host', 'creator', 'jolly']);

export default function PayoutsScreen({ navigation, route }: ProfileScreenProps<'AccountPayouts'>) {
  const { profile, refreshProfile } = useAuth();
  const p = useBookingPalette();
  const t = useRevenueT();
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
    (s: LegacyPayoutStatus) => {
      if (s.hasAccount && s.onboardingComplete && profile?.stripe_onboarding_complete !== true) {
        refreshProfile().catch(() => {});
      }
    },
    [profile?.stripe_onboarding_complete, refreshProfile]
  );

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('payouts.payoutsTitle')} onBack={() => navigation.goBack()} />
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
            <StripePayoutsCard
              refreshKey={refreshKey}
              autoStart={autoStart}
              onStatusChange={onStatusChange}
              description={role === 'jolly' ? t('payouts.cardDescJolly') : undefined}
            />
            <Notice icon="information-circle-outline" tone="info">
              {t('payouts.screenInfo')}
            </Notice>
          </>
        ) : (
          <EmptyState icon="card-outline" text={t('payouts.notAvailable')} hint={t('payouts.notAvailableHint')} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
