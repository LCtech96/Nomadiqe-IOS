/**
 * Disponibilità del servizio (ProfileStack 'JollyServiceAvailability',
 * params { serviceId, packageId?, title? }).
 * SEGNAPOSTO della fondazione: la rotta è registrata, l'implementazione arriva dall'area jolly-services.
 */

import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ProfileScreenProps } from '../../types/navigation';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

export default function JollyServiceAvailabilityScreen({
  navigation,
  route,
}: ProfileScreenProps<'JollyServiceAvailability'>) {
  const p = useBookingPalette();
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={route.params.title || 'Disponibilità'} onBack={() => navigation.goBack()} />
      <View style={bookingStyles.centered}>
        <EmptyState icon="construct-outline" text="In arrivo" hint="Questa sezione sarà presto disponibile nell'app." />
      </View>
    </SafeAreaView>
  );
}
