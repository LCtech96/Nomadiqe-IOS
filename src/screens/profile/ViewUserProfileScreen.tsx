/**
 * Profilo pubblico di un altro utente.
 * Registrato in ProfileStack ('ViewUserProfile'), HomeStack e ExploreStack ('UserProfile').
 *
 * - Intestazione: avatar, nome, @username, ruolo, bio (colonne pubbliche di `profiles`;
 *   i profili nascosti non sono visibili).
 * - Contatori: post approvati, follower, seguiti (tabella `follows` leggibile dal client).
 * - Segui / Smetti di seguire → POST /api/follow del sito (follows è in sola lettura per i client).
 * - "Scrivi" → conversazione (stesso stack se presente, altrimenti tab Profilo).
 * - Menu ⋯ → "Segnala utente" (ReportSheet) e "Blocca/Sblocca utente" (effetto locale immediato,
 *   il server registra il blocco quando /api/moderation è attivo).
 *
 * Fase 1 (backend di produzione): tolta la sezione "Genera link" affiliato per i creator
 * (affiliate_links / affiliate_link_requests non esistono in produzione).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  RefreshControl,
  Alert,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { NavigationProp, ParamListBase } from '@react-navigation/native';

import { Avatar, Badge } from '../../components/ui';
import { ReportSheet, openActionMenu, toggleBlockUser, type ReportTarget } from '../../components/custom/ReportSheet';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useI18n } from '../../contexts/I18nContext';
import { ProfilesService } from '../../services/profiles.service';
import { PostsService } from '../../services/posts.service';
import { FollowService, type FollowCounts } from '../../services/follow.service';
import { useBlockedUsers } from '../../services/moderation.service';
import { theme } from '../../theme';
import type { ProfileScreenProps } from '../../types/navigation';
import type { Post, UserProfile } from '../../types';

const PAGE_SIZE = 18;
const GRID_GAP = 4;
const { width: SCREEN_WIDTH } = Dimensions.get('window');
const THUMB_SIZE = Math.floor((SCREEN_WIDTH - theme.spacing.screenPadding * 2 - GRID_GAP * 2) / 3);

// ---------------------------------------------------------------------------
// Navigazione condivisa (la schermata vive in più stack)
// ---------------------------------------------------------------------------

type AnyNavigation = NavigationProp<ParamListBase>;

function routeNamesOf(navigation: AnyNavigation): string[] {
  try {
    return navigation.getState()?.routeNames ?? [];
  } catch {
    return [];
  }
}

/**
 * Apre la prima schermata disponibile nello stack corrente; se lo stack non la contiene,
 * la apre nella tab Profilo (sempre presente), sopra la schermata del profilo.
 */
function navigateHereOrInProfileTab(
  navigation: AnyNavigation,
  candidates: string[],
  profileTabScreen: string,
  params: object
): void {
  const names = routeNamesOf(navigation);
  const local = candidates.find((n) => names.includes(n));
  if (local) {
    navigation.navigate(local, params);
    return;
  }
  const tabs = navigation.getParent<AnyNavigation>();
  tabs?.navigate('ProfileTab', { screen: profileTabScreen, params, initial: false });
}

/**
 * true se navigateHereOrInProfileTab può aprire una delle schermate: nello stack corrente o nella
 * tab Profilo. Falso nello stack "solo link" (nessuna tab), dove il tocco non farebbe nulla.
 */
function canNavigateHereOrInProfileTab(navigation: AnyNavigation, candidates: string[]): boolean {
  const names = routeNamesOf(navigation);
  if (candidates.some((n) => names.includes(n))) return true;
  try {
    return !!navigation.getParent<AnyNavigation>();
  } catch {
    return false;
  }
}

/** La conversazione con un utente è raggiungibile dallo stack corrente? */
export function canOpenConversation(navigation: unknown): boolean {
  return canNavigateHereOrInProfileTab(navigation as AnyNavigation, ['Conversation']);
}

/** Apre il profilo pubblico di un utente dallo stack corrente. */
export function openUserProfile(navigation: unknown, userId: string): void {
  navigateHereOrInProfileTab(navigation as AnyNavigation, ['ViewUserProfile', 'UserProfile'], 'ViewUserProfile', {
    userId,
  });
}

/** Apre la conversazione con un utente dallo stack corrente. */
export function openConversation(navigation: unknown, recipientId: string, recipientName: string): void {
  navigateHereOrInProfileTab(navigation as AnyNavigation, ['Conversation'], 'Conversation', {
    recipientId,
    recipientName,
  });
}

/** Apre il dettaglio di un post dallo stack corrente. */
export function openPostDetail(navigation: unknown, postId: string): void {
  navigateHereOrInProfileTab(navigation as AnyNavigation, ['PostDetail'], 'PostDetail', { postId });
}

function roleLabel(role: string | null | undefined): string | null {
  switch (role) {
    case 'host':
      return 'Host';
    case 'creator':
      return 'Creator';
    case 'jolly':
      return 'Jolly';
    case 'traveler':
      return 'Viaggiatore';
    case 'manager':
      return 'Manager';
    case 'cleaner':
      return 'Cleaner';
    default:
      return role || null;
  }
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.0', '')}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace('.0', '')}k`;
  return String(n);
}

export default function ViewUserProfileScreen({ navigation, route }: ProfileScreenProps<'ViewUserProfile'>) {
  const nav = navigation as unknown as AnyNavigation;
  const { userId } = route.params;
  const { isDark } = useTheme();
  const { t } = useI18n();
  const { user } = useAuth();
  const { isBlocked } = useBlockedUsers(user?.id);
  const blocked = isBlocked(userId);
  const isSelf = !!user?.id && user.id === userId;

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [posts, setPosts] = useState<Post[]>([]);
  const [postsTotal, setPostsTotal] = useState(0);
  const [postsPage, setPostsPage] = useState(0);
  const [postsError, setPostsError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [counts, setCounts] = useState<FollowCounts>({ followers: null, following: null });
  const [following, setFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const mounted = useRef(true);

  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );

  const load = useCallback(async () => {
    try {
      const [profiles, postsRes, followCounts, isFollowing] = await Promise.all([
        ProfilesService.getProfilesByIds([userId]),
        PostsService.getPostsByAuthor(userId, 0, PAGE_SIZE, { onlyApproved: !isSelf }).catch((err) => {
          console.warn('[profile] post non caricati:', (err as Error)?.message);
          return null;
        }),
        FollowService.getCounts(userId),
        FollowService.isFollowing(user?.id, userId),
      ]);
      if (!mounted.current) return;
      setProfile(profiles[0] ?? null);
      if (postsRes) {
        setPosts(postsRes.posts);
        setPostsTotal(postsRes.total);
        setPostsPage(0);
        setPostsError(false);
      } else {
        setPostsError(true);
      }
      setCounts(followCounts);
      setFollowing(isFollowing);
    } catch (err) {
      console.warn('[profile] profilo non caricato:', (err as Error)?.message);
      if (mounted.current) setProfile(null);
    } finally {
      if (mounted.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [userId, user?.id, isSelf]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  const loadMore = async () => {
    if (loadingMore || posts.length >= postsTotal) return;
    setLoadingMore(true);
    try {
      const next = postsPage + 1;
      const res = await PostsService.getPostsByAuthor(userId, next, PAGE_SIZE, { onlyApproved: !isSelf });
      if (!mounted.current) return;
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.posts.filter((p) => !seen.has(p.id))];
      });
      setPostsTotal(res.total);
      setPostsPage(next);
    } catch {
      Alert.alert(t('common.error'), 'Impossibile caricare altri post.');
    } finally {
      if (mounted.current) setLoadingMore(false);
    }
  };

  const displayName = profile?.full_name || profile?.username || t('common.user');

  const handleFollow = async () => {
    if (!user?.id || isSelf || followBusy) return;
    const prev = following;
    const next = !prev;
    const prevCounts = counts;
    setFollowBusy(true);
    setFollowing(next);
    setCounts((c) => ({
      ...c,
      followers: c.followers === null ? null : Math.max(0, c.followers + (next ? 1 : -1)),
    }));
    try {
      const result = await FollowService.setFollowing(userId, next);
      if (!mounted.current) return;
      if (result !== next) {
        setFollowing(result);
        setCounts(prevCounts);
      }
    } catch (err) {
      if (!mounted.current) return;
      setFollowing(prev);
      setCounts(prevCounts);
      Alert.alert(t('common.error'), FollowService.errorMessage(err));
    } finally {
      if (mounted.current) setFollowBusy(false);
    }
  };

  const openMenu = () => {
    if (!user?.id || isSelf) return;
    openActionMenu(
      [
        {
          label: 'Segnala utente',
          onPress: () => setReportTarget({ type: 'user', id: userId, name: displayName }),
        },
        {
          label: blocked ? 'Sblocca utente' : 'Blocca utente',
          destructive: !blocked,
          onPress: () => toggleBlockUser({ userId, name: displayName, block: !blocked }),
        },
      ],
      displayName
    );
  };

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.secondaryBackground;
  const borderColor = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)';

  const header = (title: string, showMenu: boolean) => (
    <View style={[styles.header, { borderBottomColor: borderColor }]}>
      <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
        <Ionicons name="arrow-back" size={24} color={textColor} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, { color: textColor }]} numberOfLines={1}>
        {title}
      </Text>
      {showMenu ? (
        <TouchableOpacity
          onPress={openMenu}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityLabel="Altre opzioni"
        >
          <Ionicons name="ellipsis-horizontal" size={24} color={textColor} />
        </TouchableOpacity>
      ) : (
        <View style={styles.headerRight} />
      )}
    </View>
  );

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  if (!profile) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
        {header(t('common.user'), false)}
        <View style={styles.centered}>
          <Ionicons name="person-circle-outline" size={48} color={secondary} />
          <Text style={[styles.emptyText, { color: secondary }]}>Profilo non disponibile.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const role = roleLabel(profile.role);
  const canInteract = !!user?.id && !isSelf;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      {header(displayName, canInteract)}
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />
        }
      >
        <View style={styles.profileHeader}>
          <Avatar uri={profile.avatar_url} size={96} />
          <Text style={[styles.name, { color: textColor }]}>{displayName}</Text>
          {profile.username ? (
            <Text style={[styles.username, { color: secondary }]}>@{profile.username}</Text>
          ) : null}
          {role ? (
            <Badge variant="outline" style={styles.roleBadge}>
              {role}
            </Badge>
          ) : null}
          {profile.bio && !blocked ? <Text style={[styles.bio, { color: textColor }]}>{profile.bio}</Text> : null}
        </View>

        {blocked ? (
          <View style={[styles.blockedBox, { backgroundColor: cardBg }]}>
            <Ionicons name="ban-outline" size={28} color={secondary} />
            <Text style={[styles.blockedTitle, { color: textColor }]}>Hai bloccato questo utente</Text>
            <Text style={[styles.blockedText, { color: secondary }]}>
              Non vedrai i suoi post, commenti e messaggi.
            </Text>
            <TouchableOpacity
              style={[styles.secondaryBtn, { borderColor }]}
              onPress={() => toggleBlockUser({ userId, name: displayName, block: false })}
              activeOpacity={0.8}
            >
              <Text style={[styles.secondaryBtnText, { color: textColor }]}>Sblocca</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Contatori */}
            <View style={styles.statsRow}>
              <View style={styles.stat}>
                <Text style={[styles.statValue, { color: textColor }]}>{formatCount(postsTotal)}</Text>
                <Text style={[styles.statLabel, { color: secondary }]}>Post</Text>
              </View>
              {counts.followers !== null ? (
                <View style={styles.stat}>
                  <Text style={[styles.statValue, { color: textColor }]}>{formatCount(counts.followers)}</Text>
                  <Text style={[styles.statLabel, { color: secondary }]}>Follower</Text>
                </View>
              ) : null}
              {counts.following !== null ? (
                <View style={styles.stat}>
                  <Text style={[styles.statValue, { color: textColor }]}>{formatCount(counts.following)}</Text>
                  <Text style={[styles.statLabel, { color: secondary }]}>Seguiti</Text>
                </View>
              ) : null}
            </View>

            {/* Azioni */}
            {canInteract ? (
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={[
                    styles.actionBtn,
                    following ? [styles.actionBtnOutline, { borderColor }] : styles.actionBtnPrimary,
                  ]}
                  onPress={handleFollow}
                  disabled={followBusy}
                  activeOpacity={0.85}
                >
                  {followBusy ? (
                    <ActivityIndicator size="small" color={following ? textColor : '#fff'} />
                  ) : (
                    <>
                      <Ionicons
                        name={following ? 'checkmark' : 'person-add-outline'}
                        size={18}
                        color={following ? textColor : '#fff'}
                      />
                      <Text style={[styles.actionBtnText, { color: following ? textColor : '#fff' }]}>
                        {following ? 'Segui già' : 'Segui'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
                {/* Nello stack "solo link" i messaggi non ci sono (come sul sito): niente "Scrivi" */}
                {canOpenConversation(nav) ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.actionBtnOutline, { borderColor }]}
                    onPress={() => openConversation(nav, userId, displayName)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="chatbubble-outline" size={18} color={textColor} />
                    <Text style={[styles.actionBtnText, { color: textColor }]}>Scrivi</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {/* Post */}
            <Text style={[styles.sectionTitle, { color: textColor }]}>{t('profile.posts')}</Text>
            {postsError ? (
              <Text style={[styles.emptyHint, { color: secondary }]}>
                Impossibile caricare i post. Trascina verso il basso per riprovare.
              </Text>
            ) : posts.length === 0 ? (
              <Text style={[styles.emptyHint, { color: secondary }]}>Nessun post pubblicato.</Text>
            ) : (
              <View style={styles.grid}>
                {posts.map((post) => {
                  const image = post.images[0] ?? null;
                  return (
                    <TouchableOpacity
                      key={post.id}
                      style={[styles.thumb, { backgroundColor: cardBg }]}
                      onPress={() => openPostDetail(nav, post.id)}
                      activeOpacity={0.8}
                    >
                      {image ? (
                        <Image source={{ uri: image }} style={styles.thumbImage} contentFit="cover" transition={150} />
                      ) : post.video_url ? (
                        <View style={styles.thumbPlaceholder}>
                          <Ionicons name="play-circle-outline" size={28} color={secondary} />
                        </View>
                      ) : (
                        <View style={styles.thumbPlaceholder}>
                          <Text style={[styles.thumbText, { color: textColor }]} numberOfLines={4}>
                            {post.content || '—'}
                          </Text>
                        </View>
                      )}
                      {post.images.length > 1 ? (
                        <View style={styles.thumbBadge}>
                          <Ionicons name="images" size={12} color="#fff" />
                        </View>
                      ) : null}
                      {post.approval_status !== 'approved' ? (
                        <View style={[styles.thumbBadge, styles.thumbBadgeLeft]}>
                          <Ionicons name="time-outline" size={12} color="#fff" />
                        </View>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
            {posts.length < postsTotal && !postsError ? (
              <TouchableOpacity
                style={[styles.secondaryBtn, styles.loadMoreBtn, { borderColor }]}
                onPress={loadMore}
                disabled={loadingMore}
                activeOpacity={0.8}
              >
                {loadingMore ? (
                  <ActivityIndicator size="small" color={theme.colors.primary.blue} />
                ) : (
                  <Text style={[styles.secondaryBtnText, { color: textColor }]}>Carica altri</Text>
                )}
              </TouchableOpacity>
            ) : null}
          </>
        )}
      </ScrollView>

      <ReportSheet visible={!!reportTarget} target={reportTarget} onClose={() => setReportTarget(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: theme.spacing.sm },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    ...theme.typography.headline,
    fontWeight: '700',
    flex: 1,
    textAlign: 'center',
    marginHorizontal: theme.spacing.sm,
  },
  headerRight: { width: 24 },
  scrollContent: { padding: theme.spacing.screenPadding, paddingBottom: theme.spacing['3xl'] },
  profileHeader: { alignItems: 'center', marginBottom: theme.spacing.lg },
  name: { ...theme.typography.title2, fontWeight: '700', marginTop: theme.spacing.md, textAlign: 'center' },
  username: { ...theme.typography.body, marginTop: 2 },
  roleBadge: { marginTop: theme.spacing.sm, paddingHorizontal: 10, paddingVertical: 3 },
  bio: { ...theme.typography.body, marginTop: theme.spacing.md, textAlign: 'center' },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: theme.spacing['3xl'],
    marginBottom: theme.spacing.lg,
  },
  stat: { alignItems: 'center' },
  statValue: { ...theme.typography.headline, fontWeight: '700' },
  statLabel: { ...theme.typography.caption1, marginTop: 2 },
  actionsRow: { flexDirection: 'row', gap: theme.spacing.sm, marginBottom: theme.spacing.xl },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: theme.borderRadius.lg,
  },
  actionBtnPrimary: { backgroundColor: theme.colors.primary.blue },
  actionBtnOutline: { borderWidth: 1 },
  actionBtnText: { ...theme.typography.subheadline, fontWeight: '600' },
  sectionTitle: { ...theme.typography.headline, fontWeight: '700', marginBottom: theme.spacing.md },
  emptyHint: { ...theme.typography.body, textAlign: 'center', paddingVertical: theme.spacing.lg },
  emptyText: { ...theme.typography.body },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: theme.borderRadius.sm,
    overflow: 'hidden',
  },
  thumbImage: { width: '100%', height: '100%' },
  thumbPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 6 },
  thumbText: { ...theme.typography.caption2, textAlign: 'center' },
  thumbBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 10,
    padding: 3,
  },
  thumbBadgeLeft: { right: undefined, left: 4 },
  blockedBox: {
    alignItems: 'center',
    padding: theme.spacing.xl,
    borderRadius: theme.borderRadius.xl,
    gap: theme.spacing.sm,
  },
  blockedTitle: { ...theme.typography.headline, fontWeight: '700' },
  blockedText: { ...theme.typography.subheadline, textAlign: 'center' },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: 10,
    paddingHorizontal: theme.spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.sm,
    minHeight: 44,
  },
  secondaryBtnText: { ...theme.typography.subheadline, fontWeight: '600' },
  loadMoreBtn: { marginTop: theme.spacing.lg, alignSelf: 'center' },
});
