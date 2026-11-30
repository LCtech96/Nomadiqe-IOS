/**
 * Post Card Component
 * Card di un post nel feed Home (colonne di produzione: images, video_url, like_count,
 * comments_count; "mi piace" iniziale da post.is_liked fornito da /api/feed/posts).
 * Mostra la prima immagine (con il numero di immagini) o un segnaposto video: le altre
 * immagini e il video si aprono dal dettaglio del post.
 *
 * - Post propri: cestino → eliminazione con conferma.
 * - Post altrui (App Store 1.2): menu ⋯ come in PostDetail, "Segnala post" (ReportSheet)
 *   e "Blocca utente". I post di utenti bloccati li toglie dalla lista chi usa la card
 *   (withoutBlocked + useBlockedUsers, effetto immediato).
 */

import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { Card, Avatar, Badge } from '../ui';
import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { formatRelativeTime } from '../../utils/formatters';
import { PostsService } from '../../services/posts.service';
import { ReportSheet, openActionMenu, toggleBlockUser } from './ReportSheet';
import type { Post } from '../../types';

const HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

interface PostCardProps {
  post: Post;
  /** Utente loggato (null = ospite: niente mi piace né menu) */
  userId: string | null;
  /** Tocco sulla card (apre il dettaglio) */
  onPress: () => void;
  /** Tocco sull'icona dei commenti */
  onPressComments: () => void;
  /** Tocco su avatar/nome dell'autore (es. apre il profilo pubblico) */
  onPressAuthor?: (authorId: string) => void;
  /** Chiamata dopo l'eliminazione di un proprio post */
  onDeleted?: (postId: string) => void;
}

export function PostCard({ post, userId, onPress, onPressComments, onPressAuthor, onDeleted }: PostCardProps) {
  const { isDark } = useTheme();
  const [liked, setLiked] = useState(Boolean(post.is_liked));
  const [likesCount, setLikesCount] = useState(post.like_count);
  const [liking, setLiking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reportVisible, setReportVisible] = useState(false);

  // Il feed ricaricato può portare uno stato "mi piace" aggiornato
  useEffect(() => {
    setLiked(Boolean(post.is_liked));
    setLikesCount(post.like_count);
  }, [post.is_liked, post.like_count]);

  const authorName = post.author?.full_name || post.author?.username || 'Utente';
  const isOwnPost = !!userId && post.author_id === userId;
  const canModerate = !!userId && !!post.author_id && !isOwnPost;

  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondaryColor = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;

  const handleLike = async () => {
    if (!userId || liking) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    // Aggiornamento ottimistico, ripristinato in caso di errore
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

  const handleDelete = () => {
    if (!userId || !isOwnPost) return;
    Alert.alert('Elimina post', "Vuoi eliminare questo post? L'azione non si può annullare.", [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Elimina',
        style: 'destructive',
        onPress: async () => {
          setDeleting(true);
          try {
            await PostsService.deletePost(post.id, userId);
            onDeleted?.(post.id);
          } catch {
            Alert.alert('Errore', 'Impossibile eliminare il post.');
          } finally {
            setDeleting(false);
          }
        },
      },
    ]);
  };

  const openMenu = () => {
    if (!canModerate) return;
    openActionMenu([
      { label: 'Segnala post', onPress: () => setReportVisible(true) },
      {
        label: 'Blocca utente',
        destructive: true,
        onPress: () => toggleBlockUser({ userId: post.author_id, name: authorName, block: true }),
      },
    ]);
  };

  const imageUrl = post.images[0] ?? null;

  return (
    <>
      <TouchableOpacity activeOpacity={0.92} onPress={onPress} style={styles.cardWrap}>
        <Card style={styles.card}>
          {/* Autore */}
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.authorTouch}
              onPress={onPressAuthor && post.author_id ? () => onPressAuthor(post.author_id) : onPress}
              activeOpacity={0.7}
            >
              <Avatar uri={post.author?.avatar_url} size={40} />
              <View style={styles.authorInfo}>
                <View style={styles.authorNameRow}>
                  <Text style={[styles.authorName, { color: textColor }]} numberOfLines={1}>
                    {authorName}
                  </Text>
                  {post.author?.role ? (
                    <Badge variant="outline" style={styles.roleBadge}>
                      {post.author.role}
                    </Badge>
                  ) : null}
                </View>
                <Text style={[styles.timestamp, { color: secondaryColor }]}>
                  {formatRelativeTime(post.created_at)}
                </Text>
              </View>
            </TouchableOpacity>

            {isOwnPost ? (
              <TouchableOpacity
                onPress={handleDelete}
                disabled={deleting}
                hitSlop={HIT_SLOP}
                style={styles.headerButton}
                accessibilityLabel="Elimina post"
              >
                {deleting ? (
                  <ActivityIndicator size="small" color={secondaryColor} />
                ) : (
                  <Ionicons name="trash-outline" size={22} color={secondaryColor} />
                )}
              </TouchableOpacity>
            ) : canModerate ? (
              <TouchableOpacity
                onPress={openMenu}
                hitSlop={HIT_SLOP}
                style={styles.headerButton}
                accessibilityLabel="Altre opzioni"
              >
                <Ionicons name="ellipsis-horizontal" size={22} color={secondaryColor} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Testo */}
          {post.content ? <Text style={[styles.content, { color: textColor }]}>{post.content}</Text> : null}

          {/* Media: prima immagine (le altre e il video nel dettaglio) */}
          {imageUrl ? (
            <View>
              <Image
                source={{ uri: imageUrl }}
                style={styles.mediaImage}
                contentFit="cover"
                placeholder={{ blurhash: 'L6PZfSi_.AyE_3t7t7R**0o#DgR4' }}
              />
              {post.images.length > 1 ? (
                <View style={styles.mediaCountBadge}>
                  <Ionicons name="images-outline" size={14} color="#fff" />
                  <Text style={styles.mediaCountText}>{post.images.length}</Text>
                </View>
              ) : null}
            </View>
          ) : post.video_url ? (
            <View style={[styles.mediaImage, styles.videoPlaceholder]}>
              <Ionicons name="play-circle-outline" size={48} color={secondaryColor} />
              <Text style={[styles.videoPlaceholderText, { color: secondaryColor }]}>Video</Text>
            </View>
          ) : null}

          {/* Azioni */}
          <View style={styles.actions}>
            <TouchableOpacity style={styles.actionButton} onPress={handleLike} disabled={!userId || liking}>
              <Ionicons
                name={liked ? 'heart' : 'heart-outline'}
                size={24}
                color={liked ? theme.colors.error : secondaryColor}
              />
              <Text style={[styles.actionText, { color: secondaryColor }]}>{likesCount}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.actionButton} onPress={onPressComments}>
              <Ionicons name="chatbubble-outline" size={22} color={secondaryColor} />
              <Text style={[styles.actionText, { color: secondaryColor }]}>{post.comments_count}</Text>
            </TouchableOpacity>
          </View>
        </Card>
      </TouchableOpacity>

      {/* Fuori dalla card: i tocchi dentro il modale non devono arrivare al TouchableOpacity */}
      <ReportSheet
        visible={reportVisible}
        target={reportVisible ? { type: 'post', id: post.id, name: authorName } : null}
        onClose={() => setReportVisible(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  cardWrap: {
    borderRadius: theme.borderRadius.lg,
  },
  card: {
    padding: theme.spacing.cardPadding,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  authorTouch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  authorInfo: {
    flex: 1,
    marginLeft: theme.spacing.md,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  authorName: {
    ...theme.typography.headline,
    fontWeight: '600',
    flexShrink: 1,
  },
  roleBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  timestamp: {
    ...theme.typography.caption1,
    marginTop: 2,
  },
  headerButton: {
    padding: theme.spacing.xs,
    marginLeft: theme.spacing.sm,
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

export default PostCard;
