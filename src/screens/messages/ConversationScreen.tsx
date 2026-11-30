/**
 * Conversation Screen
 * Thread messaggi con un utente: lista, input, invio, segna come letto
 *
 * Fase 1 (backend di produzione): tutto passa da /api/messages del sito (MessagesService).
 * Niente realtime: il thread si aggiorna ogni POLL_INTERVAL_MS mentre la schermata è aperta.
 * Il server blocca numeri, link e domini nei messaggi: l'errore viene mostrato all'utente.
 *
 * Moderazione (App Store 1.2): menu ⋯ nell'intestazione ("Segnala utente", "Blocca/Sblocca
 * utente"), pressione prolungata su un messaggio ricevuto → "Segnala messaggio". Se l'utente
 * è bloccato i suoi messaggi sono nascosti subito e l'invio è disattivato.
 * Registrata in ProfileStack e HomeStack (stessi parametri recipientId / recipientName).
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { MessagesService, isBlockedMessageError, type Message } from '../../services/messages.service';
import { useBlockedUsers } from '../../services/moderation.service';
import {
  ReportSheet,
  openActionMenu,
  toggleBlockUser,
  type ReportTarget,
} from '../../components/custom/ReportSheet';
import { openUserProfile } from '../profile/ViewUserProfileScreen';
import { formatRelativeTime } from '../../utils/formatters';
import type { ProfileScreenProps } from '../../types/navigation';

/** Aggiornamento periodico del thread (al posto del realtime) */
const POLL_INTERVAL_MS = 15000;

export default function ConversationScreen({
  navigation,
  route,
}: ProfileScreenProps<'Conversation'>) {
  const { recipientId, recipientName } = route.params;
  const { user } = useAuth();
  const { isDark } = useTheme();
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const { isBlocked } = useBlockedUsers(user?.id);
  const blocked = isBlocked(recipientId);
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  // Utente bloccato: i suoi messaggi spariscono subito (il server li filtrerà una volta attivo)
  const visibleMessages = blocked ? messages.filter((m) => m.sender_id !== recipientId) : messages;

  const openHeaderMenu = () => {
    if (!user?.id) return;
    openActionMenu(
      [
        {
          label: 'Segnala utente',
          onPress: () => setReportTarget({ type: 'user', id: recipientId, name: recipientName }),
        },
        {
          label: blocked ? 'Sblocca utente' : 'Blocca utente',
          destructive: !blocked,
          onPress: () => toggleBlockUser({ userId: recipientId, name: recipientName, block: !blocked }),
        },
      ],
      recipientName
    );
  };

  const openMessageMenu = (message: Message) => {
    if (!user?.id || message.sender_id !== recipientId) return;
    openActionMenu([
      {
        label: 'Segnala messaggio',
        onPress: () => setReportTarget({ type: 'message', id: message.id, name: recipientName }),
      },
      {
        label: 'Blocca utente',
        destructive: true,
        onPress: () => toggleBlockUser({ userId: recipientId, name: recipientName, block: true }),
      },
    ]);
  };

  const load = async () => {
    if (!user?.id) return;
    try {
      const data = await MessagesService.getMessages(user.id, recipientId);
      setMessages(data);
      // Segna come letti solo se ci sono messaggi ricevuti non letti (non per utenti bloccati)
      if (!blockedRef.current && data.some((m) => m.sender_id === recipientId && !m.is_read)) {
        MessagesService.markAsRead(user.id, recipientId).catch((err) =>
          console.warn('[messages] lettura non segnata:', (err as Error)?.message)
        );
      }
    } catch (e) {
      console.warn('[messages] thread non caricato:', (e as Error)?.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [user?.id, recipientId]);

  const send = async () => {
    const text = inputText.trim();
    if (!text || !user?.id || sending || blocked) return;
    setSending(true);
    setInputText('');
    try {
      const newMsg = await MessagesService.sendMessage(user.id, recipientId, text);
      setMessages((prev) => [...prev, newMsg]);
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (e) {
      setInputText(text);
      if (isBlockedMessageError(e)) {
        Alert.alert('Messaggio non inviato', 'Per sicurezza non è possibile inviare numeri di telefono, link o indirizzi di siti nei messaggi.');
      } else {
        Alert.alert('Errore', (e as Error)?.message || 'Impossibile inviare il messaggio. Riprova.');
      }
    } finally {
      setSending(false);
    }
  };

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const bubbleOut = isDark ? '#2c2c2e' : theme.colors.primary.blue;
  const bubbleIn = isDark ? '#3a3a3c' : '#e5e5ea';

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }]}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerTitleWrap}
          onPress={() => openUserProfile(navigation, recipientId)}
          activeOpacity={0.7}
          accessibilityLabel={`Profilo di ${recipientName}`}
        >
          <Text style={[styles.headerTitle, { color: textColor }]} numberOfLines={1}>
            {recipientName}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={openHeaderMenu}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityLabel="Altre opzioni"
        >
          <Ionicons name="ellipsis-horizontal" size={24} color={textColor} />
        </TouchableOpacity>
      </View>
      {blocked ? (
        <View style={styles.blockedBanner}>
          <Ionicons name="ban-outline" size={16} color={secondary} />
          <Text style={[styles.blockedBannerText, { color: secondary }]}>
            Hai bloccato questo utente: non vedi i suoi messaggi e non puoi scrivergli.
          </Text>
          <TouchableOpacity
            onPress={() => toggleBlockUser({ userId: recipientId, name: recipientName, block: false })}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.blockedBannerAction}>Sblocca</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      >
        <FlatList
          ref={flatListRef}
          data={visibleMessages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: secondary }]}>
                {blocked ? 'Nessun messaggio da mostrare.' : 'Nessun messaggio. Invia un messaggio per iniziare.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isMe = item.sender_id === user?.id;
            const canReport = !isMe && item.sender_id === recipientId;
            return (
              <View style={[styles.bubbleWrap, isMe ? styles.bubbleWrapRight : styles.bubbleWrapLeft]}>
                <TouchableOpacity
                  style={[styles.bubble, { backgroundColor: isMe ? bubbleOut : bubbleIn }]}
                  activeOpacity={canReport ? 0.8 : 1}
                  onLongPress={canReport ? () => openMessageMenu(item) : undefined}
                  delayLongPress={350}
                  disabled={!canReport}
                >
                  <Text style={[styles.bubbleText, { color: isMe ? '#fff' : textColor }]}>{item.content}</Text>
                  <Text style={[styles.bubbleTime, { color: isMe ? 'rgba(255,255,255,0.7)' : secondary }]}>
                    {formatRelativeTime(item.created_at)}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          }}
        />
        <View style={[styles.inputRow, { backgroundColor: bg }]}>
          <TextInput
            style={[styles.input, { backgroundColor: isDark ? '#2c2c2e' : '#e5e5ea', color: textColor }]}
            placeholder={blocked ? 'Utente bloccato' : 'Messaggio...'}
            placeholderTextColor={secondary}
            value={inputText}
            onChangeText={setInputText}
            multiline
            maxLength={1000}
            editable={!sending && !blocked}
          />
          <TouchableOpacity
            onPress={send}
            disabled={!inputText.trim() || sending || blocked}
            style={[styles.sendBtn, (!inputText.trim() || sending || blocked) && styles.sendBtnDisabled]}
          >
            {sending ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="send" size={22} color="#fff" />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      <ReportSheet visible={!!reportTarget} target={reportTarget} onClose={() => setReportTarget(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  keyboard: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitleWrap: { flex: 1, marginHorizontal: theme.spacing.sm },
  headerTitle: { ...theme.typography.headline, fontWeight: '600', textAlign: 'center' },
  blockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.sm,
    backgroundColor: 'rgba(120,120,128,0.12)',
  },
  blockedBannerText: { ...theme.typography.caption1, flex: 1 },
  blockedBannerAction: { ...theme.typography.subheadline, fontWeight: '600', color: theme.colors.primary.blue },
  list: { padding: theme.spacing.screenPadding, paddingBottom: 16, flexGrow: 1 },
  empty: { paddingVertical: theme.spacing['2xl'], alignItems: 'center' },
  emptyText: { ...theme.typography.body },
  bubbleWrap: { marginBottom: theme.spacing.sm },
  bubbleWrapLeft: { alignItems: 'flex-start' },
  bubbleWrapRight: { alignItems: 'flex-end' },
  bubble: {
    maxWidth: '80%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
  },
  bubbleText: { ...theme.typography.body },
  bubbleTime: { ...theme.typography.caption2, marginTop: 4 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: theme.spacing.screenPadding,
    paddingBottom: theme.spacing.screenPadding + 8,
    gap: theme.spacing.sm,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 100,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    ...theme.typography.body,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.primary.blue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendBtnDisabled: { opacity: 0.5 },
});
