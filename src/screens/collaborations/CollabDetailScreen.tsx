/**
 * Dettaglio collaborazione (ProfileStack 'CollabDetail', params { collaborationId }).
 * SEGNAPOSTO della fondazione: la rotta è registrata, l'implementazione (porting nativo di
 * app/collaborations/[id] del sito, con export di CollabDetailView) arriva dall'area collab-detail.
 */

import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ProfileScreenProps } from '../../types/navigation';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

export default function CollabDetailScreen({ navigation }: ProfileScreenProps<'CollabDetail'>) {
  const p = useBookingPalette();
  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Collaborazione" onBack={() => navigation.goBack()} />
      <View style={bookingStyles.centered}>
        <EmptyState icon="construct-outline" text="In arrivo" hint="Questa sezione sarà presto disponibile nell'app." />
      </View>
    </SafeAreaView>
  );
}
