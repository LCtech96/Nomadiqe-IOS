/**
 * Explore Stack Navigation
 * Mappa/elenco strutture → scheda struttura → richiesta di prenotazione; profilo dell'host.
 * La tab che contiene questo stack è montata solo se permissions.explore (MainTabs).
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { ExploreScreenProps, ExploreStackParamList, ProfileScreenProps } from '../types/navigation';

import ExploreMapScreen from '../screens/explore/ExploreMapScreen';
import PropertyDetailScreen from '../screens/property/PropertyDetailScreen';
import BookingRequestScreen from '../screens/bookings/BookingRequestScreen';
import ViewUserProfileScreen from '../screens/profile/ViewUserProfileScreen';
import { renderRevenueRoutes } from './revenueRoutes';

const Stack = createNativeStackNavigator<ExploreStackParamList>();

/**
 * Profilo dell'host aperto dalla scheda struttura, senza cambiare tab.
 * ViewUserProfileScreen usa solo route.params.userId e navigation.goBack(), presenti con gli
 * stessi nomi anche qui: se in futuro navigasse verso altre schermate del ProfileStack, andrebbe
 * aggiunta qui la schermata corrispondente (o aperto il profilo nella tab Profilo).
 */
function HostProfileScreen(props: ExploreScreenProps<'UserProfile'>) {
  return <ViewUserProfileScreen {...(props as unknown as ProfileScreenProps<'ViewUserProfile'>)} />;
}

export function ExploreStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="ExploreMap" component={ExploreMapScreen} />
      {/* Solo gesto dal bordo: la galleria e il calendario scorrono in orizzontale */}
      <Stack.Screen name="PropertyDetail" component={PropertyDetailScreen} options={{ gestureEnabled: true }} />
      <Stack.Screen name="BookingRequest" component={BookingRequestScreen} />
      <Stack.Screen name="UserProfile" component={HostProfileScreen} />
      {renderRevenueRoutes(Stack, 'Explore')}
    </Stack.Navigator>
  );
}
