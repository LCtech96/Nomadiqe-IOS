/**
 * Calendario mensile per scegliere un intervallo di date (arrivo → partenza) in formato YYYY-MM-DD.
 * Stesso schema del calendario di kolbed/CollaborationRequestSheet (date-fns, nessuna dipendenza nuova).
 * Primo tocco = arrivo, secondo tocco (successivo) = partenza; un tocco prima dell'arrivo lo sposta.
 */

import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  isBefore,
  startOfDay,
  startOfMonth,
  subMonths,
} from 'date-fns';
import { it as localeIt } from 'date-fns/locale';

import { theme } from '../../theme';
import { parseCollabDate } from '../../services/collaboration.service';
import { useBookingPalette } from '../bookings/bookingUi';

const WEEK_DAYS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

export function CollabDateRangePicker({
  start,
  end,
  onChange,
  disabled,
}: {
  start: string | null;
  end: string | null;
  onChange: (start: string | null, end: string | null) => void;
  disabled?: boolean;
}) {
  const p = useBookingPalette();
  const [month, setMonth] = useState<Date>(() => parseCollabDate(start) ?? new Date());
  const today = startOfDay(new Date());

  const cells = useMemo(() => {
    const first = startOfMonth(month);
    const days = eachDayOfInterval({ start: first, end: endOfMonth(month) });
    const pad = (first.getDay() + 6) % 7;
    return [...Array<null>(pad).fill(null), ...days];
  }, [month]);

  const onDayPress = (day: Date) => {
    if (disabled || isBefore(day, today)) return;
    const key = format(day, 'yyyy-MM-dd');
    if (!start || (start && end)) {
      onChange(key, null);
      return;
    }
    if (key <= start) {
      onChange(key, null);
      return;
    }
    onChange(start, key);
  };

  const canGoBack = startOfMonth(month).getTime() > startOfMonth(today).getTime();

  return (
    <View style={[styles.box, { borderColor: p.border }]}>
      <View style={styles.nav}>
        <TouchableOpacity
          onPress={() => canGoBack && setMonth((m) => subMonths(m, 1))}
          disabled={!canGoBack}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Mese precedente"
          style={!canGoBack && styles.navDisabled}
        >
          <Ionicons name="chevron-back" size={22} color={p.text} />
        </TouchableOpacity>
        <Text style={[styles.monthTitle, { color: p.text }]}>{format(month, 'MMMM yyyy', { locale: localeIt })}</Text>
        <TouchableOpacity
          onPress={() => setMonth((m) => addMonths(m, 1))}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Mese successivo"
        >
          <Ionicons name="chevron-forward" size={22} color={p.text} />
        </TouchableOpacity>
      </View>
      <View style={styles.weekRow}>
        {WEEK_DAYS.map((w) => (
          <Text key={w} style={[styles.weekDay, { color: p.secondary }]}>
            {w}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {cells.map((day, i) => {
          if (!day) return <View key={`pad-${i}`} style={styles.cell} />;
          const key = format(day, 'yyyy-MM-dd');
          const past = isBefore(day, today);
          const isEdge = key === start || key === end;
          const inRange = !!start && !!end && key > start && key < end;
          return (
            <TouchableOpacity
              key={key}
              style={[
                styles.cell,
                inRange && { backgroundColor: `${theme.colors.primary.blue}22` },
                isEdge && styles.cellEdge,
              ]}
              onPress={() => onDayPress(day)}
              disabled={disabled || past}
              accessibilityRole="button"
              accessibilityLabel={format(day, 'd MMMM yyyy', { locale: localeIt })}
              accessibilityState={{ selected: isEdge, disabled: disabled || past }}
            >
              <Text style={[styles.dayText, { color: isEdge ? '#FFFFFF' : past ? `${p.secondary}66` : p.text }]}>
                {format(day, 'd')}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: theme.borderRadius.lg, padding: theme.spacing.md },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: theme.spacing.sm },
  navDisabled: { opacity: 0.3 },
  monthTitle: { ...theme.typography.headline, textTransform: 'capitalize' },
  weekRow: { flexDirection: 'row', marginBottom: 4 },
  weekDay: { flex: 1, textAlign: 'center', ...theme.typography.caption1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  cellEdge: { backgroundColor: theme.colors.primary.blue },
  dayText: { ...theme.typography.footnote, fontWeight: '600' },
});
