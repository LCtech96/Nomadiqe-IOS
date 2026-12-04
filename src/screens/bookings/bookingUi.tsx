/**
 * Componenti condivisi delle schermate prenotazioni (e dashboard jolly):
 * palette chiaro/scuro, header con freccia indietro, etichette di stato, righe info.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';

export interface BookingPalette {
  isDark: boolean;
  bg: string;
  text: string;
  secondary: string;
  card: string;
  border: string;
}

/** Colori della schermata in base al tema (stessi valori delle altre schermate del profilo). */
export function useBookingPalette(): BookingPalette {
  const { isDark } = useTheme();
  return {
    isDark,
    bg: isDark ? theme.colors.dark.background : theme.colors.light.background,
    text: isDark ? theme.colors.dark.label : theme.colors.light.label,
    secondary: isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel,
    card: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
    border: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
  };
}

export function ScreenHeader({
  title,
  onBack,
  right,
}: {
  title: string;
  onBack: () => void;
  right?: React.ReactNode;
}) {
  const p = useBookingPalette();
  return (
    <View style={styles.header}>
      <TouchableOpacity
        onPress={onBack}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        accessibilityRole="button"
        accessibilityLabel="Indietro"
      >
        <Ionicons name="arrow-back" size={24} color={p.text} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, { color: p.text }]} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.headerRight}>{right}</View>
    </View>
  );
}

export type Tone = 'success' | 'warning' | 'error' | 'neutral' | 'info';

const TONE_COLORS: Record<Tone, string> = {
  success: theme.colors.success,
  warning: theme.colors.warning,
  error: theme.colors.error,
  neutral: '#8E8E93',
  info: theme.colors.primary.blue,
};

export function StatusPill({ label, tone }: { label: string; tone: Tone }) {
  const color = TONE_COLORS[tone];
  return (
    <View style={[styles.pill, { backgroundColor: `${color}22`, borderColor: `${color}55` }]}>
      <Text style={[styles.pillText, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Etichetta + colore per lo stato di una prenotazione (bookings.status). */
export function bookingStatusInfo(status: string, isPast = false): { label: string; tone: Tone } {
  switch (String(status).toLowerCase()) {
    case 'confirmed':
      return isPast ? { label: 'Conclusa', tone: 'neutral' } : { label: 'Confermata', tone: 'success' };
    case 'completed':
      return { label: 'Completata', tone: 'neutral' };
    case 'cancelled':
      return { label: 'Annullata', tone: 'error' };
    case 'pending':
      return { label: 'In attesa', tone: 'warning' };
    default:
      return { label: status || '—', tone: 'neutral' };
  }
}

/** Etichetta + colore per lo stato di una richiesta di prenotazione (messaggio). */
export function requestStatusInfo(status: string): { label: string; tone: Tone } {
  switch (String(status).toLowerCase()) {
    case 'accepted':
      return { label: 'Accettata', tone: 'success' };
    case 'rejected':
      return { label: 'Rifiutata', tone: 'error' };
    default:
      return { label: 'In attesa', tone: 'warning' };
  }
}

/** Etichetta + colore per stati generici (richieste di servizio, collaborazioni, prenotazioni servizi). */
export function genericStatusInfo(status: string): { label: string; tone: Tone } {
  switch (String(status).toLowerCase()) {
    case 'pending':
      return { label: 'In attesa', tone: 'warning' };
    case 'accepted':
    case 'active':
    case 'in_progress':
      return { label: 'Accettata', tone: 'info' };
    case 'paid':
      return { label: 'Pagata', tone: 'success' };
    case 'unpaid':
      return { label: 'Da pagare', tone: 'warning' };
    case 'completed':
      return { label: 'Completata', tone: 'success' };
    case 'rejected':
    case 'declined':
      return { label: 'Rifiutata', tone: 'error' };
    case 'cancelled':
    case 'canceled':
      return { label: 'Annullata', tone: 'error' };
    case 'expired':
      return { label: 'Scaduta', tone: 'neutral' };
    default:
      return { label: status || '—', tone: 'neutral' };
  }
}

export function InfoRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const p = useBookingPalette();
  return (
    <View style={styles.infoRow}>
      <Text style={[styles.infoLabel, { color: p.secondary }]}>{label}</Text>
      <Text style={[strong ? styles.infoValueStrong : styles.infoValue, { color: p.text }]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  const p = useBookingPalette();
  return <Text style={[styles.sectionTitle, { color: p.text }]}>{children}</Text>;
}

export function EmptyState({
  icon,
  text,
  hint,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
  hint?: string;
}) {
  const p = useBookingPalette();
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={44} color={p.secondary} />
      <Text style={[styles.emptyText, { color: p.text }]}>{text}</Text>
      {hint ? <Text style={[styles.emptyHint, { color: p.secondary }]}>{hint}</Text> : null}
    </View>
  );
}

export function Notice({
  icon = 'information-circle-outline',
  tone = 'info',
  children,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: Tone;
  children: React.ReactNode;
}) {
  const p = useBookingPalette();
  const color = TONE_COLORS[tone];
  return (
    <View style={[styles.notice, { backgroundColor: `${color}14`, borderColor: `${color}44` }]}>
      <Ionicons name={icon} size={18} color={color} style={styles.noticeIcon} />
      <Text style={[styles.noticeText, { color: p.text }]}>{children}</Text>
    </View>
  );
}

export const bookingStyles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing.xl },
  scroll: { paddingHorizontal: theme.spacing.screenPadding, paddingBottom: 48 },
  card: {
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  cardRow: { flexDirection: 'row', alignItems: 'center' },
  thumb: { width: 64, height: 64, borderRadius: theme.borderRadius.lg, backgroundColor: 'rgba(120,120,128,0.2)' },
  thumbPlaceholder: { justifyContent: 'center', alignItems: 'center' },
  cardBody: { flex: 1, marginLeft: theme.spacing.md },
  cardTitle: { ...theme.typography.headline },
  cardSubtitle: { ...theme.typography.footnote, marginTop: 2 },
  cardMeta: { ...theme.typography.footnote, marginTop: 4 },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  actionsRow: { flexDirection: 'row', gap: theme.spacing.sm, marginTop: theme.spacing.md },
  flex1: { flex: 1 },
  errorText: { ...theme.typography.body, textAlign: 'center', marginTop: theme.spacing.md },
  linkText: { ...theme.typography.subheadline, fontWeight: '600', color: theme.colors.primary.blue },
});

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700', flex: 1, textAlign: 'center', marginHorizontal: theme.spacing.sm },
  headerRight: { minWidth: 24, alignItems: 'flex-end' },
  pill: {
    borderRadius: theme.borderRadius.full,
    borderWidth: 1,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  pillText: { ...theme.typography.caption1, fontWeight: '600' },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 6,
    gap: theme.spacing.md,
  },
  infoLabel: { ...theme.typography.subheadline },
  infoValue: { ...theme.typography.subheadline, flexShrink: 1, textAlign: 'right' },
  infoValueStrong: { ...theme.typography.headline, flexShrink: 1, textAlign: 'right' },
  sectionTitle: { ...theme.typography.title3, fontWeight: '700', marginTop: theme.spacing.lg, marginBottom: theme.spacing.md },
  empty: { alignItems: 'center', paddingVertical: theme.spacing['3xl'], paddingHorizontal: theme.spacing.xl },
  emptyText: { ...theme.typography.headline, marginTop: theme.spacing.md, textAlign: 'center' },
  emptyHint: { ...theme.typography.footnote, marginTop: theme.spacing.xs, textAlign: 'center' },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  noticeIcon: { marginRight: theme.spacing.sm, marginTop: 1 },
  noticeText: { ...theme.typography.footnote, flex: 1 },
});
