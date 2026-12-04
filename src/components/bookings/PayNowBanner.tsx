/**
 * Banner "Completa il pagamento" (SPEC §5.2 punto 4, §5.6): prenotazione accettata dall'host
 * con pagamento online, non ancora pagata. "Paga ora" apre la Checkout Stripe del sito nel
 * foglio del browser (payStayBooking → openCheckout, kind 'stay'); l'esito lo conferma il server.
 * Solo per l'ospite: il server rifiuta comunque (403) chi non è il viaggiatore.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, Alert, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { Button } from '../ui/Button';
import { useBookingPalette } from '../../screens/bookings/bookingUi';
import { checkoutOutcomeMessage, formatDueDateTime, stayErrorMessage } from '../../screens/bookings/stayUi';
import { formatEuroCents, useRevenueI18n } from '../../i18n/revenue';
import {
  bookingGuestTotalCents,
  isPaymentDuePassed,
  payStayBooking,
  type Booking,
} from '../../services/bookings.service';

export interface PayNowBannerProps {
  booking: Booking;
  viewerId?: string | null;
  /** Dopo un pagamento confermato dal server. */
  onPaid?: () => void;
  /** Dopo ogni tentativo (pagato o no): rileggere la prenotazione. */
  onChanged?: () => void;
  /** Versione compatta per le liste (solo pulsante e scadenza). */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function PayNowBanner({ booking, viewerId, onPaid, onChanged, compact, style }: PayNowBannerProps) {
  const p = useBookingPalette();
  const { locale, t } = useRevenueI18n();
  const [busy, setBusy] = useState(false);

  const total = formatEuroCents(bookingGuestTotalCents(booking), locale);
  const expired = isPaymentDuePassed(booking);
  const due = booking.payment_due_at ? formatDueDateTime(booking.payment_due_at, locale) : null;

  const pay = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await payStayBooking(booking.id, viewerId);
      const msg = checkoutOutcomeMessage(result, t);
      if (msg.ok) onPaid?.();
      if (result.outcome !== 'dismissed' || msg.message) {
        Alert.alert(msg.title, msg.message || undefined);
      }
    } catch (err) {
      Alert.alert(t('common.paymentOpenError'), stayErrorMessage(err, t));
    } finally {
      setBusy(false);
      onChanged?.();
    }
  };

  const color = expired ? theme.colors.error : theme.colors.warning;

  if (compact) {
    return (
      <View style={[styles.compact, style]}>
        {due ? (
          <Text style={[styles.compactText, { color: expired ? theme.colors.error : p.secondary }]} numberOfLines={2}>
            {expired ? t('stays.statusPaymentExpired') : t('stays.payWithin', { date: due })}
          </Text>
        ) : null}
        {!expired ? (
          <Button size="sm" onPress={pay} loading={busy} accessibilityLabel={t('stays.payNowButton', { total })}>
            {t('stays.payNowButton', { total })}
          </Button>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[styles.box, { backgroundColor: `${color}14`, borderColor: `${color}44` }, style]}>
      <View style={styles.headerRow}>
        <Ionicons name={expired ? 'time-outline' : 'card-outline'} size={20} color={color} />
        <Text style={[styles.title, { color: p.text }]}>
          {expired ? t('stays.statusPaymentExpired') : t('stays.payNowTitle')}
        </Text>
      </View>
      <Text style={[styles.body, { color: p.text }]}>
        {expired
          ? t('stays.paymentExpiredBody')
          : due
            ? t('stays.payNowBody', { total, date: due })
            : t('stays.payNowBodyNoDate', { total })}
      </Text>
      {!expired ? (
        <>
          <Button onPress={pay} loading={busy} style={styles.button} accessibilityLabel={t('stays.payNowButton', { total })}>
            {t('stays.payNowButton', { total })}
          </Button>
          <Text style={[styles.note, { color: p.secondary }]}>{t('common.securePaymentNote')}</Text>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: theme.borderRadius.xl, padding: theme.spacing.lg, marginBottom: theme.spacing.md },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  title: { ...theme.typography.headline, flex: 1 },
  body: { ...theme.typography.subheadline, marginTop: theme.spacing.sm },
  button: { marginTop: theme.spacing.md },
  note: { ...theme.typography.caption1, marginTop: theme.spacing.sm, textAlign: 'center' },
  compact: { marginTop: theme.spacing.sm, gap: theme.spacing.xs, alignItems: 'flex-start' },
  compactText: { ...theme.typography.footnote },
});

export default PayNowBanner;
