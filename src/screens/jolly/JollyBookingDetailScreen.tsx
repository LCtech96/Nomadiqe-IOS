/**
 * Dettaglio prenotazione servizio pagata (ProfileStack 'JollyBookingDetail', params { transactionId }).
 * Porting nativo di /dashboard/jolly/bookings/[id] del sito: GET /api/jolly/bookings/[id]
 * (transazione Stripe ricevuta dal jolly). "Scrivi al cliente" apre la chat nell'app.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../components/ui';
import { theme } from '../../theme';
import { formatDateIt } from '../../services/bookings.service';
import { JollyServicesService, jollyErrorMessage, type JollyPaidBooking } from '../../services/jollyServices.service';
import type { ProfileScreenProps } from '../../types/navigation';
import {
  EmptyState,
  InfoRow,
  ScreenHeader,
  StatusPill,
  bookingStyles,
  useBookingPalette,
} from '../bookings/bookingUi';

const TEXTS = {
  title: 'Prenotazione servizio',
  loadError: 'Impossibile caricare la prenotazione.',
  retry: 'Riprova',
  paid: 'Pagata',
  service: 'Servizio',
  customer: 'Cliente',
  date: 'Data',
  participants: 'Partecipanti',
  amount: 'Importo',
  viaLink: 'Tramite link',
  created: 'Ricevuta il',
  message: 'Scrivi al cliente',
  profile: 'Profilo del cliente',
};

function formatAmount(amount: number | null, currency: string): string {
  if (amount == null) return '—';
  try {
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: currency || 'EUR' }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency || 'EUR'}`;
  }
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = formatDateIt(
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  );
  return `${day}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function JollyBookingDetailScreen({ navigation, route }: ProfileScreenProps<'JollyBookingDetail'>) {
  const p = useBookingPalette();
  const { transactionId } = route.params;
  const [booking, setBooking] = useState<JollyPaidBooking | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setBooking(await JollyServicesService.getPaidBooking(transactionId));
      setError(null);
    } catch (err) {
      setError(jollyErrorMessage(err, TEXTS.loadError));
    } finally {
      setLoading(false);
    }
  }, [transactionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const header = <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} />;

  if (loading) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        {header}
        <View style={bookingStyles.centered}>
          <ActivityIndicator size="large" color={theme.colors.primary.blue} />
        </View>
      </SafeAreaView>
    );
  }

  if (!booking) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        {header}
        <View style={bookingStyles.centered}>
          <EmptyState icon="receipt-outline" text={error || TEXTS.loadError} />
          <Button
            variant="outline"
            onPress={() => {
              setLoading(true);
              void load();
            }}
          >
            {TEXTS.retry}
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  const customerId = booking.customer_id;

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      {header}
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />}
      >
        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <View style={bookingStyles.cardTopRow}>
            <Text style={[styles.serviceTitle, { color: p.text }]} numberOfLines={3}>
              {booking.service_label}
            </Text>
            <StatusPill label={TEXTS.paid} tone="success" />
          </View>
          <View style={styles.rows}>
            <InfoRow label={TEXTS.customer} value={booking.customer_name} />
            {booking.booking_date ? <InfoRow label={TEXTS.date} value={formatDateIt(booking.booking_date)} /> : null}
            {booking.guests ? <InfoRow label={TEXTS.participants} value={booking.guests} /> : null}
            <InfoRow label={TEXTS.amount} value={formatAmount(booking.amount, booking.currency)} strong />
            {booking.link_slug ? <InfoRow label={TEXTS.viaLink} value={booking.link_slug} /> : null}
            <InfoRow label={TEXTS.created} value={formatDateTime(booking.created_at)} />
          </View>
        </View>

        {customerId ? (
          <View style={styles.actions}>
            <Button
              onPress={() =>
                navigation.navigate('Conversation', { recipientId: customerId, recipientName: booking.customer_name })
              }
            >
              {TEXTS.message}
            </Button>
            <Button variant="outline" onPress={() => navigation.navigate('ViewUserProfile', { userId: customerId })}>
              {TEXTS.profile}
            </Button>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  serviceTitle: { ...theme.typography.title3, fontWeight: '700', flex: 1 },
  rows: { marginTop: theme.spacing.md },
  actions: { gap: theme.spacing.sm },
});
