/**
 * Booking Detail Screen
 * Dettaglio di una prenotazione (riga di `bookings`, visibile via RLS al viaggiatore e all'host).
 *
 * Soggiorni a pagamento (SPEC §5.2/§5.6, P3):
 * - stato con pagamento (da pagare, scaduta, confermata, bonifico, rimborsata…);
 * - riepilogo prezzo con gli importi del server (PriceBreakdown);
 * - ospite: "Paga ora" (PayNowBanner → openCheckout) finché non è pagata e non è scaduta;
 * - annullamento (POST /api/bookings/[id]/cancel; se l'app non può annullare → scrivere all'host);
 * - recensione dopo il check-out (ReviewSheet → POST /api/reviews);
 * - "Hai soggiornato?" per le prenotazioni con bonifico annullate tardi dall'host (StayCheckSheet).
 * Parametro facoltativo `open` ('pay' | 'review' | 'stayCheck') dai link delle notifiche
 * (/bookings/<id>/pay, ?review=1, ?stayCheck=1).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Image, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '../../components/ui';
import { PriceBreakdown, breakdownFromBooking } from '../../components/bookings/PriceBreakdown';
import { PayNowBanner } from '../../components/bookings/PayNowBanner';
import { ReviewSheet } from '../../components/bookings/ReviewSheet';
import { StayCheckSheet } from '../../components/bookings/StayCheckSheet';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { formatEuroCents, useRevenueI18n } from '../../i18n/revenue';
import { isApiError } from '../../services/api';
import {
  BookingsService,
  bookingErrorMessage,
  countNights,
  formatDateIt,
  formatEuro,
  isAfterCheckout,
  isBookingUnpaid,
  stayDisplayState,
  stayErrorCode,
  todayIso,
  type Booking,
  type BookingPerson,
} from '../../services/bookings.service';
import type { ProfileScreenProps } from '../../types/navigation';
import { InfoRow, Notice, ScreenHeader, StatusPill, bookingStyles, useBookingPalette } from './bookingUi';
import { formatDateOnly, formatDueDateTime, stayErrorMessage, stayStatusInfo } from './stayUi';

type OpenTarget = 'pay' | 'review' | 'stayCheck';

/** Parametro `open` facoltativo (link delle notifiche); tollerato anche se non dichiarato nella rotta. */
function readOpenParam(params: unknown): OpenTarget | null {
  if (!params || typeof params !== 'object') return null;
  const v = (params as { open?: unknown }).open;
  return v === 'pay' || v === 'review' || v === 'stayCheck' ? v : null;
}

export default function BookingDetailScreen({ navigation, route }: ProfileScreenProps<'BookingDetail'>) {
  const { bookingId } = route.params;
  const openParam = readOpenParam(route.params);
  const { user } = useAuth();
  const { locale, t } = useRevenueI18n();
  const p = useBookingPalette();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [host, setHost] = useState<BookingPerson | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<{ rating: number; comment: string | null } | null>(null);
  const [reviewedOnServer, setReviewedOnServer] = useState<boolean | null>(null);
  const [stayCheckPending, setStayCheckPending] = useState<boolean | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [stayCheckOpen, setStayCheckOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const autoOpened = useRef(false);

  const load = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!opts.silent) setLoading(true);
      setError(null);
      try {
        const b = await BookingsService.getBooking(bookingId, user?.id ?? null);
        if (!b) {
          setError(t('stays.errNotFound'));
          return;
        }
        setBooking(b);
        const ownerId = b.property?.owner_id;
        if (ownerId && ownerId !== user?.id) {
          BookingsService.getPerson(ownerId)
            .then(setHost)
            .catch(() => setHost(null));
        }
        if (user?.id && b.traveler_id === user.id) {
          const [mine, state] = await Promise.all([
            BookingsService.getMyReview(b.id, user.id),
            BookingsService.getBookingServerState(b.id),
          ]);
          setReview(mine);
          setReviewedOnServer(state.reviewed);
          setStayCheckPending(state.stayCheckPending);
        }
      } catch (err) {
        setError(bookingErrorMessage(err, 'Impossibile caricare la prenotazione.'));
      } finally {
        setLoading(false);
      }
    },
    [bookingId, user?.id, t]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const isTraveler = !!booking && booking.traveler_id === user?.id;
  const state = booking ? stayDisplayState(booking) : null;
  const isOffline = !!booking && (booking.payment_method === 'offline' || booking.payment_status === 'offline');
  const hasReview = !!review || reviewedOnServer === true;
  const canReview =
    !!booking &&
    isTraveler &&
    !hasReview &&
    (booking.status === 'completed' || (booking.status === 'confirmed' && isAfterCheckout(booking)));
  // "Hai soggiornato?": il server lo dice (stayCheckPending); dal link della notifica si apre
  // comunque per una prenotazione con bonifico annullata (il server rifiuta se non serve).
  const canStayCheck =
    !!booking &&
    isTraveler &&
    booking.status === 'cancelled' &&
    isOffline &&
    (stayCheckPending === true || (stayCheckPending === null && openParam === 'stayCheck'));

  // Apertura automatica dei fogli dai link delle notifiche (una volta)
  useEffect(() => {
    if (!booking || autoOpened.current) return;
    if (openParam === 'review' && canReview) {
      autoOpened.current = true;
      setReviewOpen(true);
    } else if (openParam === 'stayCheck' && canStayCheck) {
      autoOpened.current = true;
      setStayCheckOpen(true);
    }
  }, [booking, openParam, canReview, canStayCheck]);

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
          <Text style={[bookingStyles.errorText, { color: p.text }]}>{error || t('stays.errNotFound')}</Text>
          <Button variant="outline" onPress={() => void load()} style={styles.retry}>
            {t('common.retry')}
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  const b = booking;
  const status = stayStatusInfo(b, t);
  const nights = b.nights ?? countNights(b.check_in, b.check_out);
  const cover = b.property?.images?.[0];
  const breakdown = breakdownFromBooking(b);
  const unpaid = isBookingUnpaid(b);
  const notStarted = b.check_in > todayIso();
  const canCancel = (b.status === 'pending' || b.status === 'confirmed') && notStarted;

  // Controparte: per il viaggiatore l'host, per l'host l'ospite
  const counterpart: BookingPerson | null = isTraveler ? host : b.traveler ?? null;
  const counterpartId = isTraveler ? b.property?.owner_id ?? null : b.traveler_id;
  const counterpartName = counterpart?.full_name || counterpart?.username || (isTraveler ? 'Host' : 'Ospite');

  const openProperty = () => {
    navigation.navigate('ProfilePropertyDetail', { propertyId: b.property_id });
  };

  const doCancel = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await BookingsService.cancelStay(b.id, isTraveler ? 'guest_cancelled_in_app' : 'host_cancelled_in_app');
      Alert.alert(t('stays.cancelDone'));
      await load({ silent: true });
    } catch (err) {
      const code = stayErrorCode(err);
      if ((isApiError(err) && err.status === 403) || code === 'forbidden') {
        Alert.alert(t('stays.cancelTitle'), t('stays.cancelNotAllowed'));
      } else {
        Alert.alert(t('stays.cancelTitle'), stayErrorMessage(err, t));
      }
    } finally {
      setCancelling(false);
    }
  };

  const confirmCancel = () => {
    const paid = b.payment_status === 'paid';
    const body = isTraveler
      ? paid
        ? t('stays.cancelBodyGuest')
        : t('stays.cancelBodyGuestUnpaid')
      : paid
        ? t('stays.cancelBodyHost')
        : t('stays.cancelBodyHostUnpaid');
    Alert.alert(t('stays.cancelTitle'), body, [
      { text: t('stays.cancelKeep'), style: 'cancel' },
      { text: t('stays.cancelConfirm'), style: 'destructive', onPress: () => void doCancel() },
    ]);
  };

  const dueText = b.payment_due_at ? formatDueDateTime(b.payment_due_at, locale) : null;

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
              {b.property?.name || 'Struttura'}
            </Text>
            {b.property?.city ? (
              <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>
                {b.property.city}
                {b.property.country ? `, ${b.property.country}` : ''}
              </Text>
            ) : null}
          </View>
          <StatusPill label={status.label} tone={status.tone} />
        </View>

        {/* Ospite: pagamento da completare (o scaduto) */}
        {isTraveler && unpaid ? (
          <PayNowBanner booking={b} viewerId={user?.id ?? null} onChanged={() => void load({ silent: true })} />
        ) : null}

        {/* Host: in attesa del pagamento dell'ospite */}
        {!isTraveler && state === 'awaiting_payment' ? (
          <Notice icon="time-outline" tone="warning">
            {dueText ? t('stays.hostAwaitingPayment', { date: dueText }) : t('stays.hostAwaitingPaymentNoDate')}
          </Notice>
        ) : null}
        {!isTraveler && state === 'payment_expired' ? (
          <Notice icon="time-outline" tone="neutral">
            {t('stays.paymentExpiredBody')}
          </Notice>
        ) : null}

        {/* Bonifico: mai "confermata" prima del pagamento (SPEC §5.2) */}
        {state === 'offline' ? (
          <Notice icon="business-outline" tone="info">
            {isTraveler
              ? `${t('stays.offlineInstructions')}${b.iban_last4 ? `\n${t('stays.offlineIbanLast4', { last4: b.iban_last4 })}` : ''}`
              : t('stays.hostOfflineNote')}
          </Notice>
        ) : null}

        {state === 'confirmed' && b.payment_status === 'paid' ? (
          <Notice icon="checkmark-circle-outline" tone="success">
            {isTraveler ? t('stays.paymentConfirmed') : t('stays.hostPaymentReceived')}
            {b.paid_at ? ` ${t('stays.paidOn', { date: formatDateOnly(b.paid_at, locale) })}` : ''}
          </Notice>
        ) : null}

        {state === 'expired' ? (
          <Notice icon="time-outline" tone="neutral">
            {t('stays.paymentExpiredBody')}
          </Notice>
        ) : null}

        {/* Richiesta storica in attesa (prima del programma ricavi) */}
        {b.status === 'pending' && b.payment_status === null ? (
          <Notice icon="time-outline" tone="warning">
            {isTraveler
              ? 'Prenotazione in attesa di conferma: riceverai una notifica appena sarà confermata.'
              : 'Prenotazione in attesa di conferma (pagamento non ancora completato).'}
          </Notice>
        ) : null}

        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <InfoRow label="Check-in" value={formatDateIt(b.check_in)} />
          <InfoRow label="Check-out" value={formatDateIt(b.check_out)} />
          <InfoRow label="Notti" value={String(nights)} />
          <InfoRow label="Ospiti" value={String(b.guests)} />
          {!breakdown ? (
            <>
              <View style={[styles.divider, { backgroundColor: p.border }]} />
              <InfoRow label="Totale" value={formatEuro(b.total_price)} strong />
            </>
          ) : null}
          <InfoRow label={isTraveler ? 'Host' : 'Ospite'} value={counterpartName} />
          <InfoRow label="Codice" value={b.id.slice(0, 8).toUpperCase()} />
        </View>

        {breakdown ? <PriceBreakdown {...breakdown} /> : null}

        {typeof b.refunded_cents === 'number' && b.refunded_cents > 0 ? (
          <Notice icon="return-down-back-outline" tone="info">
            {t('stays.refundedAmount', { amount: formatEuroCents(b.refunded_cents, locale) })}
          </Notice>
        ) : null}

        {/* "Hai soggiornato?" */}
        {canStayCheck ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <Text style={[bookingStyles.cardTitle, { color: p.text }]}>{t('stays.stayCheckTitle')}</Text>
            <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>{t('stays.stayCheckBody')}</Text>
            <Button size="sm" onPress={() => setStayCheckOpen(true)} style={styles.action}>
              {t('stays.stayCheckCta')}
            </Button>
          </View>
        ) : null}

        {/* Recensione */}
        {isTraveler && review ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <Text style={[bookingStyles.cardTitle, { color: p.text }]}>{t('stays.reviewYours')}</Text>
            <View style={styles.starsRow} accessibilityLabel={t('stays.reviewStars', { count: review.rating })}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Ionicons key={n} name={review.rating >= n ? 'star' : 'star-outline'} size={18} color="#F5A623" />
              ))}
            </View>
            {review.comment ? (
              <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>{review.comment}</Text>
            ) : null}
          </View>
        ) : null}
        {canReview ? (
          <Button onPress={() => setReviewOpen(true)} style={styles.action}>
            {t('stays.reviewCta')}
          </Button>
        ) : null}

        {!unpaid || !isTraveler ? (
          <Notice icon="chatbubble-ellipses-outline" tone="info">
            {isTraveler
              ? 'Per orari di arrivo e modifiche scrivi all\'host.'
              : 'Per orari di arrivo e modifiche scrivi all\'ospite.'}
          </Notice>
        ) : null}

        {counterpartId && counterpartId !== user?.id ? (
          <Button
            variant={canReview ? 'outline' : 'primary'}
            onPress={() => navigation.navigate('Conversation', { recipientId: counterpartId, recipientName: counterpartName })}
            style={styles.action}
          >
            {isTraveler ? 'Scrivi all\'host' : 'Scrivi all\'ospite'}
          </Button>
        ) : null}
        <Button variant="outline" onPress={openProperty} style={styles.action}>
          Vedi la struttura
        </Button>
        {canCancel ? (
          <Button variant="ghost" onPress={confirmCancel} loading={cancelling} style={styles.action}>
            {t('stays.cancelButton')}
          </Button>
        ) : null}
      </ScrollView>

      {isTraveler ? (
        <>
          <ReviewSheet
            visible={reviewOpen}
            bookingId={b.id}
            propertyName={b.property?.name ?? null}
            onClose={() => setReviewOpen(false)}
            onSubmitted={(r) => {
              setReview({ rating: r.rating, comment: r.comment || null });
              setReviewedOnServer(true);
            }}
          />
          <StayCheckSheet
            visible={stayCheckOpen}
            bookingId={b.id}
            propertyName={b.property?.name ?? null}
            onClose={() => setStayCheckOpen(false)}
            onAnswered={() => setStayCheckPending(false)}
          />
        </>
      ) : null}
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
  starsRow: { flexDirection: 'row', gap: 2, marginTop: theme.spacing.xs },
});
