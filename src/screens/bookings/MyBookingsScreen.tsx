/**
 * My Bookings Screen (viaggiatore)
 * - "Richieste inviate": richieste di prenotazione inviate agli host (messaggi con booking_request_data,
 *   da /api/messages) con lo stato; quelle già diventate prenotazione non si ripetono.
 * - "Prenotazioni": righe di `bookings` con traveler_id = utente (RLS), prossime prima.
 *   Foto della struttura già risolte dal servizio (resolveMediaUrl + media_approval_status).
 * Dall'app si prenota solo con una richiesta all'host (come il sito per gli utenti registrati).
 * Trascinando verso il basso si collegano anche eventuali prenotazioni pagate come ospite sul
 * sito con la stessa email verificata (POST /api/booking/link-guest) prima di ricaricare.
 */

import React, { useCallback, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, RefreshControl, ActivityIndicator, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';

import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import {
  BookingsService,
  countNights,
  formatDateIt,
  formatEuro,
  todayIso,
  type Booking,
  type BookingRequestMessage,
} from '../../services/bookings.service';
import type { ProfileScreenProps } from '../../types/navigation';
import {
  EmptyState,
  Notice,
  ScreenHeader,
  SectionTitle,
  StatusPill,
  bookingStatusInfo,
  bookingStyles,
  requestStatusInfo,
  useBookingPalette,
} from './bookingUi';

export default function MyBookingsScreen({ navigation }: ProfileScreenProps<'MyBookings'>) {
  const { user } = useAuth();
  const p = useBookingPalette();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [requests, setRequests] = useState<BookingRequestMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const loadedOnce = useRef(false);

  const load = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    const [bookingsRes, requestsRes] = await Promise.allSettled([
      BookingsService.getMyBookings(user.id),
      BookingsService.getMySentRequests(user.id),
    ]);
    if (bookingsRes.status === 'fulfilled') {
      setBookings(bookingsRes.value);
      setLoadError(false);
    } else {
      console.warn('[my-bookings] prenotazioni non caricate:', (bookingsRes.reason as Error)?.message);
      setLoadError(true);
    }
    if (requestsRes.status === 'fulfilled') setRequests(requestsRes.value);
    else console.warn('[my-bookings] richieste non caricate:', (requestsRes.reason as Error)?.message);
    loadedOnce.current = true;
    setLoading(false);
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await BookingsService.linkGuestBookings();
    await load();
    setRefreshing(false);
  };

  if (loading && !loadedOnce.current) {
    return (
      <View style={[bookingStyles.centered, { backgroundColor: p.bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  const today = todayIso();
  const convertedRequestIds = new Set(bookings.map((b) => b.booking_request_message_id).filter(Boolean));
  const visibleRequests = requests.filter((r) => !convertedRequestIds.has(r.id)).slice(0, 20);
  const upcoming = bookings.filter((b) => b.check_out >= today);
  const past = bookings.filter((b) => b.check_out < today);

  const openConversation = (r: BookingRequestMessage) => {
    if (!r.receiver_id) return;
    const name = r.receiver?.full_name || r.receiver?.username || 'Host';
    navigation.navigate('Conversation', { recipientId: r.receiver_id, recipientName: name });
  };

  const renderBooking = (b: Booking) => {
    const isPast = b.check_out < today;
    const status = bookingStatusInfo(b.status, isPast);
    const cover = b.property?.images?.[0];
    const nights = countNights(b.check_in, b.check_out);
    return (
      <TouchableOpacity
        key={b.id}
        style={[bookingStyles.card, bookingStyles.cardRow, { backgroundColor: p.card }]}
        onPress={() => navigation.navigate('BookingDetail', { bookingId: b.id })}
        activeOpacity={0.75}
      >
        {cover ? (
          <Image source={{ uri: cover }} style={bookingStyles.thumb} />
        ) : (
          <View style={[bookingStyles.thumb, bookingStyles.thumbPlaceholder]}>
            <Ionicons name="home-outline" size={22} color={p.secondary} />
          </View>
        )}
        <View style={bookingStyles.cardBody}>
          <View style={bookingStyles.cardTopRow}>
            <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={1}>
              {b.property?.name || 'Struttura'}
            </Text>
            <StatusPill label={status.label} tone={status.tone} />
          </View>
          <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
            {formatDateIt(b.check_in)} → {formatDateIt(b.check_out)} · {nights} {nights === 1 ? 'notte' : 'notti'}
          </Text>
          <Text style={[bookingStyles.cardMeta, { color: p.secondary }]} numberOfLines={1}>
            {b.guests} {b.guests === 1 ? 'ospite' : 'ospiti'} · {formatEuro(b.total_price)}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={p.secondary} />
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Le mie prenotazioni" onBack={() => navigation.goBack()} />
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />}
      >
        {loadError ? (
          <Notice icon="cloud-offline-outline" tone="error">
            Impossibile caricare le prenotazioni. Trascina verso il basso per riprovare.
          </Notice>
        ) : null}

        {visibleRequests.length > 0 ? (
          <>
            <SectionTitle>Richieste inviate</SectionTitle>
            {visibleRequests.map((r) => {
              const status = requestStatusInfo(r.status);
              const hostName = r.receiver?.full_name || r.receiver?.username || 'Host';
              return (
                <TouchableOpacity
                  key={r.id}
                  style={[bookingStyles.card, { backgroundColor: p.card }]}
                  onPress={() => openConversation(r)}
                  activeOpacity={0.75}
                  disabled={!r.receiver_id}
                >
                  <View style={bookingStyles.cardTopRow}>
                    <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={1}>
                      {r.data.property_name || 'Struttura'}
                    </Text>
                    <StatusPill label={status.label} tone={status.tone} />
                  </View>
                  <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>
                    {formatDateIt(r.data.check_in)} → {formatDateIt(r.data.check_out)} · {r.data.guests}{' '}
                    {r.data.guests === 1 ? 'ospite' : 'ospiti'} · {formatEuro(r.data.total_price)}
                  </Text>
                  <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
                    {r.status === 'pending'
                      ? `In attesa della risposta di ${hostName}.`
                      : r.status === 'accepted'
                      ? 'Accettata: completa il pagamento dal link ricevuto nei messaggi o via email.'
                      : 'L\'host non ha potuto accettare questa richiesta.'}
                  </Text>
                  {r.receiver_id ? <Text style={[bookingStyles.linkText, { marginTop: 6 }]}>Scrivi a {hostName}</Text> : null}
                </TouchableOpacity>
              );
            })}
          </>
        ) : null}

        {upcoming.length > 0 ? (
          <>
            <SectionTitle>Prossimi soggiorni</SectionTitle>
            {upcoming.map(renderBooking)}
          </>
        ) : null}

        {past.length > 0 ? (
          <>
            <SectionTitle>Soggiorni passati</SectionTitle>
            {past.map(renderBooking)}
          </>
        ) : null}

        {!loadError && bookings.length === 0 && visibleRequests.length === 0 ? (
          <EmptyState
            icon="calendar-outline"
            text="Non hai ancora prenotazioni"
            hint="Trova una struttura da Esplora e invia una richiesta di prenotazione all'host: la sua risposta arriverà nei messaggi."
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
