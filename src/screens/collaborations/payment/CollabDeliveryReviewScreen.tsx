/**
 * STUB (P0) della rotta 'CollabDeliveryReview' (stack Profilo), registrata in navigation/revenueRoutes.tsx.
 * Passa a P5 (SPEC §6.7, §6.8): l'host conferma, contesta o proroga la consegna.
 */

import React from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useRevenueT } from '../../../i18n/revenue';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

export default function CollabDeliveryReviewScreen({ navigation }: RevenueScreenProps<'CollabDeliveryReview'>) {
  const t = useRevenueT();
  const p = useBookingPalette();
  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('collab.deliveryReviewScreenTitle')} onBack={goBack} />
      <ScrollView contentContainerStyle={bookingStyles.scroll}>
        <EmptyState icon="construct-outline" text={t('common.comingSoon')} hint={t('common.comingSoonHint')} />
      </ScrollView>
    </SafeAreaView>
  );
}
