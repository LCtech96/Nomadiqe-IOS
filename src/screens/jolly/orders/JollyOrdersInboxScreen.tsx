/**
 * STUB (P0) della rotta 'JollyOrdersInbox' (stack Profilo), registrata in navigation/revenueRoutes.tsx.
 * Passa a P7 (SPEC §7.2, §10 n. 42): ordini ricevuti dal jolly (accetta, rifiuta, preventivo).
 */

import React from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useRevenueT } from '../../../i18n/revenue';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

export default function JollyOrdersInboxScreen({ navigation }: RevenueScreenProps<'JollyOrdersInbox'>) {
  const t = useRevenueT();
  const p = useBookingPalette();
  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('jolly.ordersInboxTitle')} onBack={goBack} />
      <ScrollView contentContainerStyle={bookingStyles.scroll}>
        <EmptyState icon="construct-outline" text={t('common.comingSoon')} hint={t('common.comingSoonHint')} />
      </ScrollView>
    </SafeAreaView>
  );
}
