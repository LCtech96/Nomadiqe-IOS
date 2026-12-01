/**
 * Admin · Messaggi Host ↔ Creator (moderazione)
 *
 * Porting di components/admin/host-creator-messages-panel.tsx del sito:
 *  - GET /api/admin/host-creator-messages → messaggi in coda (pending, dal più vecchio);
 *  - POST /api/admin/host-creator-messages/{id}/approve → il messaggio viene recapitato;
 *  - POST /api/admin/host-creator-messages/{id}/reject { rejectionMessage? } → il mittente
 *    riceve il disclaimer personalizzato (se vuoto, il testo standard del sito).
 * Dopo ogni azione l'elemento sparisce subito dalla lista e la coda viene ricaricata.
 * Il tocco su mittente o destinatario apre la scheda admin dell'utente.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import {
  adminGet,
  adminPost,
  asArray,
  formatAdminDateTime,
  formatAdminRelative,
} from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminActionButtons,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminScreen,
  AdminSearchBar,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import { PersonChip, includesQuery, mcStyles, notifySuccess, type AdminUserRef } from './messages-collab/shared';

interface QueueMessage {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string | null;
  status: string | null;
  rejection_message?: string | null;
  created_at: string | null;
  sender?: AdminUserRef | null;
  receiver?: AdminUserRef | null;
}

async function loadQueue(): Promise<QueueMessage[]> {
  const res = await adminGet<{ messages?: unknown } | null>('/api/admin/host-creator-messages');
  return asArray<QueueMessage>(res?.messages).filter((m) => m && typeof m.id === 'string');
}

export default function HostCreatorMessagesScreen({ navigation }: AdminRouteProps<'AdminHostCreatorMessages'>) {
  const p = useAdminPalette();
  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList(loadQueue);
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () =>
      (data ?? []).filter((m) =>
        includesQuery(query, [
          m.content,
          m.sender?.full_name,
          m.sender?.username,
          m.receiver?.full_name,
          m.receiver?.username,
        ])
      ),
    [data, query]
  );

  const removeLocal = useCallback(
    (id: string) => {
      setData((prev) => (prev ? prev.filter((m) => m.id !== id) : prev));
    },
    [setData]
  );

  const approve = useCallback(
    async (id: string) => {
      await adminPost(`/api/admin/host-creator-messages/${encodeURIComponent(id)}/approve`);
      notifySuccess();
      removeLocal(id);
      void reload();
    },
    [reload, removeLocal]
  );

  const reject = useCallback(
    async (id: string, reason?: string) => {
      await adminPost(`/api/admin/host-creator-messages/${encodeURIComponent(id)}/reject`, {
        rejectionMessage: reason || undefined,
      });
      notifySuccess();
      removeLocal(id);
      void reload();
    },
    [reload, removeLocal]
  );

  const openUser = useCallback(
    (userId?: string | null) => {
      if (userId) navigation.navigate('AdminUserDetail', { userId });
    },
    [navigation]
  );

  const renderItem = useCallback(
    ({ item }: { item: QueueMessage }) => (
      <View style={[mcStyles.card, { backgroundColor: p.card }]}>
        <PersonChip
          label="Da"
          profile={item.sender}
          fallback={item.sender_id ? item.sender_id.slice(0, 8) : '?'}
          onPress={() => openUser(item.sender?.id ?? item.sender_id)}
        />
        <View style={styles.arrowRow}>
          <Ionicons name="arrow-down" size={16} color={p.tertiary} />
        </View>
        <PersonChip
          label="A"
          profile={item.receiver}
          fallback={item.receiver_id ? item.receiver_id.slice(0, 8) : '?'}
          onPress={() => openUser(item.receiver?.id ?? item.receiver_id)}
        />
        <View style={[mcStyles.quote, { borderLeftColor: p.accent }]}>
          <Text style={[mcStyles.body, { color: p.text }]} selectable>
            {(item.content || '').trim() || '(messaggio vuoto)'}
          </Text>
        </View>
        <Text style={[mcStyles.meta, { color: p.tertiary }]}>
          {formatAdminRelative(item.created_at)} · {formatAdminDateTime(item.created_at)}
        </Text>
        <AdminActionButtons
          style={mcStyles.gapTop}
          approveConfirmTitle="Approvare il messaggio?"
          approveConfirmMessage="Il messaggio verrà recapitato al destinatario."
          onApprove={() => approve(item.id)}
          onReject={(reason) => reject(item.id, reason)}
          rejectPrompt={{
            title: 'Rifiuta messaggio',
            message:
              "Scrivi un messaggio personalizzato che il mittente vedrà come motivazione del rifiuto. Se lo lasci vuoto verrà usato il testo standard.",
            placeholder: 'Es: Il messaggio contiene informazioni di contatto esterne non consentite…',
            maxLength: 1000,
          }}
        />
      </View>
    ),
    [p.accent, p.card, p.tertiary, p.text, approve, reject, openUser]
  );

  const hasData = data !== null;

  const header = (
    <View>
      <Text style={[mcStyles.hint, styles.intro, { color: p.secondary }]}>
        {
          'I messaggi tra host e creator passano dalla moderazione: approvali per recapitarli oppure rifiutali con un disclaimer personalizzato.'
        }
      </Text>
      {hasData && data.length > 3 ? (
        <AdminSearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Cerca per nome o testo"
          style={styles.search}
        />
      ) : null}
      {error && hasData ? (
        <AdminNotice tone="warning" title="Aggiornamento non riuscito">
          {error}
        </AdminNotice>
      ) : null}
      {!hasData && loading ? <AdminLoading text="Caricamento messaggi…" /> : null}
      {!hasData && !loading && error ? <AdminError message={error} onRetry={() => void reload()} /> : null}
    </View>
  );

  return (
    <AdminScreen
      title="Messaggi Host ↔ Creator"
      subtitle={hasData ? `${data.length} in attesa di moderazione` : undefined}
      scroll={false}
    >
      <FlatList
        data={hasData ? filtered : []}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={
          hasData && !loading ? (
            query.trim() ? (
              <AdminEmpty text="Nessun messaggio corrisponde alla ricerca" />
            ) : (
              <AdminEmpty
                text="Nessun messaggio in attesa di moderazione"
                icon="chatbubbles-outline"
                hint="I nuovi messaggi tra host e creator compariranno qui."
              />
            )
          ) : undefined
        }
        contentContainerStyle={mcStyles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={theme.colors.primary.blue} />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={9}
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  intro: { marginBottom: theme.spacing.md },
  search: { marginBottom: theme.spacing.md },
  arrowRow: { paddingLeft: 9, paddingVertical: 2 },
});
