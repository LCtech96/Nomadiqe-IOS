/**
 * Admin · Chat tra due utenti
 *
 * Porting di app/admin-panel/chat del sito (lettura della conversazione tra due utenti,
 * es. dagli avvisi "chat sospetta"):
 *  - GET /api/admin/chat?a=<uuid>&b=<uuid> → profili dei due utenti e ultimi 300 messaggi
 *    in ordine cronologico (sola lettura, come sul sito);
 *  - sul sito i due id arrivano nell'URL; qui si scelgono con il selettore utenti
 *    (GET /api/admin/users, ricerca per nome / username / email / id, oppure id incollato)
 *    o arrivano come parametri facoltativi { a, b } (es. da Collaborazioni → "Apri nella
 *    chat admin").
 * Messaggi dell'utente A a sinistra, dell'utente B a destra; "Inverti" scambia i lati.
 */

import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { adminDisplayName, adminGet, asArray } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminScreen,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import UserPickerModal from './messages-collab/UserPickerModal';
import { ChatBubble, PersonChip, isUuid, mcStyles, type AdminUserRef, type ChatMessage } from './messages-collab/shared';

/** Parametri facoltativi (non ancora nel tipo della route AdminChat). */
type ChatParams = { a?: string; b?: string } | undefined;

interface ChatData {
  users: AdminUserRef[];
  messages: ChatMessage[];
}

type Slot = 'a' | 'b';

/** Colore delle bolle dell'utente B (a destra). */
const B_BUBBLE_COLOR = '#0F8A5F';

function userFromParam(value?: string): AdminUserRef | null {
  return value && isUuid(value) ? { id: value.trim() } : null;
}

export default function ChatScreen({ navigation, route }: AdminRouteProps<'AdminChat'>) {
  const p = useAdminPalette();
  const params = route.params as unknown as ChatParams;
  const paramA = params?.a;
  const paramB = params?.b;

  const [userA, setUserA] = useState<AdminUserRef | null>(() => userFromParam(paramA));
  const [userB, setUserB] = useState<AdminUserRef | null>(() => userFromParam(paramB));
  const [pickerSlot, setPickerSlot] = useState<Slot | null>(null);

  // Nuovi parametri con la schermata già aperta (es. un'altra collaborazione)
  const firstParams = useRef(true);
  useEffect(() => {
    if (firstParams.current) {
      firstParams.current = false;
      return;
    }
    const a = userFromParam(paramA);
    const b = userFromParam(paramB);
    if (a && b) {
      setUserA(a);
      setUserB(b);
    }
  }, [paramA, paramB]);

  const aId = userA?.id ?? null;
  const bId = userB?.id ?? null;
  const sameUser = !!aId && !!bId && aId === bId;
  const ready = !!aId && !!bId && !sameUser;

  const { data, loading, refreshing, error, reload, refresh } = useAdminList<ChatData | null>(
    async () => {
      if (!aId || !bId || aId === bId) return null;
      const res = await adminGet<{ users?: unknown; messages?: unknown } | null>('/api/admin/chat', { a: aId, b: bId });
      return {
        users: asArray<AdminUserRef>(res?.users).filter((u) => u && typeof u.id === 'string'),
        messages: asArray<ChatMessage>(res?.messages).filter((m) => m && typeof m.id === 'string'),
      };
    },
    [aId, bId],
    { reloadOnFocus: false }
  );

  const listRef = useRef<FlatList<ChatMessage>>(null);
  const lastCount = useRef(-1);

  // Profili completi dalla risposta (utile quando gli utenti arrivano solo come id)
  const profileA = (aId && data?.users.find((u) => u.id === aId)) || userA;
  const profileB = (bId && data?.users.find((u) => u.id === bId)) || userB;
  const nameA = adminDisplayName(profileA, aId ? aId.slice(0, 8) : 'Utente A');
  const nameB = adminDisplayName(profileB, bId ? bId.slice(0, 8) : 'Utente B');
  const messages = ready ? data?.messages ?? [] : [];

  const swap = () => {
    setUserA(userB);
    setUserB(userA);
  };

  const openUser = (userId?: string | null) => {
    if (userId) navigation.navigate('AdminUserDetail', { userId });
  };

  const handleSelect = (user: AdminUserRef) => {
    if (pickerSlot === 'a') setUserA(user);
    else if (pickerSlot === 'b') setUserB(user);
    setPickerSlot(null);
  };

  const renderSlot = (slot: Slot) => {
    const profile = slot === 'a' ? profileA : profileB;
    const id = slot === 'a' ? aId : bId;
    const label = slot === 'a' ? 'Utente A (a sinistra)' : 'Utente B (a destra)';
    return (
      <View style={styles.slotRow}>
        <TouchableOpacity
          style={[styles.slot, { backgroundColor: p.inputBg }]}
          activeOpacity={0.7}
          onPress={() => setPickerSlot(slot)}
          accessibilityRole="button"
          accessibilityLabel={`Scegli ${label}`}
        >
          {profile ? (
            <PersonChip profile={profile} fallback={id ? id.slice(0, 8) : 'Utente'} label={label} avatarSize={32} />
          ) : (
            <View style={styles.slotEmpty}>
              <Ionicons name="person-add-outline" size={20} color={p.accent} />
              <View style={mcStyles.flex}>
                <Text style={[styles.slotLabel, { color: p.tertiary }]}>{label}</Text>
                <Text style={[styles.slotPlaceholder, { color: p.accent }]}>Scegli utente</Text>
              </View>
            </View>
          )}
        </TouchableOpacity>
        {id ? (
          <TouchableOpacity
            onPress={() => openUser(id)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Apri scheda utente"
            style={[styles.iconBtn, { backgroundColor: p.card }]}
          >
            <Ionicons name="person-circle-outline" size={20} color={p.accent} />
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  const pickerCard = (
    <View style={[styles.pickerCard, { backgroundColor: p.card }]}>
      {renderSlot('a')}
      <View style={styles.swapRow}>
        <TouchableOpacity
          onPress={swap}
          disabled={!userA && !userB}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Inverti utenti"
          style={[styles.swapBtn, { backgroundColor: p.inputBg }, !userA && !userB && styles.disabled]}
        >
          <Ionicons name="swap-vertical" size={16} color={p.accent} />
          <Text style={[styles.swapText, { color: p.accent }]}>Inverti</Text>
        </TouchableOpacity>
      </View>
      {renderSlot('b')}
    </View>
  );

  const header = (
    <View>
      {sameUser ? (
        <AdminNotice tone="warning" title="Stesso utente">
          {'Scegli due utenti diversi per leggere la loro conversazione.'}
        </AdminNotice>
      ) : null}
      {ready && error && data ? (
        <AdminNotice tone="warning" title="Aggiornamento non riuscito">
          {error}
        </AdminNotice>
      ) : null}
      {ready && !data && loading ? <AdminLoading text="Caricamento chat…" /> : null}
      {ready && !data && !loading && error ? <AdminError message={error} onRetry={() => void reload()} /> : null}
      {ready && data && messages.length > 0 ? (
        <Text style={[styles.countLabel, { color: p.secondary }]}>
          {messages.length} {messages.length === 1 ? 'messaggio' : 'messaggi'}
          {messages.length >= 300 ? ' (ultimi 300)' : ''}
        </Text>
      ) : null}
    </View>
  );

  const empty = !ready ? (
    !sameUser ? (
      <AdminEmpty
        icon="chatbubble-ellipses-outline"
        text="Scegli due utenti"
        hint="Leggi la conversazione privata tra due utenti, ad esempio dopo un avviso di chat sospetta. Vengono mostrati gli ultimi 300 messaggi."
      />
    ) : null
  ) : data && !loading ? (
    <AdminEmpty icon="chatbubbles-outline" text="Nessun messaggio tra questi utenti" />
  ) : null;

  return (
    <AdminScreen title="Chat tra utenti" subtitle={ready ? `${nameA} ↔ ${nameB}` : 'Sola lettura'} scroll={false}>
      <View style={styles.top}>{pickerCard}</View>
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => {
          const fromA = item.sender_id === aId;
          return (
            <ChatBubble
              side={fromA ? 'left' : 'right'}
              color={B_BUBBLE_COLOR}
              author={fromA ? nameA : item.sender_id === bId ? nameB : item.sender_id.slice(0, 8)}
              text={item.content}
              time={item.created_at}
            />
          );
        }}
        ListHeaderComponent={header}
        ListEmptyComponent={empty ?? undefined}
        contentContainerStyle={mcStyles.listContent}
        refreshControl={
          ready ? (
            <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={theme.colors.primary.blue} />
          ) : undefined
        }
        onContentSizeChange={() => {
          // In fondo alla conversazione quando arrivano i messaggi
          if (messages.length !== lastCount.current) {
            lastCount.current = messages.length;
            if (messages.length > 0) listRef.current?.scrollToEnd({ animated: false });
          }
        }}
        showsVerticalScrollIndicator={false}
        initialNumToRender={30}
      />
      <UserPickerModal
        visible={pickerSlot !== null}
        title={pickerSlot === 'b' ? 'Scegli utente B' : 'Scegli utente A'}
        excludeId={pickerSlot === 'a' ? bId : pickerSlot === 'b' ? aId : null}
        onSelect={handleSelect}
        onClose={() => setPickerSlot(null)}
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: theme.spacing.screenPadding, paddingTop: theme.spacing.xs },
  pickerCard: {
    borderRadius: theme.borderRadius['2xl'],
    padding: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  slotRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  slot: {
    flex: 1,
    borderRadius: theme.borderRadius.xl,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    minHeight: 52,
    justifyContent: 'center',
  },
  slotEmpty: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  slotLabel: {
    ...theme.typography.caption2,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  slotPlaceholder: { ...theme.typography.subheadline, fontWeight: '600', marginTop: 1 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapRow: { alignItems: 'center', marginVertical: 6 },
  swapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: theme.spacing.md,
    height: 28,
    borderRadius: 14,
  },
  swapText: { ...theme.typography.caption1, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  countLabel: {
    ...theme.typography.caption1,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: theme.spacing.xs,
    marginLeft: theme.spacing.xs,
  },
});
