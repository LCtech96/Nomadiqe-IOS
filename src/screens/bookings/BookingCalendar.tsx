/**
 * Calendario semplice per scegliere check-in / check-out.
 * - Settimana da lunedì; navigazione mese per mese tra minDate e maxDate.
 * - Notti chiuse dall'host (status 'closed' / 'kolbed') barrate e non selezionabili come notti
 *   del soggiorno; il giorno di check-out può cadere su una data chiusa (quella notte non si dorme).
 * - Sotto ogni giorno libero il prezzo della notte (prezzo del calendario host o prezzo base).
 */

import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { useBookingPalette } from './bookingUi';
import { addDaysIso, isBlockedStatus, stayNightDates, type DailyPriceItem } from '../../services/bookings.service';

const WEEKDAYS = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
const MONTHS = [
  'Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno',
  'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre',
];

interface BookingCalendarProps {
  /** Primo giorno selezionabile (YYYY-MM-DD, di solito oggi) */
  minDate: string;
  /** Ultimo giorno selezionabile (YYYY-MM-DD) */
  maxDate: string;
  pricingByDate: Record<string, DailyPriceItem>;
  basePriceEur: number;
  checkIn: string | null;
  checkOut: string | null;
  onChange: (checkIn: string | null, checkOut: string | null) => void;
  /** Messaggio da mostrare quando una scelta non è valida (null per cancellarlo) */
  onHint: (message: string | null) => void;
}

function isoOf(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function monthStart(iso: string): { year: number; month: number } {
  return { year: parseInt(iso.slice(0, 4), 10), month: parseInt(iso.slice(5, 7), 10) - 1 };
}

export function BookingCalendar({
  minDate,
  maxDate,
  pricingByDate,
  basePriceEur,
  checkIn,
  checkOut,
  onChange,
  onHint,
}: BookingCalendarProps) {
  const p = useBookingPalette();
  const first = monthStart(minDate);
  const last = monthStart(maxDate);
  const maxOffset = (last.year - first.year) * 12 + (last.month - first.month);
  const [offset, setOffset] = useState(() => {
    if (!checkIn) return 0;
    const sel = monthStart(checkIn);
    return Math.min(Math.max(0, (sel.year - first.year) * 12 + (sel.month - first.month)), maxOffset);
  });

  const year = first.year + Math.floor((first.month + offset) / 12);
  const month = (first.month + offset) % 12;

  const cells = useMemo(() => {
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    // getUTCDay: 0 = domenica → lunedì come primo giorno della settimana
    const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
    const out: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= daysInMonth; d++) out.push(isoOf(year, month, d));
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [year, month]);

  const isBlocked = (iso: string) => isBlockedStatus(pricingByDate[iso]?.status);
  const outOfRange = (iso: string) => iso < minDate || iso > maxDate;

  const nightPriceLabel = (iso: string): string | null => {
    const pc = pricingByDate[iso]?.price_cents;
    const eur = typeof pc === 'number' && pc > 0 ? pc / 100 : Number(basePriceEur) || 0;
    if (eur <= 0) return null;
    return `€${Math.round(eur)}`;
  };

  const handlePress = (iso: string) => {
    if (outOfRange(iso)) return;
    // Nessuna selezione o selezione completa: si riparte dal check-in
    if (!checkIn || (checkIn && checkOut)) {
      if (isBlocked(iso)) {
        onHint('Questa data non è disponibile per il check-in.');
        return;
      }
      onHint(null);
      onChange(iso, null);
      return;
    }
    // Check-in scelto: secondo tocco = check-out (o nuovo check-in se precedente)
    if (iso <= checkIn) {
      if (isBlocked(iso)) {
        onHint('Questa data non è disponibile per il check-in.');
        return;
      }
      onHint(null);
      onChange(iso, null);
      return;
    }
    const nights = stayNightDates(checkIn, iso);
    if (nights.some(isBlocked)) {
      onHint('Il periodo scelto include notti non disponibili. Scegli altre date.');
      return;
    }
    onHint(null);
    onChange(checkIn, iso);
  };

  const inRange = (iso: string) => !!checkIn && !!checkOut && iso > checkIn && iso < checkOut;

  return (
    <View>
      <View style={styles.monthRow}>
        <TouchableOpacity
          onPress={() => setOffset((o) => Math.max(0, o - 1))}
          disabled={offset === 0}
          style={[styles.monthBtn, offset === 0 && styles.disabled]}
          accessibilityLabel="Mese precedente"
        >
          <Ionicons name="chevron-back" size={20} color={p.text} />
        </TouchableOpacity>
        <Text style={[styles.monthTitle, { color: p.text }]}>
          {MONTHS[month]} {year}
        </Text>
        <TouchableOpacity
          onPress={() => setOffset((o) => Math.min(maxOffset, o + 1))}
          disabled={offset >= maxOffset}
          style={[styles.monthBtn, offset >= maxOffset && styles.disabled]}
          accessibilityLabel="Mese successivo"
        >
          <Ionicons name="chevron-forward" size={20} color={p.text} />
        </TouchableOpacity>
      </View>

      <View style={styles.grid}>
        {WEEKDAYS.map((w, i) => (
          <View key={`w${i}`} style={styles.cell}>
            <Text style={[styles.weekday, { color: p.secondary }]}>{w}</Text>
          </View>
        ))}
        {cells.map((iso, i) => {
          if (!iso) return <View key={`e${i}`} style={styles.cell} />;
          const disabled = outOfRange(iso);
          const blocked = !disabled && isBlocked(iso);
          const isStart = iso === checkIn;
          const isEnd = iso === checkOut;
          const selected = isStart || isEnd;
          const between = inRange(iso);
          const price = !disabled && !blocked ? nightPriceLabel(iso) : null;
          const dayColor = selected ? '#fff' : disabled || blocked ? p.secondary : p.text;
          return (
            <TouchableOpacity
              key={iso}
              style={styles.cell}
              onPress={() => handlePress(iso)}
              disabled={disabled}
              activeOpacity={0.7}
              accessibilityLabel={`${parseInt(iso.slice(8, 10), 10)} ${MONTHS[month]}${blocked ? ', non disponibile' : ''}`}
            >
              <View
                style={[
                  styles.day,
                  between && { backgroundColor: `${theme.colors.primary.blue}22` },
                  selected && { backgroundColor: theme.colors.primary.blue },
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    { color: dayColor },
                    (disabled || blocked) && styles.dayTextMuted,
                    blocked && styles.dayTextBlocked,
                  ]}
                >
                  {parseInt(iso.slice(8, 10), 10)}
                </Text>
                {price ? (
                  <Text style={[styles.price, { color: selected ? '#fff' : p.secondary }]} numberOfLines={1}>
                    {price}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: theme.colors.primary.blue }]} />
          <Text style={[styles.legendText, { color: p.secondary }]}>Selezionato</Text>
        </View>
        <View style={styles.legendItem}>
          <Text style={[styles.legendBlocked, { color: p.secondary }]}>12</Text>
          <Text style={[styles.legendText, { color: p.secondary }]}>Non disponibile</Text>
        </View>
      </View>
    </View>
  );
}

/** Ultimo giorno prenotabile: un anno da oggi. */
export function calendarMaxDate(minDate: string): string {
  return addDaysIso(minDate, 365);
}

const styles = StyleSheet.create({
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.sm,
  },
  monthBtn: { padding: theme.spacing.sm },
  disabled: { opacity: 0.3 },
  monthTitle: { ...theme.typography.headline },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', alignItems: 'center', paddingVertical: 2 },
  weekday: { ...theme.typography.caption1, fontWeight: '600', paddingVertical: 4 },
  day: {
    width: '92%',
    minHeight: 44,
    borderRadius: theme.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  dayText: { ...theme.typography.subheadline, fontWeight: '600' },
  dayTextMuted: { opacity: 0.45, fontWeight: '400' },
  dayTextBlocked: { textDecorationLine: 'line-through' },
  price: { fontSize: 9, lineHeight: 11, marginTop: 1 },
  legend: { flexDirection: 'row', gap: theme.spacing.lg, marginTop: theme.spacing.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 12, height: 12, borderRadius: 6 },
  legendBlocked: { ...theme.typography.caption1, textDecorationLine: 'line-through', opacity: 0.6 },
  legendText: { ...theme.typography.caption1 },
});
