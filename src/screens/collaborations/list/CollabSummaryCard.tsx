/**
 * Riepilogo "Le mie collaborazioni" della Dashboard (versione nativa di
 * components/collaborations/collab-summary-card.tsx del sito):
 * conteggi In attesa / Attive / Completate, le prime 3 collaborazioni che richiedono un'azione
 * e "Vedi tutte" → lista nativa (CollabList). I dati li carica la Dashboard.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../../theme';
import {
  collabSummaryCounts,
  sortCollabsByAction,
  type CollabListItem,
} from '../../../services/collaborationLists.service';
import { StatusPill, useBookingPalette } from '../../bookings/bookingUi';
import { CollabRow } from './CollabRow';

const TEXTS = {
  title: 'Le mie collaborazioni',
  pending: 'In attesa',
  active: 'Attive',
  completed: 'Completate',
  loading: 'Caricamento…',
  error: 'Impossibile caricare le collaborazioni. Riprova più tardi.',
  retry: 'Riprova',
  empty: 'Nessuna collaborazione ancora.',
  emptyHint: 'Le richieste di collaborazione che invii o ricevi compaiono qui.',
  openAll: 'Vedi tutte',
};

const TOP_COUNT = 3;

export function CollabSummaryCard({
  items,
  aggregate,
  loading,
  error,
  excludeIds,
  onOpen,
  onOpenAll,
  onRetry,
}: {
  items: CollabListItem[];
  aggregate: Record<string, number>;
  loading: boolean;
  error: boolean;
  /** Collaborazioni già mostrate sopra (es. richieste da accettare dell'host): non si ripetono */
  excludeIds?: string[];
  onOpen: (collaborationId: string) => void;
  onOpenAll: () => void;
  onRetry?: () => void;
}) {
  const p = useBookingPalette();
  const counts = collabSummaryCounts(aggregate);
  const excluded = new Set(excludeIds ?? []);
  const top = sortCollabsByAction(items.filter((it) => !excluded.has(it.id))).slice(0, TOP_COUNT);
  const showLoading = loading && items.length === 0;
  const showError = error && !loading && items.length === 0;
  const showEmpty = !loading && !error && items.length === 0;

  return (
    <View style={[styles.card, { backgroundColor: p.card }]}>
      <View style={styles.titleRow}>
        <Ionicons name="people-outline" size={20} color={theme.colors.primary.blue} />
        <Text style={[styles.title, { color: p.text }]} numberOfLines={1}>
          {TEXTS.title}
        </Text>
        {items.length > 0 ? (
          <TouchableOpacity onPress={onOpenAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={styles.link}>{TEXTS.openAll}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.counts}>
        <StatusPill label={`${counts.pending} ${TEXTS.pending}`} tone="warning" />
        <StatusPill label={`${counts.active} ${TEXTS.active}`} tone="info" />
        <StatusPill label={`${counts.completed} ${TEXTS.completed}`} tone="success" />
      </View>

      {showLoading ? (
        <View style={styles.stateRow}>
          <ActivityIndicator size="small" color={theme.colors.primary.blue} />
          <Text style={[styles.stateText, { color: p.secondary }]}>{TEXTS.loading}</Text>
        </View>
      ) : null}

      {showError ? (
        <View style={styles.stateBlock}>
          <Text style={[styles.stateText, { color: p.secondary }]}>{TEXTS.error}</Text>
          {onRetry ? (
            <TouchableOpacity onPress={onRetry} style={styles.retryBtn} accessibilityRole="button">
              <Ionicons name="refresh" size={16} color={theme.colors.primary.blue} />
              <Text style={styles.link}>{TEXTS.retry}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {showEmpty ? (
        <View style={styles.stateBlock}>
          <Text style={[styles.emptyText, { color: p.text }]}>{TEXTS.empty}</Text>
          <Text style={[styles.stateText, { color: p.secondary }]}>{TEXTS.emptyHint}</Text>
        </View>
      ) : null}

      {top.length > 0 ? (
        <View style={styles.rows}>
          {top.map((it) => (
            <CollabRow key={it.id} item={it} onPress={onOpen} compact />
          ))}
        </View>
      ) : null}

      {items.length > 0 ? (
        <TouchableOpacity
          style={[styles.openAllBtn, { borderColor: p.border }]}
          onPress={onOpenAll}
          activeOpacity={0.75}
          accessibilityRole="button"
        >
          <Ionicons name="people-outline" size={18} color={theme.colors.primary.blue} />
          <Text style={styles.link}>{TEXTS.openAll}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
    marginTop: theme.spacing.lg,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  title: { ...theme.typography.headline, fontWeight: '700', flex: 1 },
  link: { ...theme.typography.subheadline, fontWeight: '600', color: theme.colors.primary.blue },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginTop: theme.spacing.md },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.md,
  },
  stateBlock: { marginTop: theme.spacing.md },
  stateText: { ...theme.typography.footnote },
  emptyText: { ...theme.typography.subheadline, fontWeight: '600', marginBottom: 2 },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: theme.spacing.sm,
    alignSelf: 'flex-start',
  },
  rows: { marginTop: theme.spacing.md },
  openAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
});
