/**
 * STUB (P0) della rotta 'AdminDeposits' (stack Profilo), registrata in navigation/revenueRoutes.tsx.
 * Passa a P9 (SPEC §9.2): code delle cauzioni delle collaborazioni (filtro facoltativo `queue`).
 */

import React from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useRevenueT } from '../../../i18n/revenue';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';
import { useIsAdmin } from '../components/AdminUI';

export default function AdminDepositsScreen({ navigation }: RevenueScreenProps<'AdminDeposits'>) {
  const t = useRevenueT();
  const p = useBookingPalette();
  const isAdmin = useIsAdmin();
  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('admin.depositsTitle')} onBack={goBack} />
      <ScrollView contentContainerStyle={bookingStyles.scroll}>
        {isAdmin ? (
          <EmptyState icon="construct-outline" text={t('common.comingSoon')} hint={t('common.comingSoonHint')} />
        ) : (
          <EmptyState icon="lock-closed-outline" text={t('admin.adminOnly')} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
