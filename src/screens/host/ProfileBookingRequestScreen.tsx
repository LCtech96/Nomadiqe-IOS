/**
 * Richiesta di prenotazione dalla tab Profilo (ProfileStack 'ProfileBookingRequest', params { propertyId }).
 * SEGNAPOSTO della fondazione: la rotta è registrata, l'implementazione (wrapper con cast di
 * screens/bookings/BookingRequestScreen) arriva dall'area host-property.
 */

import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ProfileScreenProps } from '../../types/navigation';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

export default function ProfileBookingRequestScreen({ navigation }: ProfileScreenProps<'ProfileBookingRequest'>) {
  const p = useBookingPalette();
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Richiesta di prenotazione" onBack={() => navigation.goBack()} />
      <View style={bookingStyles.centered}>
        <EmptyState icon="construct-outline" text="In arrivo" hint="Questa sezione sarà presto disponibile nell'app." />
      </View>
    </SafeAreaView>
  );
}
