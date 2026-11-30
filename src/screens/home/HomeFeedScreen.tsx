/**
 * Home Feed Screen
 * Feed principale con post, like, commenti.
 *
 * Fase 1: i post arrivano da GET /api/feed/posts del sito (stesso feed della Home web:
 * post approvati di Jolly/Creator e offerte host, filtrati per target_audience in base al
 * ruolo dell'utente). Lo stato "mi piace" arriva già dall'API (niente query per post).
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

import { Card, Avatar, Badge } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { PostsService } from '../../services/posts.service';
import { formatRelativeTime } from '../../utils/formatters';
import type { HomeScreenProps } from '../../types/navigation';
import type { Post } from '../../types';

export default function HomeFeedScreen({ navigation }: HomeScreenProps<'HomeFeed'>) {
  const { isDark, setTheme } = useTheme();
  const { user, profile } = useAuth();
  const viewerRole = profile?.role ?? null;
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadPosts = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const { posts: newPosts } = await PostsService.getFeedPosts(viewerRole, controller.signal);
      if (controller.signal.aborted) return;
      setPosts(newPosts);
      setLoadError(null);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error('Error loading posts:', error);
      setLoadError('Impossibile caricare il feed. Trascina verso il basso per riprovare.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [viewerRole]);

  useEffect(() => {
    loadPosts();
    return () => abortRef.current?.abort();
  }, [loadPosts]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadPosts();
    setRefreshing(false);
  };

  const toggleTheme = () => {
    setTheme(isDark ? 'light' : 'dark');
  };

  const backgroundColor = isDark
    ? theme.colors.dark.background
    : theme.colors.light.background;

  const textColor = isDark
    ? theme.colors.dark.label
    : theme.colors.light.label;

  const secondaryColor = isDark
    ? theme.colors.dark.secondaryLabel
    : theme.colors.light.secondaryLabel;

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor }, styles.centered]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor }]} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: textColor }]}>Home</Text>
        <TouchableOpacity onPress={toggleTheme} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Ionicons
            name={isDark ? 'sunny' : 'moon'}
            size={24}
            color={textColor}
          />
        </TouchableOpacity>
      </View>

      {/* Feed */}
      <FlatList
        data={posts}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <PostItem
            post={item}
            userId={user?.id ?? null}
            isOwnPost={user?.id === item.author_id}
            onDeleted={() => setPosts((prev) => prev.filter((p) => p.id !== item.id))}
            onPressPost={() => navigation.navigate('PostDetail', { postId: item.id })}
            onPressComments={() => navigation.navigate('PostDetail', { postId: item.id })}
          />
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons
              name={loadError ? 'cloud-offline-outline' : 'newspaper-outline'}
              size={40}
              color={secondaryColor}
            />
            <Text style={[styles.emptyText, { color: secondaryColor }]}>
              {loadError ?? 'Nessun post nel feed per ora.'}
            </Text>
          </View>
        }
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor={theme.colors.primary.blue}
          />
        }
        showsVerticalScrollIndicator={false}
      />
    </SafeAreaView>
  );
}

function PostItem({
  post,
  userId,
  isOwnPost,
  onDeleted,
  onPressPost,
  onPressComments,
}: {
  post: Post;
  userId: string | null;
  isOwnPost: boolean;
  onDeleted: () => void;
  onPressPost: () => void;
  onPressComments: () => void;
}) {
  const { isDark } = useTheme();
  // Stato "mi piace" iniziale già fornito da /api/feed/posts
  const [liked, setLiked] = useState(Boolean(post.is_liked));
  const [likesCount, setLikesCount] = useState(post.like_count);
  const [liking, setLiking] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setLiked(Boolean(post.is_liked));
    setLikesCount(post.like_count);
  }, [post.is_liked, post.like_count]);

  const handleDelete = () => {
    if (!userId) return;
    Alert.alert(
      'Elimina post',
      'Vuoi eliminare questo post? L\'azione non si può annullare.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await PostsService.deletePost(post.id, userId);
              onDeleted();
            } catch (e) {
              Alert.alert('Errore', 'Impossibile eliminare il post.');
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
  };

  const textColor = isDark
    ? theme.colors.dark.label
    : theme.colors.light.label;

  const secondaryColor = isDark
    ? theme.colors.dark.secondaryLabel
    : theme.colors.light.secondaryLabel;

  const handleLike = async () => {
    if (!userId || liking) return;
    const prevLiked = liked;
    const prevCount = likesCount;
    const nextLiked = !prevLiked;
    setLiking(true);
    setLiked(nextLiked);
    setLikesCount(nextLiked ? prevCount + 1 : Math.max(0, prevCount - 1));
    try {
      if (nextLiked) {
        await PostsService.likePost(post.id, userId);
      } else {
        await PostsService.unlikePost(post.id, userId);
      }
    } catch {
      setLiked(prevLiked);
      setLikesCount(prevCount);
    } finally {
      setLiking(false);
    }
  };

  const imageUrl = post.images[0] ?? null;

  return (
    <TouchableOpacity activeOpacity={0.92} onPress={onPressPost} style={styles.postCardWrap}>
    <Card style={styles.postCard}>
      {/* Author Header */}
      <View style={styles.postHeader}>
        <Avatar uri={post.author?.avatar_url} size={40} />
        <View style={styles.authorInfo}>
          <View style={styles.authorNameRow}>
            <Text style={[styles.authorName, { color: textColor }]}>
              {post.author?.full_name || post.author?.username || 'Utente'}
            </Text>
            {post.author?.role && (
              <Badge variant="outline" style={styles.roleBadge}>
                {post.author.role}
              </Badge>
            )}
          </View>
          <Text style={[styles.timestamp, { color: secondaryColor }]}>
            {formatRelativeTime(post.created_at)}
          </Text>
        </View>
        {isOwnPost && (
          <TouchableOpacity
            onPress={handleDelete}
            disabled={deleting}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={styles.deleteButton}
          >
            {deleting ? (
              <ActivityIndicator size="small" color={secondaryColor} />
            ) : (
              <Ionicons
                name="trash-outline"
                size={22}
                color={secondaryColor}
              />
            )}
          </TouchableOpacity>
        )}
      </View>

      {/* Content */}
      {post.content ? (
        <Text style={[styles.content, { color: textColor }]}>{post.content}</Text>
      ) : null}

      {/* Media: prima immagine (le altre e il video nel dettaglio) */}
      {imageUrl ? (
        <View>
          <Image
            source={{ uri: imageUrl }}
            style={styles.mediaImage}
            contentFit="cover"
            placeholder={{ blurhash: 'L6PZfSi_.AyE_3t7t7R**0o#DgR4' }}
          />
          {post.images.length > 1 && (
            <View style={styles.mediaCountBadge}>
              <Ionicons name="images-outline" size={14} color="#fff" />
              <Text style={styles.mediaCountText}>{post.images.length}</Text>
            </View>
          )}
        </View>
      ) : post.video_url ? (
        <View style={[styles.mediaImage, styles.videoPlaceholder]}>
          <Ionicons name="play-circle-outline" size={48} color={secondaryColor} />
          <Text style={[styles.videoPlaceholderText, { color: secondaryColor }]}>Video</Text>
        </View>
      ) : null}

      {/* Actions */}
      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.actionButton}
          onPress={handleLike}
          disabled={!userId || liking}
        >
          <Ionicons
            name={liked ? 'heart' : 'heart-outline'}
            size={24}
            color={liked ? theme.colors.error : secondaryColor}
          />
          <Text style={[styles.actionText, { color: secondaryColor }]}>
            {likesCount}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionButton} onPress={onPressComments}>
          <Ionicons
            name="chatbubble-outline"
            size={22}
            color={secondaryColor}
          />
          <Text style={[styles.actionText, { color: secondaryColor }]}>
            {post.comments_count}
          </Text>
        </TouchableOpacity>
      </View>
    </Card>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: theme.spacing.screenPadding,
    paddingBottom: theme.spacing.md,
  },
  headerTitle: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
  },
  listContent: {
    padding: theme.spacing.screenPadding,
    gap: theme.spacing.md,
    flexGrow: 1,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing['2xl'],
    gap: theme.spacing.sm,
  },
  emptyText: {
    ...theme.typography.body,
    textAlign: 'center',
  },
  postCardWrap: {
    borderRadius: theme.borderRadius.lg,
  },
  postCard: {
    padding: theme.spacing.cardPadding,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  authorInfo: {
    flex: 1,
    marginLeft: theme.spacing.md,
  },
  deleteButton: {
    padding: theme.spacing.xs,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  authorName: {
    ...theme.typography.headline,
    fontWeight: '600',
  },
  roleBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  timestamp: {
    ...theme.typography.caption1,
    marginTop: 2,
  },
  content: {
    ...theme.typography.body,
    marginBottom: theme.spacing.md,
  },
  mediaImage: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: theme.borderRadius.md,
    marginBottom: theme.spacing.md,
  },
  mediaCountBadge: {
    position: 'absolute',
    top: theme.spacing.sm,
    right: theme.spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  mediaCountText: {
    ...theme.typography.caption1,
    color: '#fff',
    fontWeight: '600',
  },
  videoPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(128,128,128,0.15)',
  },
  videoPlaceholderText: {
    ...theme.typography.subheadline,
    marginTop: 4,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.lg,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  actionText: {
    ...theme.typography.subheadline,
    fontWeight: '600',
  },
});
