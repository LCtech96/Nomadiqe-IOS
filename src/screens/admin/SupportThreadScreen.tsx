/**
 * Admin · Richiesta di assistenza (conversazione)
 *
 * Porting del dettaglio di components/admin/support-panel.tsx del sito:
 *  - GET /api/admin/support/{id} → ticket + messaggi (con allegati, apribili a schermo intero);
 *  - GET /api/admin/support/profiles?ids=[userId] → nome, email e ruolo dell'utente;
 *  - POST /api/admin/support/{id} { message, close } → risposta (l'utente riceve una
 *    notifica) con opzione "Chiudi la richiesta dopo l'invio";
 *  - POST /api/admin/support/{id} { message: "", close: true } → chiudi senza rispondere.
 * Come sul sito si può rispondere solo alle richieste aperte.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TextInput,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import {
  adminGet,
  adminPost,
  asArray,
  errorMessage,
  formatAdminDateTime,
} from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminBadge,
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminRow,
  AdminScreen,
  confirmAlert,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  ChatBubble,
  PersonChip,
  fetchSupportProfiles,
  mcStyles,
  notifySuccess,
  supportAttachments,
  supportUserName,
  type SupportMessage,
  type SupportProfile,
  type SupportRequest,
} from './messages-collab/shared';

interface ThreadData {
  request: SupportRequest;
  messages: SupportMessage[];
  profile: SupportProfile | null;
}

/** Lunghezza massima della risposta (evita invii accidentali enormi). */
const MAX_REPLY_LENGTH = 5000;

async function loadThread(ticketId: string): Promise<ThreadData> {
  const res = await adminGet<{ request?: SupportRequest | null; messages?: unknown } | null>(
    `/api/admin/support/${encodeURIComponent(ticketId)}`
  );
  const request = res?.request;
  if (!request || typeof request.id !== 'string') throw new Error('Richiesta non trovata.');
  const messages = asArray<SupportMessage>(res?.messages).filter((m) => m && typeof m.id === 'string');
  let profile: SupportProfile | null = null;
  if (request.user_id) {
    try {
      const profiles = await fetchSupportProfiles([request.user_id]);
      profile = profiles[request.user_id] ?? null;
    } catch (err) {
      // Il ticket resta leggibile anche senza il nome dell'utente
      console.warn('[admin-support] profilo non caricato:', (err as Error)?.message);
    }
  }
  return { request, messages, profile };
}

export default function SupportThreadScreen({ navigation, route }: AdminRouteProps<'AdminSupportThread'>) {
  const ticketId = route.params.ticketId;
  const p = useAdminPalette();
  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList(
    () => loadThread(ticketId),
    [ticketId]
  );

  const [reply, setReply] = useState('');
  const [closeAfter, setCloseAfter] = useState(false);
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);

  const listRef = useRef<FlatList<SupportMessage>>(null);
  const lastCount = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const request = data?.request ?? null;
  const messages = data?.messages ?? [];
  const isOpen = request ? String(request.status ?? '').toLowerCase() === 'open' : false;
  const userName = request ? supportUserName(data?.profile, request.user_id) : '';
  const apiPath = `/api/admin/support/${encodeURIComponent(ticketId)}`;
  const busy = sending || closing;

  const doSend = async (text: string, close: boolean) => {
    setSending(true);
    try {
      await adminPost(apiPath, { message: text, close });
      notifySuccess();
      if (!mounted.current) return;
      setReply('');
      setCloseAfter(false);
      // Aggiornamento immediato, poi ricarica dal server
      setData((prev) =>
        prev
          ? {
              ...prev,
              request: close ? { ...prev.request, status: 'closed' } : prev.request,
              messages: [
                ...prev.messages,
                {
                  id: `local-${Date.now()}`,
                  message: text,
                  attachment_urls: [],
                  is_from_admin: true,
                  created_at: new Date().toISOString(),
                },
              ],
            }
          : prev
      );
      void reload();
    } catch (err) {
      Alert.alert('Invio non riuscito', errorMessage(err, 'Impossibile inviare la risposta.'));
    } finally {
      if (mounted.current) setSending(false);
    }
  };

  const handleSend = () => {
    const text = reply.trim();
    if (!text || busy) return;
    if (closeAfter) {
      confirmAlert(
        'Inviare e chiudere?',
        'La risposta verrà inviata e la richiesta sarà chiusa.',
        () => {
          void doSend(text, true);
        },
        { confirmLabel: 'Invia e chiudi' }
      );
      return;
    }
    void doSend(text, false);
  };

  const doClose = async () => {
    setClosing(true);
    try {
      await adminPost(apiPath, { message: '', close: true });
      notifySuccess();
      if (!mounted.current) return;
      setData((prev) => (prev ? { ...prev, request: { ...prev.request, status: 'closed' } } : prev));
      Alert.alert('Richiesta chiusa', undefined, [
        {
          text: 'OK',
          onPress: () => {
            if (navigation.canGoBack()) navigation.goBack();
          },
        },
      ]);
    } catch (err) {
      Alert.alert('Errore', errorMessage(err, 'Impossibile chiudere la richiesta.'));
    } finally {
      if (mounted.current) setClosing(false);
    }
  };

  const handleClose = () => {
    if (busy) return;
    confirmAlert(
      'Chiudere senza rispondere?',
      "La richiesta verrà chiusa e l'utente non riceverà una risposta.",
      () => {
        void doClose();
      },
      { confirmLabel: 'Chiudi richiesta', destructive: true }
    );
  };

  const openUser = () => {
    if (request?.user_id) navigation.navigate('AdminUserDetail', { userId: request.user_id });
  };

  // Stato iniziale: caricamento o errore a tutto schermo
  if (!data) {
    return (
      <AdminScreen title="Richiesta di assistenza" onRefresh={refresh} refreshing={refreshing}>
        {loading ? <AdminLoading text="Caricamento conversazione…" /> : null}
        {!loading && error ? <AdminError message={error} onRetry={() => void reload()} /> : null}
      </AdminScreen>
    );
  }

  const subject = (request?.subject || '').trim() || 'Senza oggetto';

  const header = request ? (
    <View>
      {error ? (
        <AdminNotice tone="warning" title="Aggiornamento non riuscito">
          {error}
        </AdminNotice>
      ) : null}
      <View style={[mcStyles.card, { backgroundColor: p.card }]}>
        <View style={mcStyles.cardTopRow}>
          <AdminBadge status={request.status ?? 'open'} />
          <Text style={[mcStyles.hint, { color: p.tertiary }]}>Aperta il {formatAdminDateTime(request.created_at)}</Text>
        </View>
        <Text style={[mcStyles.cardTitle, { color: p.text }]} selectable>
          {subject}
        </Text>
        <PersonChip
          profile={data.profile}
          fallback={userName}
          label="Da"
          detail={data.profile?.username ? `@${data.profile.username}` : null}
          onPress={openUser}
          style={mcStyles.gapTop}
        />
        <View style={mcStyles.gapTopSm}>
          <AdminRow label="Email" value={data.profile?.email ?? ''} copyable icon="mail-outline" />
          <AdminRow label="Ultimo aggiornamento" value={formatAdminDateTime(request.updated_at)} icon="time-outline" />
          <AdminRow label="ID richiesta" value={request.id} mono copyable icon="key-outline" last />
        </View>
        <View style={mcStyles.buttonsRow}>
          <AdminButton label="Scheda utente" icon="person-circle-outline" variant="soft" size="sm" onPress={openUser} />
          {isOpen ? (
            <AdminButton
              label="Chiudi senza rispondere"
              icon="lock-closed-outline"
              tone="error"
              variant="outline"
              size="sm"
              loading={closing}
              disabled={sending}
              onPress={handleClose}
            />
          ) : null}
        </View>
      </View>
      <Text style={[styles.sectionLabel, { color: p.secondary }]}>
        Conversazione ({messages.length} {messages.length === 1 ? 'messaggio' : 'messaggi'})
      </Text>
    </View>
  ) : null;

  const footerNotice = !isOpen ? (
    <AdminNotice tone="neutral" icon="lock-closed-outline" title="Richiesta chiusa" style={mcStyles.gapTop}>
      {'Non è più possibile rispondere a questa richiesta.'}
    </AdminNotice>
  ) : null;

  const canSend = reply.trim().length > 0 && !busy;

  const composer = isOpen ? (
    <View style={[styles.composer, { borderTopColor: p.border, backgroundColor: p.bg }]}>
      <View style={styles.composerOption}>
        <Switch
          value={closeAfter}
          onValueChange={setCloseAfter}
          disabled={busy}
          trackColor={{ true: theme.colors.primary.blue }}
        />
        <Text style={[styles.composerOptionText, { color: p.secondary }]} numberOfLines={1}>
          {"Chiudi la richiesta dopo l'invio"}
        </Text>
      </View>
      <View style={styles.composerRow}>
        <TextInput
          value={reply}
          onChangeText={(v) => setReply(v.slice(0, MAX_REPLY_LENGTH))}
          placeholder="Scrivi la risposta…"
          placeholderTextColor={p.tertiary}
          multiline
          editable={!busy}
          style={[styles.input, { color: p.text, backgroundColor: p.inputBg, borderColor: p.border }]}
        />
        <TouchableOpacity
          onPress={handleSend}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel="Invia risposta"
          style={[styles.sendBtn, { backgroundColor: canSend ? p.accent : p.inputBg }]}
        >
          {sending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name="send" size={18} color={canSend ? '#FFFFFF' : p.tertiary} />
          )}
        </TouchableOpacity>
      </View>
    </View>
  ) : null;

  return (
    <AdminScreen title="Richiesta di assistenza" subtitle={subject} scroll={false} footer={composer}>
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => (
          <ChatBubble
            side={item.is_from_admin ? 'right' : 'left'}
            author={item.is_from_admin ? 'Admin' : userName}
            text={item.message}
            time={item.created_at}
            attachments={supportAttachments(item)}
          />
        )}
        ListHeaderComponent={header ?? undefined}
        ListFooterComponent={footerNotice ?? undefined}
        ListEmptyComponent={<AdminEmpty text="Nessun messaggio" icon="chatbubbles-outline" />}
        contentContainerStyle={mcStyles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={theme.colors.primary.blue} />
        }
        onContentSizeChange={() => {
          // Scorre in fondo all'apertura e quando arriva un nuovo messaggio
          if (messages.length !== lastCount.current) {
            lastCount.current = messages.length;
            listRef.current?.scrollToEnd({ animated: false });
          }
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  sectionLabel: {
    ...theme.typography.caption1,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: theme.spacing.xs,
    marginLeft: theme.spacing.xs,
  },
  composer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.sm,
  },
  composerOption: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginBottom: theme.spacing.sm },
  composerOptionText: { ...theme.typography.footnote, flex: 1 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: theme.spacing.sm },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 130,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: theme.spacing.md,
    paddingTop: 10,
    paddingBottom: 10,
    ...theme.typography.subheadline,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
