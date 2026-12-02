/**
 * Crea / modifica servizio jolly (ProfileStack 'JollyServiceForm', params { serviceId?: string } | undefined).
 * SEGNAPOSTO della fondazione: la rotta è registrata, l'implementazione arriva dall'area jolly-services.
 */

import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ProfileScreenProps } from '../../types/navigation';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

export default function JollyServiceFormScreen({ navigation, route }: ProfileScreenProps<'JollyServiceForm'>) {
  const p = useBookingPalette();
  const title = route.params?.serviceId ? 'Modifica servizio' : 'Nuovo servizio';
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={title} onBack={() => navigation.goBack()} />
      <View style={bookingStyles.centered}>
        <EmptyState icon="construct-outline" text="In arrivo" hint="Questa sezione sarà presto disponibile nell'app." />
      </View>
    </SafeAreaView>
  );
}
