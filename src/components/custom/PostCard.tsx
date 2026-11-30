/**
 * Post Card Component
 * Card per visualizzare un post nel feed (colonne di produzione: images, video_url,
 * like_count, comments_count; "mi piace" iniziale da post.is_liked).
 *
 * Moderazione (App Store 1.2): menu ⋯ con "Segnala post" (ReportSheet) e "Blocca utente";
 * i post di utenti bloccati non vengono mostrati (useBlockedUsers, effetto immediato).
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { Card, Avatar, Badge } from '../ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { formatRelativeTime } from '../../utils/formatters';
import { PostsService } from '../../services/posts.service';
import { useBlockedUsers } from '../../services/moderation.service';
import { ReportSheet, openActionMenu, toggleBlockUser } from './ReportSheet';
import type { Post } from '../../types';

interface PostCardProps {
  post: Post;
  onPress?: () => void;
  onLike?: (postId: string) => void;
  onComment?: (postId: string) => void;
  onShare?: (postId: string) => void;
  /** Tocco su avatar/nome dell'autore (es. apre il profilo). Se assente usa onPress */
  onAuthorPress?: (authorId: string) => void;
  /** Chiamata dopo il blocco dell'autore (il post è già nascosto) */
  onAuthorBlocked?: (authorId: string) => void;
}

export function PostCard({
  post,
  onPress,
  onLike,
  onComment,
  onShare,
  onAuthorPress,
  onAuthorBlocked,
}: PostCardProps) {
  const { isDark } = useTheme();
  const { user } = useAuth();
  const { isBlocked } = useBlockedUsers(user?.id);
  const [liked, setLiked] = useState(Boolean(post.is_liked));
  const [likesCount, setLikesCount] = useState(post.like_count);
  const [liking, setLiking] = useState(false);
  const [reportVisible, setReportVisible] = useState(false);

  const authorName = post.author?.full_name || post.author?.username || 'Utente';
  const canModerate = !!user?.id && !!post.author_id && post.author_id !== user.id;

  const textColor = isDark
    ? theme.colors.dark.label
    : theme.colors.light.label;

  const secondaryColor = isDark
    ? theme.colors.dark.secondaryLabel
    : theme.colors.light.secondaryLabel;

  const handleLike = async () => {
    if (!user || liking) return;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    // Optimistic update
    const prevLiked = liked;
    const prevCount = likesCount;
    const newLiked = !prevLiked;
    setLiking(true);
    setLiked(newLiked);
    setLikesCount(newLiked ? prevCount + 1 : Math.max(0, prevCount - 1));

    try {
      if (newLiked) {
        await PostsService.likePost(post.id, user.id);
      } else {
        await PostsService.unlikePost(post.id, user.id);
      }
      onLike?.(post.id);
    } catch (error) {
      // Revert on error
      setLiked(prevLiked);
      setLikesCount(prevCount);
      console.error('Error liking post:', error);
    } finally {
      setLiking(false);
    }
  };

  const openMenu = () => {
    if (!canModerate) return;
    openActionMenu([
      { label: 'Segnala post', onPress: () => setReportVisible(true) },
      {
        label: 'Blocca utente',
        destructive: true,
        onPress: () =>
          toggleBlockUser({
            userId: post.author_id,
            name: authorName,
            block: true,
            onChanged: (blocked) => {
              if (blocked) onAuthorBlocked?.(post.author_id);
            },
          }),
      },
    ]);
  };

  // Autore bloccato: il post sparisce subito (anche prima del filtro lato server)
  if (isBlocked(post.author_id)) return null;

  return (
    <Card style={styles.card}>
      {/* Author Header */}
      <View style={styles.headerRow}>
        <TouchableOpacity
          style={styles.header}
          onPress={onAuthorPress && post.author_id ? () => onAuthorPress(post.author_id) : onPress}
        >
          <Avatar uri={post.author?.avatar_url} size={44} />
          <View style={styles.authorInfo}>
            <View style={styles.authorNameRow}>
              <Text style={[styles.authorName, { color: textColor }]}>
                {authorName}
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
        </TouchableOpacity>
        {canModerate ? (
          <TouchableOpacity
            onPress={openMenu}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={styles.menuButton}
            accessibilityLabel="Altre opzioni"
          >
            <Ionicons name="ellipsis-horizontal" size={22} color={secondaryColor} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Content */}
      <TouchableOpacity onPress={onPress} activeOpacity={0.9}>
        {post.content ? (
          <Text style={[styles.content, { color: textColor }]}>{post.content}</Text>
        ) : null}

        {/* Media: immagini (il video si apre dal dettaglio) */}
        {post.images.length > 0 && (
          <View style={styles.mediaContainer}>
            {post.images.map((url, index) => (
              <Image
                key={`${url}-${index}`}
                source={{ uri: url }}
                style={styles.mediaImage}
                contentFit="cover"
              />
            ))}
          </View>
        )}
      </TouchableOpacity>

      {/* Actions */}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.actionButton} onPress={handleLike} disabled={!user || liking}>
          <Ionicons
            name={liked ? 'heart' : 'heart-outline'}
            size={24}
            color={liked ? theme.colors.error : secondaryColor}
          />
          <Text style={[styles.actionText, { color: secondaryColor }]}>
            {likesCount}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => onComment?.(post.id)}
        >
          <Ionicons
            name="chatbubble-outline"
            size={22}
            color={secondaryColor}
          />
          <Text style={[styles.actionText, { color: secondaryColor }]}>
            {post.comments_count}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => onShare?.(post.id)}
        >
          <Ionicons name="share-outline" size={24} color={secondaryColor} />
        </TouchableOpacity>
      </View>

      <ReportSheet
        visible={reportVisible}
        target={reportVisible ? { type: 'post', id: post.id, name: authorName } : null}
        onClose={() => setReportVisible(false)}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: theme.spacing.cardPadding,
    marginBottom: theme.spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  header: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  menuButton: {
    padding: theme.spacing.xs,
    marginLeft: theme.spacing.sm,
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
  mediaContainer: {
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.md,
    borderRadius: theme.borderRadius.lg,
    overflow: 'hidden',
  },
  mediaImage: {
    width: '100%',
    height: 300,
    borderRadius: theme.borderRadius.lg,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xl,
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
