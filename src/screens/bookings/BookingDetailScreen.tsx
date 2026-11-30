/**
 * Booking Detail Screen
 * Dettaglio di una prenotazione (riga di `bookings`, visibile via RLS al viaggiatore e all'host).
 * Azioni: scrivere all'host / all'ospite (Conversation) e aprire la pagina della struttura sul sito.
 * Modifiche e cancellazioni non hanno un'API: si concordano con l'host nei messaggi.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Image, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';

import { Button } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import {
  BookingsService,
  bookingErrorMessage,
  countNights,
  formatDateIt,
  formatEuro,
  todayIso,
  type Booking,
  type BookingPerson,
} from '../../services/bookings.service';
import type { ProfileScreenProps } from '../../types/navigation';
import { InfoRow, Notice, ScreenHeader, StatusPill, bookingStatusInfo, bookingStyles, useBookingPalette } from './bookingUi';

export default function BookingDetailScreen({ navigation, route }: ProfileScreenProps<'BookingDetail'>) {
  const { bookingId } = route.params;
  const { user } = useAuth();
  const p = useBookingPalette();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [host, setHost] = useState<BookingPerson | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const b = await BookingsService.getBooking(bookingId, user?.id ?? null);
      if (!b) {
        setError('Prenotazione non trovata.');
        return;
      }
      setBooking(b);
      const ownerId = b.property?.owner_id;
      if (ownerId && ownerId !== user?.id) {
        BookingsService.getPerson(ownerId)
          .then(setHost)
          .catch(() => setHost(null));
      }
    } catch (err) {
      setError(bookingErrorMessage(err, 'Impossibile caricare la prenotazione.'));
    } finally {
      setLoading(false);
    }
  }, [bookingId, user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <View style={[bookingStyles.centered, { backgroundColor: p.bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  if (error || !booking) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <ScreenHeader title="Prenotazione" onBack={() => navigation.goBack()} />
        <View style={bookingStyles.centered}>
          <Ionicons name="alert-circle-outline" size={44} color={p.secondary} />
          <Text style={[bookingStyles.errorText, { color: p.text }]}>{error || 'Prenotazione non trovata.'}</Text>
          <Button variant="outline" onPress={load} style={styles.retry}>
            Riprova
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  const isTraveler = booking.traveler_id === user?.id;
  const isPast = booking.check_out < todayIso();
  const status = bookingStatusInfo(booking.status, isPast);
  const nights = countNights(booking.check_in, booking.check_out);
  const cover = booking.property?.images?.[0];

  // Controparte: per il viaggiatore l'host, per l'host l'ospite
  const counterpart: BookingPerson | null = isTraveler ? host : booking.traveler ?? null;
  const counterpartId = isTraveler ? booking.property?.owner_id ?? null : booking.traveler_id;
  const counterpartName = counterpart?.full_name || counterpart?.username || (isTraveler ? 'Host' : 'Ospite');

  const openProperty = () => {
    WebBrowser.openBrowserAsync(BookingsService.propertyWebsiteUrl(booking.property_id)).catch(() =>
      Alert.alert('Errore', 'Impossibile aprire la pagina della struttura.')
    );
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Prenotazione" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={bookingStyles.scroll}>
        {cover ? (
          <Image source={{ uri: cover }} style={styles.cover} />
        ) : (
          <View style={[styles.cover, bookingStyles.thumbPlaceholder, { backgroundColor: p.card }]}>
            <Ionicons name="home-outline" size={40} color={p.secondary} />
          </View>
        )}

        <View style={styles.titleRow}>
          <View style={bookingStyles.flex1}>
            <Text style={[styles.title, { color: p.text }]} numberOfLines={2}>
              {booking.property?.name || 'Struttura'}
            </Text>
            {booking.property?.city ? (
              <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>
                {booking.property.city}
                {booking.property.country ? `, ${booking.property.country}` : ''}
              </Text>
            ) : null}
          </View>
          <StatusPill label={status.label} tone={status.tone} />
        </View>

        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <InfoRow label="Check-in" value={formatDateIt(booking.check_in)} />
          <InfoRow label="Check-out" value={formatDateIt(booking.check_out)} />
          <InfoRow label="Notti" value={String(nights)} />
          <InfoRow label="Ospiti" value={String(booking.guests)} />
          <View style={[styles.divider, { backgroundColor: p.border }]} />
          <InfoRow label="Totale" value={formatEuro(booking.total_price)} strong />
          <InfoRow label={isTraveler ? 'Host' : 'Ospite'} value={counterpartName} />
          <InfoRow label="Codice" value={booking.id.slice(0, 8).toUpperCase()} />
        </View>

        {booking.status === 'pending' ? (
          <Notice icon="time-outline" tone="warning">
            {isTraveler
              ? 'Prenotazione in attesa di conferma: riceverai una notifica appena sarà confermata.'
              : 'Prenotazione in attesa di conferma (pagamento non ancora completato).'}
          </Notice>
        ) : null}

        <Notice icon="chatbubble-ellipses-outline" tone="info">
          {isTraveler
            ? 'Per orari di arrivo, modifiche o cancellazioni scrivi all\'host.'
            : 'Per orari di arrivo, modifiche o cancellazioni scrivi all\'ospite.'}
        </Notice>

        {counterpartId && counterpartId !== user?.id ? (
          <Button
            onPress={() => navigation.navigate('Conversation', { recipientId: counterpartId, recipientName: counterpartName })}
            style={styles.action}
          >
            {isTraveler ? 'Scrivi all\'host' : 'Scrivi all\'ospite'}
          </Button>
        ) : null}
        <Button variant="outline" onPress={openProperty} style={styles.action}>
          Vedi la struttura
        </Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  retry: { marginTop: theme.spacing.lg },
  cover: { width: '100%', height: 200, borderRadius: theme.borderRadius.xl, marginBottom: theme.spacing.lg },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md, marginBottom: theme.spacing.lg },
  title: { ...theme.typography.title3, fontWeight: '700' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: theme.spacing.sm },
  action: { marginTop: theme.spacing.sm },
});
