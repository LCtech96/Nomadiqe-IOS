/**
 * STUB (P0) della rotta 'JollyServiceDetail' (stack Profilo, Esplora e Home), registrata in
 * navigation/revenueRoutes.tsx. Passa a P7 (SPEC §7, D4): scheda pubblica del servizio jolly
 * con prenotazione e pagamento.
 */

import React from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useRevenueT } from '../../../i18n/revenue';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

export default function JollyServiceDetailScreen({ navigation }: RevenueScreenProps<'JollyServiceDetail'>) {
  const t = useRevenueT();
  const p = useBookingPalette();
  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('jolly.serviceDetailTitle')} onBack={goBack} />
      <ScrollView contentContainerStyle={bookingStyles.scroll}>
        <EmptyState icon="construct-outline" text={t('common.comingSoon')} hint={t('common.comingSoonHint')} />
      </ScrollView>
    </SafeAreaView>
  );
}
