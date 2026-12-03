/**
 * STUB (P0) della rotta 'TravelerProfilePrompt' (stack Profilo), registrata in navigation/revenueRoutes.tsx.
 * Passa a P11 (SPEC §10 n. 9): richiesta una tantum (saltabile) di completare il profilo del viaggiatore.
 */

import React from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useRevenueT } from '../../i18n/revenue';
import type { RevenueScreenProps } from '../../types/navigation.revenue';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

export default function TravelerProfilePromptScreen({ navigation }: RevenueScreenProps<'TravelerProfilePrompt'>) {
  const t = useRevenueT();
  const p = useBookingPalette();
  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('onboarding.travelerProfilePromptTitle')} onBack={goBack} />
      <ScrollView contentContainerStyle={bookingStyles.scroll}>
        <EmptyState icon="construct-outline" text={t('common.comingSoon')} hint={t('common.comingSoonHint')} />
      </ScrollView>
    </SafeAreaView>
  );
}
