/**
 * Scheda struttura nella tab Profilo (ProfileStack 'ProfilePropertyDetail', params { propertyId }).
 *
 * Sostituisce ogni "apri la struttura sul sito" dell'app: "Vedi la struttura" da una prenotazione,
 * KOL&BED senza la tab Esplora, "Anteprima pubblica" dell'host, notifiche push di tipo struttura.
 * È la stessa schermata di Esplora (screens/property/PropertyDetailScreen) con un proxy di
 * navigazione che traduce le sue rotte in quelle dello stack del profilo:
 *   UserProfile         → ViewUserProfile
 *   BookingRequest      → ProfileBookingRequest
 *   PropertyDetail      → ProfilePropertyDetail
 *   replace('ExploreMap') (indietro senza schermata precedente) → goBack, altrimenti Profile
 * Se PropertyDetailScreen iniziasse a navigare verso altre rotte solo di Esplora, vanno aggiunte qui.
 */

import React, { useMemo } from 'react';

import PropertyDetailScreen from '../property/PropertyDetailScreen';
import type { ExploreScreenProps, ProfileScreenProps } from '../../types/navigation';

type ExploreDetailProps = ExploreScreenProps<'PropertyDetail'>;
type Params = Record<string, unknown> | undefined;

function stringParam(params: Params, key: string): string {
  const v = params?.[key];
  return typeof v === 'string' ? v : '';
}

export default function ProfilePropertyDetailScreen({ navigation, route }: ProfileScreenProps<'ProfilePropertyDetail'>) {
  const proxy = useMemo(() => {
    const forward = navigation.navigate as unknown as (name: string, params?: Params) => void;

    const navigate = (name: string, params?: Params) => {
      switch (name) {
        case 'UserProfile':
          navigation.navigate('ViewUserProfile', { userId: stringParam(params, 'userId') });
          return;
        case 'BookingRequest':
          navigation.navigate('ProfileBookingRequest', { propertyId: stringParam(params, 'propertyId') });
          return;
        case 'PropertyDetail':
          navigation.push('ProfilePropertyDetail', { propertyId: stringParam(params, 'propertyId') });
          return;
        default:
          forward(name, params);
      }
    };

    const replace = (name: string, params?: Params) => {
      if (name === 'ExploreMap') {
        if (navigation.canGoBack()) navigation.goBack();
        else navigation.navigate('Profile');
        return;
      }
      navigate(name, params);
    };

    return { ...navigation, navigate, replace } as unknown as ExploreDetailProps['navigation'];
  }, [navigation]);

  return (
    <PropertyDetailScreen
      navigation={proxy}
      route={route as unknown as ExploreDetailProps['route']}
    />
  );
}
