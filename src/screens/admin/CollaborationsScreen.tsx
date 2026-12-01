/**
 * Admin · Collaborazioni
 *
 * Porting di app/admin-panel/collaborations (components/admin/admin-collaborations-panel.tsx
 * + admin-collaborations-kanban.tsx) del sito:
 *  - GET /api/admin/collaborations → tutte le richieste (qualsiasi coppia di ruoli: h2c, c2h,
 *    h2j, ...) con profili, dettagli, messaggi tra le parti e stato;
 *  - le colonne del kanban diventano filtri per stato (In attesa, Accettate, Contratto,
 *    Attive, Completate, Archivio) con i contatori; in più filtro per direzione e ricerca per
 *    nome, username, email, obiettivo o messaggio;
 *  - tocco su una collaborazione → foglio di dettaglio (CollabDetailModal) con "Sposta in…"
 *    = POST /api/admin/collaborations/{id}/override { status, note? } (aggiornamento locale
 *    immediato, come il kanban del sito), scheda admin delle parti e chat admin tra le due.
 * Parametro facoltativo `id` (es. dai link delle email): apre subito quel dettaglio.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CommonActions } from '@react-navigation/native';

import { theme } from '../../theme';
import { adminDisplayName, adminGet, adminPost, asArray, formatAdminDate } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminBadge,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminScreen,
  AdminSearchBar,
  AdminSegmented,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import CollabDetailModal from './messages-collab/CollabDetailModal';
import {
  COLLAB_COLUMNS,
  collabColumn,
  collabStatusInfo,
  directionLabel,
  includesQuery,
  mcStyles,
  notifySuccess,
  type ChatMessage,
  type CollabColumn,
  type CollabItem,
  type CollabStatus,
} from './messages-collab/shared';

interface CollabData {
  items: CollabItem[];
  /** "unified" (tabella collaboration_requests) o "legacy" (tabelle host_creator_* / creator_host_*) */
  source: string;
}

type ColumnFilter = CollabColumn | 'all';

/** La lista può contenere fino a 500 collaborazioni con i messaggi: timeout più ampio. */
const LOAD_TIMEOUT_MS = 60_000;
/** Attesa della chiusura del foglio prima di aprire un'altra schermata. */
const MODAL_CLOSE_DELAY_MS = 350;

async function loadCollaborations(): Promise<CollabData> {
  const res = await adminGet<{ items?: unknown; source?: unknown } | null>('/api/admin/collaborations', undefined, {
    timeoutMs: LOAD_TIMEOUT_MS,
  });
  const items = asArray<CollabItem>(res?.items)
    .filter((it) => it && typeof it.id === 'string')
    .map((it) => ({ ...it, messages: asArray<ChatMessage>(it.messages) }));
  return { items, source: typeof res?.source === 'string' ? res.source : 'unified' };
}

function dateRange(item: CollabItem): string {
  if (!item.requested_start_date && !item.requested_end_date) return '';
  const range = `${formatAdminDate(item.requested_start_date)} → ${formatAdminDate(item.requested_end_date)}`;
  return item.requested_nights ? `${range} · ${item.requested_nights} notti` : range;
}

const CollabCard = React.memo(function CollabCard({
  item,
  onPress,
}: {
  item: CollabItem;
  onPress: (id: string) => void;
}) {
  const p = useAdminPalette();
  const status = collabStatusInfo(item.status);
  const left = adminDisplayName(item.initiator ?? item.host ?? null, 'Utente');
  const right = adminDisplayName(item.target ?? item.creator ?? null, 'Utente');
  const goal = (item.collaboration_goal || '').trim();
  const dates = dateRange(item);
  const count = item.messages.length;

  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => onPress(item.id)}
      style={[mcStyles.card, { backgroundColor: p.card }]}
      accessibilityRole="button"
      accessibilityLabel={`${left} verso ${right}`}
    >
      <View style={mcStyles.cardTopRow}>
        <AdminBadge label={directionLabel(item.direction, item.initiator_role, item.target_role)} tone="primary" />
        <AdminBadge label={status.label} tone={status.tone} />
        <Text style={[styles.date, { color: p.tertiary }]}>{formatAdminDate(item.created_at)}</Text>
      </View>
      <Text style={[mcStyles.cardTitle, { color: p.text }]} numberOfLines={2}>
        {left} → {right}
      </Text>
      {goal ? (
        <Text style={[mcStyles.hint, styles.goal, { color: p.secondary }]} numberOfLines={2}>
          {goal}
        </Text>
      ) : null}
      <View style={styles.metaRow}>
        {dates ? (
          <View style={styles.metaItem}>
            <Ionicons name="calendar-outline" size={13} color={p.tertiary} />
            <Text style={[styles.metaText, { color: p.tertiary }]} numberOfLines={1}>
              {dates}
            </Text>
          </View>
        ) : null}
        <View style={styles.metaItem}>
          <Ionicons name="chatbubbles-outline" size={13} color={p.tertiary} />
          <Text style={[styles.metaText, { color: p.tertiary }]}>
            {count} {count === 1 ? 'messaggio' : 'messaggi'}
          </Text>
        </View>
        {item.admin_notes ? (
          <View style={styles.metaItem}>
            <Ionicons name="document-text-outline" size={13} color={p.tertiary} />
            <Text style={[styles.metaText, { color: p.tertiary }]}>Nota admin</Text>
          </View>
        ) : null}
        <Ionicons name="chevron-forward" size={16} color={p.tertiary} style={styles.chevron} />
      </View>
    </TouchableOpacity>
  );
});

export default function CollaborationsScreen({ navigation, route }: AdminRouteProps<'AdminCollaborations'>) {
  const p = useAdminPalette();
  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList(loadCollaborations, [], {
    // 500 collaborazioni con i messaggi: si ricarica solo con il pull-to-refresh
    reloadOnFocus: false,
  });

  const [column, setColumn] = useState<ColumnFilter>('all');
  const [direction, setDirection] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Parametro facoltativo (non ancora nel tipo della route): id della collaborazione da aprire
  const highlightId = (route.params as unknown as { id?: string } | undefined)?.id ?? null;
  const highlightHandled = useRef(false);
  const navTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (navTimer.current) clearTimeout(navTimer.current);
    },
    []
  );

  const items = useMemo(() => data?.items ?? [], [data]);
  const readOnly = data?.source === 'legacy';

  useEffect(() => {
    if (highlightHandled.current || !highlightId || !data) return;
    highlightHandled.current = true;
    if (data.items.some((it) => it.id === highlightId)) setSelectedId(highlightId);
  }, [data, highlightId]);

  // Direzioni presenti (h2c, c2h, h2j, ...) dalla più frequente
  const directionOptions = useMemo(() => {
    const counts = new Map<string, { count: number; label: string }>();
    for (const it of items) {
      const key = it.direction || 'unknown';
      const prev = counts.get(key);
      if (prev) prev.count += 1;
      else counts.set(key, { count: 1, label: directionLabel(it.direction, it.initiator_role, it.target_role) });
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .map(([value, info]) => ({ value, label: info.label, count: info.count }));
  }, [items]);

  // Filtri di direzione e ricerca (i contatori delle colonne si basano su questi)
  const searched = useMemo(
    () =>
      items.filter((it) => {
        if (direction !== 'all' && (it.direction || 'unknown') !== direction) return false;
        return includesQuery(query, [
          it.initiator?.full_name,
          it.initiator?.username,
          it.initiator?.email,
          it.target?.full_name,
          it.target?.username,
          it.target?.email,
          it.host?.full_name,
          it.host?.username,
          it.host?.email,
          it.creator?.full_name,
          it.creator?.username,
          it.creator?.email,
          it.message,
          it.collaboration_goal,
          it.offer_travel_budget_notes,
          it.admin_notes,
          it.id,
        ]);
      }),
    [items, direction, query]
  );

  const columnCounts = useMemo(() => {
    const counts: Record<CollabColumn, number> = {
      pending: 0,
      negotiation: 0,
      contract_pending: 0,
      active: 0,
      completed: 0,
      archived: 0,
    };
    for (const it of searched) counts[collabColumn(it.status)] += 1;
    return counts;
  }, [searched]);

  const filtered = useMemo(
    () => (column === 'all' ? searched : searched.filter((it) => collabColumn(it.status) === column)),
    [searched, column]
  );

  const selected = useMemo(
    () => (selectedId ? items.find((it) => it.id === selectedId) ?? null : null),
    [items, selectedId]
  );

  const openDetail = useCallback((id: string) => setSelectedId(id), []);
  const closeDetail = useCallback(() => setSelectedId(null), []);

  /** Chiude il foglio e poi esegue la navigazione (evita di aprire schermate sotto il modale). */
  const navigateAfterClose = useCallback((action: () => void) => {
    setSelectedId(null);
    if (navTimer.current) clearTimeout(navTimer.current);
    navTimer.current = setTimeout(action, MODAL_CLOSE_DELAY_MS);
  }, []);

  const openUser = useCallback(
    (userId: string) => {
      navigateAfterClose(() => navigation.navigate('AdminUserDetail', { userId }));
    },
    [navigateAfterClose, navigation]
  );

  const openChat = useCallback(
    (a: string, b: string) => {
      navigateAfterClose(() => navigation.dispatch(CommonActions.navigate('AdminChat', { a, b })));
    },
    [navigateAfterClose, navigation]
  );

  const changeStatus = useCallback(
    async (item: CollabItem, status: CollabStatus, note: string) => {
      await adminPost(`/api/admin/collaborations/${encodeURIComponent(item.id)}/override`, {
        status,
        note: note || undefined,
      });
      notifySuccess();
      // Come il kanban del sito: aggiornamento locale (la route salva la nota in admin_notes)
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) => (it.id === item.id ? { ...it, status, admin_notes: note || null } : it)),
            }
          : prev
      );
    },
    [setData]
  );

  const renderItem = useCallback(
    ({ item }: { item: CollabItem }) => <CollabCard item={item} onPress={openDetail} />,
    [openDetail]
  );

  const hasData = data !== null;
  const activeCount = columnCounts.negotiation + columnCounts.contract_pending + columnCounts.active;

  const header = (
    <View>
      <Text style={[mcStyles.hint, styles.intro, { color: p.secondary }]}>
        {'Tutte le richieste di collaborazione tra host, creator e jolly con dettagli, messaggi e condizioni. Tocca una collaborazione per aprirla o spostarla di stato.'}
      </Text>
      <AdminSearchBar
        value={query}
        onChangeText={setQuery}
        placeholder="Cerca per nome, email, obiettivo o messaggio"
        style={styles.search}
      />
      <AdminSegmented<ColumnFilter>
        options={[
          { value: 'all', label: 'Tutte', count: hasData ? searched.length : undefined },
          ...COLLAB_COLUMNS.map((c) => ({
            value: c.value as ColumnFilter,
            label: c.label,
            count: hasData ? columnCounts[c.value] : undefined,
          })),
        ]}
        value={column}
        onChange={setColumn}
      />
      {directionOptions.length > 1 ? (
        <AdminSegmented<string>
          options={[{ value: 'all', label: 'Tutte le direzioni' }, ...directionOptions]}
          value={direction}
          onChange={setDirection}
          style={styles.directions}
        />
      ) : null}
      {readOnly ? (
        <AdminNotice tone="warning" title="Dati dalle tabelle legacy">
          {'La tabella unificata delle collaborazioni non è disponibile: puoi consultare i dati ma non cambiare stato.'}
        </AdminNotice>
      ) : null}
      {error && hasData ? (
        <AdminNotice tone="warning" title="Aggiornamento non riuscito">
          {error}
        </AdminNotice>
      ) : null}
      {!hasData && loading ? <AdminLoading text="Caricamento collaborazioni…" /> : null}
      {!hasData && !loading && error ? <AdminError message={error} onRetry={() => void reload()} /> : null}
    </View>
  );

  return (
    <AdminScreen
      title="Collaborazioni"
      subtitle={hasData ? `${items.length} totali · ${columnCounts.pending} in attesa · ${activeCount} in corso` : undefined}
      scroll={false}
    >
      <FlatList
        data={hasData ? filtered : []}
        keyExtractor={(item) => `${item.direction}-${item.id}`}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={
          hasData && !loading ? (
            <AdminEmpty
              text="Nessuna collaborazione trovata"
              icon="briefcase-outline"
              hint={query.trim() || column !== 'all' || direction !== 'all' ? 'Prova a cambiare filtri o ricerca.' : undefined}
            />
          ) : undefined
        }
        contentContainerStyle={mcStyles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={theme.colors.primary.blue} />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={9}
        removeClippedSubviews
      />
      <CollabDetailModal
        item={selected}
        readOnly={readOnly}
        onClose={closeDetail}
        onStatusChange={changeStatus}
        onOpenUser={openUser}
        onOpenChat={openChat}
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  intro: { marginBottom: theme.spacing.md },
  search: { marginBottom: theme.spacing.sm },
  directions: { marginTop: 2 },
  date: { ...theme.typography.caption1, marginLeft: 'auto' },
  goal: { marginTop: 4 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
    marginTop: theme.spacing.sm,
  },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  metaText: { ...theme.typography.caption1, flexShrink: 1 },
  chevron: { marginLeft: 'auto' },
});
