/**
 * Comments Screen
 * Lista commenti approvati (più quelli dell'utente in attesa) + input per inviare un nuovo
 * commento (approved=false: visibile a tutti dopo l'approvazione admin, come sul sito).
 *
 * Moderazione (App Store 1.2): menu ⋯ / pressione prolungata sui commenti altrui con
 * "Segnala commento" e "Blocca utente"; i commenti di utenti bloccati sono nascosti subito.
 */

import React, { useState, useEffect } from 'react';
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
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Avatar } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { PostsService, commentAuthorFromProfile } from '../../services/posts.service';
import { useBlockedUsers, withoutBlocked } from '../../services/moderation.service';
import {
  ReportSheet,
  openActionMenu,
  toggleBlockUser,
  type ReportTarget,
} from '../../components/custom/ReportSheet';
import { openUserProfile } from '../profile/ViewUserProfileScreen';
import { formatRelativeTime } from '../../utils/formatters';
import type { HomeScreenProps } from '../../types/navigation';
import type { PostComment } from '../../types';

export default function CommentsScreen({
  navigation,
  route,
}: HomeScreenProps<'Comments'>) {
  const { postId } = route.params;
  const { isDark } = useTheme();
  const { user, profile } = useAuth();
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const { blockedIds } = useBlockedUsers(user?.id);
  // Commenti di utenti bloccati nascosti subito (il server li filtrerà una volta attivo)
  const visibleComments = withoutBlocked(comments, blockedIds, (c) => c.user_id);

  const openCommentMenu = (comment: PostComment) => {
    if (!user?.id || comment.user_id === user.id) return;
    const name = comment.user?.full_name || comment.user?.username || 'Utente';
    openActionMenu(
      [
        {
          label: 'Segnala commento',
          onPress: () => setReportTarget({ type: 'comment', id: comment.id, name }),
        },
        {
          label: 'Blocca utente',
          destructive: true,
          onPress: () => toggleBlockUser({ userId: comment.user_id, name, block: true }),
        },
      ],
      name
    );
  };

  const loadComments = async () => {
    try {
      const data = await PostsService.getPostComments(postId, user?.id ?? null);
      setComments(data);
    } catch (e) {
      console.error(e);
      Alert.alert('Errore', 'Impossibile caricare i commenti.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadComments();
  }, [postId, user?.id]);

  const onRefresh = () => {
    setRefreshing(true);
    loadComments();
  };

  const handleSend = async () => {
    const text = inputText.trim();
    if (!text || !user?.id) return;
    setSending(true);
    setInputText('');
    try {
      const created = await PostsService.createComment({
        post_id: postId,
        user_id: user.id,
        content: text,
      });
      // Mostrato subito all'autore come "in attesa di approvazione"
      setComments((prev) => [...prev, { ...created, user: commentAuthorFromProfile(profile, user.id) }]);
      Alert.alert(
        'Commento inviato',
        'Il tuo commento è in attesa di approvazione da parte dell\'admin. Sarà visibile dopo la moderazione.'
      );
    } catch (e) {
      console.error(e);
      setInputText(text);
      Alert.alert('Errore', 'Impossibile inviare il commento. Riprova.');
    } finally {
      setSending(false);
    }
  };

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const inputBg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.secondaryBackground;

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]}>Commenti</Text>
        <View style={styles.headerRight} />
      </View>

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      >
        <FlatList
          data={visibleComments}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={theme.colors.primary.blue}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: secondary }]}>
                Nessun commento ancora. Scrivi il primo!
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const canModerate = !!user?.id && item.user_id !== user.id;
            return (
              <TouchableOpacity
                style={styles.commentRow}
                activeOpacity={1}
                onLongPress={canModerate ? () => openCommentMenu(item) : undefined}
                delayLongPress={350}
              >
                <TouchableOpacity
                  onPress={() => item.user_id && openUserProfile(navigation, item.user_id)}
                  disabled={!item.user_id}
                >
                  <Avatar uri={item.user?.avatar_url} size={36} />
                </TouchableOpacity>
                <View style={styles.commentBody}>
                  <View style={styles.commentHeader}>
                    <Text style={[styles.commentAuthor, { color: textColor }]}>
                      {item.user?.full_name || item.user?.username || 'Utente'}
                    </Text>
                    <Text style={[styles.commentTime, { color: secondary }]}>
                      {formatRelativeTime(item.created_at)}
                    </Text>
                  </View>
                  {!item.approved && (
                    <Text style={styles.commentPending}>In attesa di approvazione</Text>
                  )}
                  <Text style={[styles.commentContent, { color: textColor }]}>
                    {item.content}
                  </Text>
                </View>
                {canModerate ? (
                  <TouchableOpacity
                    onPress={() => openCommentMenu(item)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    style={styles.commentMenuBtn}
                    accessibilityLabel="Opzioni commento"
                  >
                    <Ionicons name="ellipsis-horizontal" size={18} color={secondary} />
                  </TouchableOpacity>
                ) : null}
              </TouchableOpacity>
            );
          }}
        />

        {user ? (
          <View style={[styles.inputRow, { backgroundColor: bg }]}>
            <Avatar
              uri={profile?.avatar_url}
              size={36}
            />
            <TextInput
              style={[styles.input, { backgroundColor: inputBg, color: textColor }]}
              placeholder="Scrivi un commento..."
              placeholderTextColor={secondary}
              value={inputText}
              onChangeText={setInputText}
              multiline
              maxLength={500}
              editable={!sending}
            />
            <TouchableOpacity
              onPress={handleSend}
              disabled={!inputText.trim() || sending}
              style={[
                styles.sendBtn,
                (!inputText.trim() || sending) && styles.sendBtnDisabled,
              ]}
            >
              {sending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="send" size={22} color="#fff" />
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.inputRow}>
            <Text style={[styles.loginHint, { color: secondary }]}>
              Accedi per commentare
            </Text>
          </View>
        )}
      </KeyboardAvoidingView>

      <ReportSheet visible={!!reportTarget} target={reportTarget} onClose={() => setReportTarget(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(0,0,0,0.1)',
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700' },
  headerRight: { width: 24 },
  keyboardView: { flex: 1 },
  list: { padding: theme.spacing.screenPadding, paddingBottom: 16 },
  empty: { paddingVertical: theme.spacing['2xl'], alignItems: 'center' },
  emptyText: { ...theme.typography.body },
  commentRow: {
    flexDirection: 'row',
    marginBottom: theme.spacing.md,
  },
  commentBody: { flex: 1, marginLeft: theme.spacing.sm },
  commentHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  commentAuthor: { ...theme.typography.headline, fontWeight: '600', marginRight: 8 },
  commentTime: { ...theme.typography.caption1 },
  commentPending: { ...theme.typography.caption1, color: '#F5A623', fontWeight: '600', marginBottom: 2 },
  commentContent: { ...theme.typography.body },
  commentMenuBtn: { paddingLeft: theme.spacing.sm, paddingTop: 2 },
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
  loginHint: { ...theme.typography.body, paddingVertical: 8 },
});
