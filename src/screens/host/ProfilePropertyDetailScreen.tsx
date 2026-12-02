/**
 * Scheda struttura nella tab Profilo (ProfileStack 'ProfilePropertyDetail', params { propertyId }).
 * SEGNAPOSTO della fondazione: la rotta è registrata, l'implementazione (wrapper di
 * screens/property/PropertyDetailScreen con proxy di navigazione) arriva dall'area host-property.
 */

import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ProfileScreenProps } from '../../types/navigation';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

export default function ProfilePropertyDetailScreen({ navigation }: ProfileScreenProps<'ProfilePropertyDetail'>) {
  const p = useBookingPalette();
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Struttura" onBack={() => navigation.goBack()} />
      <View style={bookingStyles.centered}>
        <EmptyState icon="construct-outline" text="In arrivo" hint="Questa sezione sarà presto disponibile nell'app." />
      </View>
    </SafeAreaView>
  );
}
