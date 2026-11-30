/**
 * Post Detail Screen
 * Immagini (carousel se più di una), video (apertura esterna), testo, mi piace e commenti.
 * Swipe da sinistra a destra (iOS) o indietro: torna alla schermata precedente (gesture stack).
 *
 * Fase 1 (produzione): colonne images / video_url / like_count / comments_count; i post non
 * approvati li vede solo l'autore (come app/posts/[id] del sito); commenti approvati più
 * quelli dell'utente in attesa di approvazione.
 *
 * Moderazione (App Store 1.2): menu ⋯ del post ("Segnala post", "Blocca utente") e dei
 * commenti altrui ("Segnala commento", "Blocca utente"). Contenuti di utenti bloccati
 * nascosti subito (useBlockedUsers). Tocco sull'autore → profilo pubblico.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useRoute, useNavigation } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Dimensions,
  NativeSyntheticEvent,
  NativeScrollEvent,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

import { Avatar, Badge } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useI18n } from '../../contexts/I18nContext';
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
import type { Post, PostComment } from '../../types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const H_PAD = theme.spacing.screenPadding;
const CAROUSEL_WIDTH = SCREEN_WIDTH - H_PAD * 2;

type PostDetailParams = { postId: string };

export default function PostDetailScreen() {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<{ PostDetail: PostDetailParams }, 'PostDetail'>>();
  const { postId } = route.params;
  const { isDark } = useTheme();
  const { user, profile } = useAuth();
  const { t } = useI18n();

  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [liking, setLiking] = useState(false);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const { blockedIds, isBlocked } = useBlockedUsers(user?.id);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const inputBg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.secondaryBackground;

  const loadAll = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([
        PostsService.getPostById(postId),
        PostsService.getPostComments(postId, user?.id ?? null),
      ]);
      if (!p) {
        Alert.alert('Post non trovato', 'Il post che stai cercando non esiste.');
        navigation.goBack();
        return;
      }
      // Come il sito: i post non approvati li vede solo l'autore
      if (p.approval_status !== 'approved' && p.author_id !== user?.id) {
        Alert.alert('Post non disponibile', 'Questo post non è ancora stato approvato.');
        navigation.goBack();
        return;
      }
      setPost(p);
      setComments(c);
      setLikesCount(p.like_count ?? 0);
      if (user?.id) {
        const isLiked = await PostsService.hasUserLikedPost(postId, user.id);
        setLiked(isLiked);
      }
    } catch (e) {
      console.error(e);
      Alert.alert(t('common.error'), 'Impossibile caricare il post.');
      navigation.goBack();
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [postId, user?.id, navigation, t]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const onRefresh = () => {
    setRefreshing(true);
    loadAll();
  };

  const handleLike = async () => {
    if (!user?.id || !post || liking) return;
    const prevLiked = liked;
    const prevCount = likesCount;
    const next = !prevLiked;
    setLiking(true);
    setLiked(next);
    setLikesCount(next ? prevCount + 1 : Math.max(0, prevCount - 1));
    try {
      if (next) await PostsService.likePost(post.id, user.id);
      else await PostsService.unlikePost(post.id, user.id);
    } catch {
      setLiked(prevLiked);
      setLikesCount(prevCount);
    } finally {
      setLiking(false);
    }
  };

  const openVideo = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(t('common.error'), 'Impossibile aprire il video.');
    }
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
      // Mostrato subito all'autore come "in attesa di approvazione" (niente ricarica completa)
      setComments((prev) => [...prev, { ...created, user: commentAuthorFromProfile(profile, user.id) }]);
      Alert.alert(
        t('common.success'),
        'Il tuo commento è in attesa di approvazione da parte dell\'admin.'
      );
    } catch (e) {
      console.error(e);
      setInputText(text);
      Alert.alert(t('common.error'), 'Impossibile inviare il commento.');
    } finally {
      setSending(false);
    }
  };

  const authorDisplayName = (a: Post['author'] | PostComment['user'] | null | undefined) =>
    a?.full_name || a?.username || t('common.user');

  const openPostMenu = () => {
    if (!post || !user?.id || post.author_id === user.id) return;
    const name = authorDisplayName(post.author);
    openActionMenu([
      { label: 'Segnala post', onPress: () => setReportTarget({ type: 'post', id: post.id, name }) },
      {
        label: 'Blocca utente',
        destructive: true,
        onPress: () => toggleBlockUser({ userId: post.author_id, name, block: true }),
      },
    ]);
  };

  const openCommentMenu = (comment: PostComment) => {
    if (!user?.id || comment.user_id === user.id) return;
    const name = authorDisplayName(comment.user);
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

  const onCarouselScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    const idx = Math.max(0, Math.round(x / CAROUSEL_WIDTH));
    setCarouselIndex(idx);
  };

  if (loading || !post) {
    return (
      <View style={[styles.centered, { backgroundColor: bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  const images = post.images;
  const authorBlocked = isBlocked(post.author_id);
  const canModeratePost = !!user?.id && post.author_id !== user.id;
  // Commenti di utenti bloccati nascosti subito (il server li filtrerà una volta attivo)
  const visibleComments = withoutBlocked(comments, blockedIds, (c) => c.user_id);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]} numberOfLines={1}>
          {t('profile.posts')}
        </Text>
        {canModeratePost && !authorBlocked ? (
          <TouchableOpacity
            onPress={openPostMenu}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityLabel="Altre opzioni"
          >
            <Ionicons name="ellipsis-horizontal" size={24} color={textColor} />
          </TouchableOpacity>
        ) : (
          <View style={styles.headerRight} />
        )}
      </View>

      {authorBlocked ? (
        <View style={styles.blockedWrap}>
          <Ionicons name="eye-off-outline" size={40} color={secondary} />
          <Text style={[styles.blockedTitle, { color: textColor }]}>Contenuto nascosto</Text>
          <Text style={[styles.blockedText, { color: secondary }]}>
            Hai bloccato l'autore di questo post.
          </Text>
          <TouchableOpacity
            style={[styles.blockedBtn, { borderColor: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)' }]}
            onPress={() =>
              toggleBlockUser({ userId: post.author_id, name: authorDisplayName(post.author), block: false })
            }
          >
            <Text style={[styles.blockedBtnText, { color: textColor }]}>Sblocca utente</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
        >
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />
            }
          >
            {/* Autore (tocco → profilo pubblico) */}
            <TouchableOpacity
              style={styles.authorRow}
              onPress={() => post.author_id && openUserProfile(navigation, post.author_id)}
              activeOpacity={0.7}
              disabled={!post.author_id}
            >
              <Avatar uri={post.author?.avatar_url} size={44} />
              <View style={styles.authorMeta}>
                <View style={styles.authorNameRow}>
                  <Text style={[styles.authorName, { color: textColor }]}>
                    {post.author?.full_name || post.author?.username || t('common.user')}
                  </Text>
                  {post.author?.role && (
                    <Badge variant="outline" style={styles.roleBadge}>
                      {post.author.role}
                    </Badge>
                  )}
                </View>
                <Text style={[styles.timestamp, { color: secondary }]}>
                  {formatRelativeTime(post.created_at)}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Carousel immagini */}
            {images.length > 0 ? (
              <View style={styles.carouselWrap}>
                <ScrollView
                  horizontal
                  pagingEnabled
                  showsHorizontalScrollIndicator={false}
                  decelerationRate="fast"
                  onMomentumScrollEnd={onCarouselScroll}
                  nestedScrollEnabled
                  style={{ width: CAROUSEL_WIDTH }}
                >
                  {images.map((uri, idx) => (
                    <View key={`${uri}-${idx}`} style={{ width: CAROUSEL_WIDTH }}>
                      <Image
                        source={{ uri }}
                        style={styles.carouselImage}
                        contentFit="contain"
                        transition={200}
                      />
                    </View>
                  ))}
                </ScrollView>
                {images.length > 1 && (
                  <View style={styles.dots}>
                    {images.map((_, i) => (
                      <View
                        key={i}
                        style={[
                          styles.dot,
                          { backgroundColor: i === carouselIndex ? theme.colors.primary.blue : secondary, opacity: i === carouselIndex ? 1 : 0.35 },
                        ]}
                      />
                    ))}
                  </View>
                )}
              </View>
            ) : null}

            {post.video_url ? (
              <TouchableOpacity
                style={[styles.videoButton, { backgroundColor: inputBg }]}
                onPress={() => openVideo(post.video_url as string)}
                activeOpacity={0.8}
              >
                <Ionicons name="play-circle" size={28} color={theme.colors.primary.blue} />
                <Text style={[styles.videoButtonText, { color: textColor }]}>Guarda il video</Text>
              </TouchableOpacity>
            ) : null}

            {post.approval_status !== 'approved' ? (
              <View style={styles.pendingBanner}>
                <Ionicons name="time-outline" size={16} color="#F5A623" />
                <Text style={styles.pendingBannerText}>
                  {post.approval_status === 'rejected'
                    ? 'Post non approvato: è visibile solo a te.'
                    : 'In attesa di approvazione: sarà visibile nel feed dopo la revisione dell\'admin.'}
                </Text>
              </View>
            ) : null}

            {post.content ? (
              <Text style={[styles.content, { color: textColor }]}>{post.content}</Text>
            ) : null}

            {/* Azioni */}
            <View style={styles.actions}>
              <TouchableOpacity style={styles.actionBtn} onPress={handleLike} disabled={!user || liking}>
                <Ionicons
                  name={liked ? 'heart' : 'heart-outline'}
                  size={26}
                  color={liked ? theme.colors.error : secondary}
                />
                <Text style={[styles.actionText, { color: secondary }]}>{likesCount}</Text>
              </TouchableOpacity>
              <View style={styles.actionBtn}>
                <Ionicons name="chatbubble-outline" size={24} color={secondary} />
                <Text style={[styles.actionText, { color: secondary }]}>{post.comments_count}</Text>
              </View>
            </View>

            <Text style={[styles.sectionLabel, { color: textColor }]}>{t('posts.comments')}</Text>

            {visibleComments.length === 0 ? (
              <Text style={[styles.emptyComments, { color: secondary }]}>
                {t('posts.noComments')}
              </Text>
            ) : (
              visibleComments.map((item) => {
                const canModerateComment = !!user?.id && item.user_id !== user.id;
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.commentRow}
                    activeOpacity={1}
                    onLongPress={canModerateComment ? () => openCommentMenu(item) : undefined}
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
                        {!item.approved && (
                          <Text style={styles.commentPending}>In attesa di approvazione</Text>
                        )}
                      </View>
                      <Text style={[styles.commentContent, { color: textColor }]}>{item.content}</Text>
                    </View>
                    {canModerateComment ? (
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
              })
            )}
          </ScrollView>

          {user ? (
            <View style={[styles.inputRow, { backgroundColor: bg, borderTopColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }]}>
              <Avatar uri={profile?.avatar_url} size={36} />
              <TextInput
                style={[styles.input, { backgroundColor: inputBg, color: textColor }]}
                placeholder={t('posts.writeComment')}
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
                style={[styles.sendBtn, (!inputText.trim() || sending) && styles.sendBtnDisabled]}
              >
                {sending ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="send" size={22} color="#fff" />
                )}
              </TouchableOpacity>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      )}

      <ReportSheet visible={!!reportTarget} target={reportTarget} onClose={() => setReportTarget(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: H_PAD,
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700', flex: 1, textAlign: 'center' },
  headerRight: { width: 24 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: H_PAD, paddingBottom: 24 },
  authorRow: { flexDirection: 'row', alignItems: 'center', marginBottom: theme.spacing.md },
  authorMeta: { flex: 1, marginLeft: theme.spacing.md },
  authorNameRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, flexWrap: 'wrap' },
  authorName: { ...theme.typography.headline, fontWeight: '600' },
  roleBadge: { paddingHorizontal: 6, paddingVertical: 2 },
  timestamp: { ...theme.typography.caption1, marginTop: 2 },
  carouselWrap: { marginBottom: theme.spacing.md },
  carouselImage: {
    width: CAROUSEL_WIDTH,
    height: CAROUSEL_WIDTH * 0.85,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: 'rgba(128,128,128,0.15)',
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginTop: theme.spacing.sm,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  content: { ...theme.typography.body, marginBottom: theme.spacing.md },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xl,
    marginBottom: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.2)',
  },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionText: { ...theme.typography.subheadline, fontWeight: '600' },
  sectionLabel: { ...theme.typography.headline, fontWeight: '700', marginBottom: theme.spacing.md },
  emptyComments: { ...theme.typography.body, marginBottom: theme.spacing.md },
  commentRow: { flexDirection: 'row', marginBottom: theme.spacing.md },
  commentBody: { flex: 1, marginLeft: theme.spacing.sm },
  commentHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 2 },
  commentAuthor: { ...theme.typography.subheadline, fontWeight: '600' },
  commentTime: { ...theme.typography.caption1 },
  commentPending: { ...theme.typography.caption1, color: '#F5A623', fontWeight: '600' },
  commentContent: { ...theme.typography.body },
  commentMenuBtn: { paddingLeft: theme.spacing.sm, paddingTop: 2 },
  blockedWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing['2xl'],
    gap: theme.spacing.sm,
  },
  blockedTitle: { ...theme.typography.headline, fontWeight: '700' },
  blockedText: { ...theme.typography.subheadline, textAlign: 'center' },
  blockedBtn: {
    marginTop: theme.spacing.sm,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: 10,
    paddingHorizontal: theme.spacing.xl,
    minHeight: 44,
    justifyContent: 'center',
  },
  blockedBtnText: { ...theme.typography.subheadline, fontWeight: '600' },
  videoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.md,
  },
  videoButtonText: { ...theme.typography.headline, fontWeight: '600' },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: theme.spacing.sm,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: 'rgba(255,165,0,0.4)',
    backgroundColor: 'rgba(255,165,0,0.12)',
    marginBottom: theme.spacing.md,
  },
  pendingBannerText: { ...theme.typography.caption1, color: '#F5A623', flex: 1, lineHeight: 16 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: H_PAD,
    paddingBottom: Platform.OS === 'ios' ? theme.spacing.lg : H_PAD,
    gap: theme.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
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
