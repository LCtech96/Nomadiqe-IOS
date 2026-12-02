/**
 * Strutture di un host da link condiviso (LinkOnlyStack 'AccountLinkHostProperties',
 * params { hostId, refSlug? }): versione nativa di /share/<hostId>.
 * SEGNAPOSTO della fondazione: la rotta è registrata, l'implementazione arriva dall'area account-profile.
 */

import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { LinkOnlyScreenProps } from '../../../types/navigation';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

export default function LinkHostPropertiesScreen({ navigation }: LinkOnlyScreenProps<'AccountLinkHostProperties'>) {
  const p = useBookingPalette();
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Strutture dell'host" onBack={() => navigation.goBack()} />
      <View style={bookingStyles.centered}>
        <EmptyState icon="construct-outline" text="In arrivo" hint="Questa sezione sarà presto disponibile nell'app." />
      </View>
    </SafeAreaView>
  );
}
