/**
 * Prenotazioni degli utenti "solo link" (P11 PR-2, SPEC §10 n. 5): le stesse schermate dello stack
 * del Profilo dentro LinkOnlyStack, così chi si è registrato da un link condiviso ritrova le sue
 * richieste e prenotazioni, paga, recensisce e conferma il soggiorno dai link delle notifiche.
 *
 *  - LinkOnlyBookingsScreen (rotta 'MyBookings') → MyBookingsScreen: apre 'BookingDetail' e
 *    'Conversation' (chat limitata ai propri host da LinkOnlyConversationScreen);
 *  - LinkOnlyBookingDetailScreen (rotta 'BookingDetail', parametro `open` facoltativo) →
 *    BookingDetailScreen: apre 'ProfilePropertyDetail' (alias della scheda struttura) e
 *    'Conversation'.
 * I nomi delle rotte coincidono con quelli dello stack del Profilo (LinkOnlyAppStackParamList).
 */

import React from 'react';

import MyBookingsScreen from '../bookings/MyBookingsScreen';
import BookingDetailScreen from '../bookings/BookingDetailScreen';
import type { ProfileScreenProps } from '../../types/navigation';
import type { LinkOnlyAppScreenProps } from './linkOnlyShared';

/** Rotta 'MyBookings' dello stack "solo link". */
export function LinkOnlyBookingsScreen(props: LinkOnlyAppScreenProps<'MyBookings'>) {
  return <MyBookingsScreen {...(props as unknown as ProfileScreenProps<'MyBookings'>)} />;
}

/** Rotta 'BookingDetail' dello stack "solo link" (con `open` pay / review / stayCheck dalle notifiche). */
export function LinkOnlyBookingDetailScreen(props: LinkOnlyAppScreenProps<'BookingDetail'>) {
  return <BookingDetailScreen {...(props as unknown as ProfileScreenProps<'BookingDetail'>)} />;
}

export default LinkOnlyBookingsScreen;
