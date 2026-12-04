/**
 * Riepilogo prezzo di un soggiorno (SPEC §5.1/§5.6): soggiorno, supplementi, costi del servizio
 * Nomadiqe e totale. Mostra SOLO importi del server (preventivo /api/bookings/quote o colonne
 * della prenotazione): nessun calcolo qui. La riga dei costi del servizio compare solo se > 0
 * (con le impostazioni di lancio è 0: il totale resta quello di oggi).
 */

import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator, type StyleProp, type ViewStyle } from 'react-native';

import { theme } from '../../theme';
import { useBookingPalette } from '../../screens/bookings/bookingUi';
import { formatEuroCents, useRevenueI18n } from '../../i18n/revenue';
import type { Booking, StayServerQuote } from '../../services/bookings.service';

export interface PriceBreakdownProps {
  nights: number;
  stayCents: number;
  extrasCents?: number;
  guestFeeCents?: number;
  guestFeePercent?: number | null;
  totalCents: number;
  /** Titolo sopra le righe (default "Riepilogo prezzo"); null per nasconderlo. */
  title?: string | null;
  /** Nota sotto il totale (es. "Nessun addebito ora…"). */
  note?: string | null;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Props dal preventivo del server. */
export function breakdownFromQuote(q: StayServerQuote): Omit<PriceBreakdownProps, 'title' | 'note' | 'style'> {
  return {
    nights: q.nights,
    stayCents: q.stayCents,
    extrasCents: q.extrasCents,
    guestFeeCents: q.guestFeeCents,
    guestFeePercent: q.guestFeePercent,
    totalCents: q.guestTotalCents,
  };
}

/**
 * Props dalle colonne della prenotazione (null se la riga non ha gli importi del programma
 * ricavi: prenotazioni storiche → si mostra solo il totale).
 */
export function breakdownFromBooking(b: Booking): Omit<PriceBreakdownProps, 'title' | 'note' | 'style'> | null {
  if (b.guest_total_cents === null || b.host_total_cents === null) return null;
  return {
    nights: b.nights ?? 0,
    stayCents: b.stay_cents ?? b.host_total_cents,
    extrasCents: b.extras_cents ?? 0,
    guestFeeCents: b.guest_fee_cents ?? 0,
    guestFeePercent: b.guest_fee_percent,
    totalCents: b.guest_total_cents,
  };
}

export function PriceBreakdown({
  nights,
  stayCents,
  extrasCents = 0,
  guestFeeCents = 0,
  guestFeePercent,
  totalCents,
  title,
  note,
  loading,
  style,
}: PriceBreakdownProps) {
  const p = useBookingPalette();
  const { locale, t } = useRevenueI18n();
  const money = (cents: number) => formatEuroCents(cents, locale);
  const nightsLabel = nights === 1 ? t('stays.nightsOne') : t('stays.nightsMany', { count: nights });
  const heading = title === undefined ? t('stays.breakdownTitle') : title;
  const percent =
    typeof guestFeePercent === 'number' && guestFeePercent > 0
      ? String(Math.round(guestFeePercent * 100) / 100).replace('.', locale === 'it' ? ',' : '.')
      : null;

  return (
    <View style={[styles.box, { backgroundColor: p.card }, style]} accessibilityRole="summary">
      {heading ? <Text style={[styles.title, { color: p.text }]}>{heading}</Text> : null}
      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={theme.colors.primary.blue} />
          <Text style={[styles.note, { color: p.secondary, marginTop: 0, marginLeft: theme.spacing.sm }]}>
            {t('stays.quoteLoading')}
          </Text>
        </View>
      ) : (
        <>
          {nights > 0 ? (
            <Row label={t('stays.stayLine', { nights: nightsLabel })} value={money(stayCents)} color={p.text} secondary={p.secondary} />
          ) : null}
          {extrasCents > 0 ? (
            <Row label={t('stays.extrasLine')} value={money(extrasCents)} color={p.text} secondary={p.secondary} />
          ) : null}
          {guestFeeCents > 0 ? (
            <Row
              label={percent ? t('stays.guestFeeWithPercent', { percent }) : t('stays.guestFeeLabel')}
              value={money(guestFeeCents)}
              color={p.text}
              secondary={p.secondary}
            />
          ) : null}
          <View style={[styles.divider, { backgroundColor: p.border }]} />
          <View style={styles.row}>
            <Text style={[styles.totalLabel, { color: p.text }]}>{t('stays.stayTotalLabel')}</Text>
            <Text style={[styles.totalValue, { color: p.text }]}>{money(totalCents)}</Text>
          </View>
          <Text style={[styles.note, { color: p.secondary }]}>{t('stays.totalAllIncluded')}</Text>
        </>
      )}
      {note ? <Text style={[styles.note, { color: p.secondary }]}>{note}</Text> : null}
    </View>
  );
}

function Row({ label, value, color, secondary }: { label: string; value: string; color: string; secondary: string }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: secondary }]} numberOfLines={2}>
        {label}
      </Text>
      <Text style={[styles.value, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: theme.borderRadius.xl, padding: theme.spacing.lg, marginBottom: theme.spacing.md },
  title: { ...theme.typography.headline, marginBottom: theme.spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 4, gap: theme.spacing.md },
  label: { ...theme.typography.subheadline, flex: 1 },
  value: { ...theme.typography.subheadline },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: theme.spacing.sm },
  totalLabel: { ...theme.typography.headline },
  totalValue: { ...theme.typography.headline, fontWeight: '700' },
  note: { ...theme.typography.footnote, marginTop: theme.spacing.xs },
  loadingRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: theme.spacing.sm },
});

export default PriceBreakdown;
