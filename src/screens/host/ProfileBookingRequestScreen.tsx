/**
 * Richiesta di prenotazione dalla tab Profilo (ProfileStack 'ProfileBookingRequest', params { propertyId }),
 * aperta da "Prenota" in ProfilePropertyDetail.
 *
 * Stessa schermata di Esplora (screens/bookings/BookingRequestScreen), come HostProfileScreen in
 * ExploreStack: usa solo route.params.propertyId, navigation.goBack() e getParent() = navigatore
 * delle tab (→ ProfileTab / MyBookings e Conversation), che funzionano uguali dallo stack del profilo.
 * P3: eredita preventivo del server, PriceBreakdown e /api/bookings/request da BookingRequestScreen.
 * È il modulo dell'OSPITE: il foglio di accettazione dell'host (HostAcceptSheet) vive dove l'host
 * risponde alle richieste (HostBookingsScreen e ConversationScreen).
 */

import React from 'react';

import BookingRequestScreen from '../bookings/BookingRequestScreen';
import type { ExploreScreenProps, ProfileScreenProps } from '../../types/navigation';

export default function ProfileBookingRequestScreen(props: ProfileScreenProps<'ProfileBookingRequest'>) {
  return <BookingRequestScreen {...(props as unknown as ExploreScreenProps<'BookingRequest'>)} />;
}
