/**
 * Admin · Richieste assistenza
 *
 * Porting di components/admin/support-panel.tsx del sito:
 *  - GET /api/admin/support → tutti i ticket (filtrati qui per Aperte / Chiuse / Tutte,
 *    con i contatori sui filtri);
 *  - GET /api/admin/support/profiles?ids=[...] → nome, username, email e ruolo degli autori;
 *  - ricerca per oggetto, nome, username, email o id;
 *  - tocco su un ticket → AdminSupportThread (conversazione, risposta, chiusura).
 * Pull-to-refresh e ricarica silenziosa al ritorno dalla conversazione.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl } from 'react-native';

import { theme } from '../../theme';
import { adminGet, asArray, formatAdminDate, formatAdminRelative } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  ADMIN_TONE_COLORS,
  AdminBadge,
  AdminEmpty,
  AdminError,
  AdminListItem,
  AdminLoading,
  AdminNotice,
  AdminScreen,
  AdminSearchBar,
  AdminSegmented,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  fetchSupportProfiles,
  includesQuery,
  mcStyles,
  roleLabel,
  supportUserName,
  type SupportProfile,
  type SupportRequest,
} from './messages-collab/shared';

type StatusFilter = 'open' | 'closed' | 'all';

interface SupportData {
  requests: SupportRequest[];
  profiles: Record<string, SupportProfile>;
  /** true se i nomi degli autori non sono stati caricati */
  profilesFailed: boolean;
}

async function loadSupport(): Promise<SupportData> {
  const res = await adminGet<{ requests?: unknown } | null>('/api/admin/support');
  const requests = asArray<SupportRequest>(res?.requests).filter((r) => r && typeof r.id === 'string');
  let profiles: Record<string, SupportProfile> = {};
  let profilesFailed = false;
  try {
    profiles = await fetchSupportProfiles(requests.map((r) => r.user_id));
  } catch (err) {
    // I ticket restano visibili anche senza i nomi (si mostra l'inizio dell'id utente)
    console.warn('[admin-support] profili non caricati:', (err as Error)?.message);
    profilesFailed = true;
  }
  return { requests, profiles, profilesFailed };
}

function isOpen(r: SupportRequest): boolean {
  return String(r.status ?? '').toLowerCase() === 'open';
}

export default function SupportScreen({ navigation }: AdminRouteProps<'AdminSupport'>) {
  const p = useAdminPalette();
  const { data, loading, refreshing, error, reload, refresh } = useAdminList(loadSupport);
  const [filter, setFilter] = useState<StatusFilter>('open');
  const [query, setQuery] = useState('');

  const requests = data?.requests ?? [];
  const profiles = data?.profiles ?? {};
  const openCount = useMemo(() => requests.filter(isOpen).length, [requests]);
  const closedCount = requests.length - openCount;

  const filtered = useMemo(() => {
    const prof = data?.profiles ?? {};
    return (data?.requests ?? []).filter((r) => {
      if (filter === 'open' && !isOpen(r)) return false;
      if (filter === 'closed' && isOpen(r)) return false;
      const u = prof[r.user_id];
      return includesQuery(query, [r.subject, r.user_id, u?.full_name, u?.username, u?.email]);
    });
  }, [data, filter, query]);

  const openThread = useCallback(
    (ticketId: string) => {
      navigation.navigate('AdminSupportThread', { ticketId });
    },
    [navigation]
  );

  const renderItem = useCallback(
    ({ item }: { item: SupportRequest }) => {
      const u = profiles[item.user_id];
      const name = supportUserName(u, item.user_id);
      const role = u?.role ? ` · ${roleLabel(u.role)}` : '';
      const open = isOpen(item);
      const updated = item.updated_at && item.updated_at !== item.created_at ? ` · agg. ${formatAdminRelative(item.updated_at)}` : '';
      return (
        <View style={[styles.card, { backgroundColor: p.card }]}>
          <AdminListItem
            title={(item.subject || '').trim() || 'Senza oggetto'}
            subtitle={`${name}${role}`}
            meta={`${formatAdminDate(item.created_at)}${updated}`}
            icon={open ? 'help-buoy-outline' : 'checkmark-done-outline'}
            iconColor={open ? ADMIN_TONE_COLORS.info : ADMIN_TONE_COLORS.neutral}
            badge={<AdminBadge status={item.status ?? 'open'} />}
            onPress={() => openThread(item.id)}
            last
          />
        </View>
      );
    },
    [p.card, profiles, openThread]
  );

  const hasData = data !== null;

  const header = (
    <View>
      <Text style={[mcStyles.hint, styles.intro, { color: p.secondary }]}>
        {"Leggi i messaggi degli utenti (host, creator, jolly) e rispondi. L'utente riceve una notifica a ogni risposta."}
      </Text>
      <AdminSegmented<StatusFilter>
        options={[
          { value: 'open', label: 'Aperte', count: hasData ? openCount : undefined },
          { value: 'closed', label: 'Chiuse', count: hasData ? closedCount : undefined },
          { value: 'all', label: 'Tutte', count: hasData ? requests.length : undefined },
        ]}
        value={filter}
        onChange={setFilter}
      />
      <AdminSearchBar
        value={query}
        onChangeText={setQuery}
        placeholder="Cerca per oggetto, nome o email"
        style={styles.search}
      />
      {data?.profilesFailed ? (
        <AdminNotice tone="warning" title="Nomi non disponibili">
          {"Non è stato possibile caricare i profili degli utenti: al posto del nome compare l'inizio dell'id."}
        </AdminNotice>
      ) : null}
      {error && hasData ? (
        <AdminNotice tone="warning" title="Aggiornamento non riuscito">
          {error}
        </AdminNotice>
      ) : null}
      {!hasData && loading ? <AdminLoading text="Caricamento richieste…" /> : null}
      {!hasData && !loading && error ? <AdminError message={error} onRetry={() => void reload()} /> : null}
    </View>
  );

  const emptyText =
    query.trim().length > 0
      ? 'Nessuna richiesta corrisponde alla ricerca'
      : filter === 'open'
        ? 'Nessuna richiesta aperta'
        : filter === 'closed'
          ? 'Nessuna richiesta chiusa'
          : 'Nessuna richiesta';

  return (
    <AdminScreen
      title="Richieste assistenza"
      subtitle={hasData ? `${openCount} aperte · ${requests.length} totali` : undefined}
      scroll={false}
    >
      <FlatList
        data={hasData ? filtered : []}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={
          hasData && !loading ? (
            <AdminEmpty
              text={emptyText}
              icon={filter === 'open' && !query ? 'checkmark-done-outline' : 'file-tray-outline'}
              hint={filter === 'open' && !query ? 'Tutte le richieste hanno ricevuto risposta.' : undefined}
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
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={11}
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  intro: { marginBottom: theme.spacing.md },
  search: { marginTop: theme.spacing.sm, marginBottom: theme.spacing.md },
  card: {
    borderRadius: theme.borderRadius['2xl'],
    marginBottom: theme.spacing.sm,
    overflow: 'hidden',
  },
});
