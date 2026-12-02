/**
 * Riga di una collaborazione (lista "Le mie collaborazioni" e riepilogo della Dashboard):
 * controparte, ruolo · obiettivo, data · step, prossima azione e stato. Il tocco apre il dettaglio.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Avatar } from '../../../components/ui';
import { theme } from '../../../theme';
import { collaborationStatusLabel } from '../../../services/collaboration.service';
import {
  collabNextAction,
  collabRoleLabel,
  collabStatusTone,
  collabStep,
  formatCollabDate,
  type CollabListItem,
} from '../../../services/collaborationLists.service';
import { StatusPill, useBookingPalette } from '../../bookings/bookingUi';

export function CollabRow({
  item,
  onPress,
  compact = false,
}: {
  item: CollabListItem;
  onPress: (collaborationId: string) => void;
  /** Riepilogo della Dashboard: niente obiettivo, solo nome/ruolo, step e prossima azione */
  compact?: boolean;
}) {
  const p = useBookingPalette();
  const action = collabNextAction(item);
  const name = item.counterpart?.full_name || item.counterpart?.username || 'Utente';
  const role = collabRoleLabel(item.counterpart_role ?? item.counterpart?.role);
  const goal = compact ? '' : (item.goal || '').trim();
  const subtitle = [role, goal].filter(Boolean).join(' · ');
  const statusLabel = collaborationStatusLabel(item.status, 'it');
  const meta = `${formatCollabDate(item.created_at)} · Step ${collabStep(item)} di 5`;

  return (
    <TouchableOpacity
      style={[styles.row, { backgroundColor: p.card }]}
      onPress={() => onPress(item.id)}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${statusLabel}, ${action.label}`}
    >
      <Avatar uri={item.counterpart?.avatar_url} size={44} />
      <View style={styles.body}>
        <View style={styles.topRow}>
          <Text style={[styles.name, { color: p.text }]} numberOfLines={1}>
            {name}
          </Text>
          <StatusPill label={statusLabel} tone={collabStatusTone(item.status)} />
        </View>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: p.secondary }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
        <Text style={[styles.meta, { color: p.secondary }]} numberOfLines={1}>
          {meta}
        </Text>
        <View style={styles.actionRow}>
          {action.needsAction ? <View style={styles.actionDot} /> : null}
          <Text
            style={[styles.action, action.needsAction ? styles.actionStrong : { color: p.secondary }]}
            numberOfLines={1}
          >
            {action.label}
          </Text>
        </View>
      </View>
      <Ionicons name="chevron-forward" size={20} color={p.secondary} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.sm,
  },
  body: { flex: 1, minWidth: 0 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  name: { ...theme.typography.body, fontWeight: '600', flexShrink: 1 },
  subtitle: { ...theme.typography.footnote, marginTop: 2 },
  meta: { ...theme.typography.caption1, marginTop: 2 },
  actionRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  actionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.primary.blue,
    marginRight: 6,
  },
  action: { ...theme.typography.footnote, flexShrink: 1 },
  actionStrong: { color: theme.colors.primary.blue, fontWeight: '700' },
});
