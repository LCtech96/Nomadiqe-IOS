/**
 * Proposta / modifica dei termini (ProfileStack 'CollabProposeTerms', params { collaborationId, mode }).
 * SEGNAPOSTO della fondazione: la rotta è registrata, l'implementazione arriva dall'area collab-detail.
 */

import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ProfileScreenProps } from '../../types/navigation';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

export default function CollabProposeTermsScreen({ navigation, route }: ProfileScreenProps<'CollabProposeTerms'>) {
  const p = useBookingPalette();
  const title = route.params.mode === 'counter' ? 'Controproposta' : 'Modifica termini';
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={title} onBack={() => navigation.goBack()} />
      <View style={bookingStyles.centered}>
        <EmptyState icon="construct-outline" text="In arrivo" hint="Questa sezione sarà presto disponibile nell'app." />
      </View>
    </SafeAreaView>
  );
}
