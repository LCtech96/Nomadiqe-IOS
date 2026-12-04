/**
 * Card "Commissioni da saldare" nelle prenotazioni dell'host (SPEC §5.5/§5.6): commissioni
 * Nomadiqe sulle prenotazioni pagate con bonifico (GET /api/host/dues). Mostra quante sono
 * aperte, il totale e l'avviso se qualcuna è scaduta; "Vedi" apre HostDuesScreen
 * (rotta AccountHostDues). Senza commissioni aperte (o se la route non risponde) non mostra nulla.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { useBookingPalette } from '../../screens/bookings/bookingUi';
import { formatEuroCents, useRevenueI18n } from '../../i18n/revenue';
import { BookingsService, dueIsOverdue, type HostDue } from '../../services/bookings.service';

export interface HostDuesCardProps {
  onOpen: () => void;
  /** Cambiarlo forza una nuova lettura (es. pull-to-refresh della schermata). */
  refreshKey?: number;
  style?: StyleProp<ViewStyle>;
}

export function HostDuesCard({ onOpen, refreshKey, style }: HostDuesCardProps) {
  const p = useBookingPalette();
  const { locale, t } = useRevenueI18n();
  const [open, setOpen] = useState<HostDue[]>([]);
  const [overdue, setOverdue] = useState(false);

  const load = useCallback(async () => {
    try {
      const summary = await BookingsService.getHostDues();
      const list = summary.dues.filter((d) => d.status === 'due');
      setOpen(list);
      setOverdue(list.some((d) => dueIsOverdue(d, summary.graceDays)));
    } catch {
      setOpen([]);
      setOverdue(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (open.length === 0) return null;

  const total = open.reduce((sum, d) => sum + d.amount_cents, 0);
  const color = overdue ? theme.colors.error : theme.colors.warning;

  return (
    <TouchableOpacity
      style={[styles.card, { backgroundColor: `${color}14`, borderColor: `${color}44` }, style]}
      onPress={onOpen}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={t('stays.hostDuesTitle')}
    >
      <Ionicons name={overdue ? 'alert-circle-outline' : 'receipt-outline'} size={22} color={color} />
      <View style={styles.body}>
        <Text style={[styles.title, { color: p.text }]}>{t('stays.hostDuesTitle')}</Text>
        <Text style={[styles.text, { color: p.secondary }]}>
          {t('stays.duesCardBody', { count: open.length, total: formatEuroCents(total, locale) })}
        </Text>
        {overdue ? <Text style={[styles.text, { color: theme.colors.error }]}>{t('stays.duesCardOverdue')}</Text> : null}
      </View>
      <Text style={styles.action}>{t('stays.duesCardAction')}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    borderWidth: 1,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  body: { flex: 1 },
  title: { ...theme.typography.headline },
  text: { ...theme.typography.footnote, marginTop: 2 },
  action: { ...theme.typography.subheadline, fontWeight: '600', color: theme.colors.primary.blue },
});

export default HostDuesCard;
