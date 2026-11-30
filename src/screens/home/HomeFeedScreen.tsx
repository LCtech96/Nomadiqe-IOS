/**
 * Home Feed Screen
 * Feed principale con post, like, commenti.
 *
 * Fase 1: i post arrivano da GET /api/feed/posts del sito (stesso feed della Home web:
 * post approvati di Jolly/Creator e offerte host, filtrati per target_audience in base al
 * ruolo dell'utente). Lo stato "mi piace" arriva già dall'API (niente query per post).
 *
 * Ogni post è una PostCard (components/custom): menu ⋯ come in PostDetail ("Segnala post",
 * "Blocca utente") e cestino sui propri post. I post degli utenti bloccati sono nascosti
 * subito (useBlockedUsers + withoutBlocked), anche prima del filtro lato server.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { PostCard } from '../../components/custom/PostCard';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { PostsService } from '../../services/posts.service';
import { useBlockedUsers, withoutBlocked } from '../../services/moderation.service';
import { openUserProfile } from '../profile/ViewUserProfileScreen';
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
  const { blockedIds } = useBlockedUsers(user?.id);
  // Post di utenti bloccati nascosti subito (il server li filtrerà una volta attivo)
  const visiblePosts = useMemo(
    () => withoutBlocked(posts, blockedIds, (p) => p.author_id),
    [posts, blockedIds]
  );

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
        data={visiblePosts}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <PostCard
            post={item}
            userId={user?.id ?? null}
            onPress={() => navigation.navigate('PostDetail', { postId: item.id })}
            onPressComments={() => navigation.navigate('PostDetail', { postId: item.id })}
            onPressAuthor={(authorId) => openUserProfile(navigation, authorId)}
            onDeleted={(postId) => setPosts((prev) => prev.filter((p) => p.id !== postId))}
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
});
