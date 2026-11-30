/**
 * Visualizza il profilo di un altro utente (es. host che ha richiesto collaborazione).
 *
 * Fase 1 (backend di produzione): tolta la sezione "Genera link" affiliato per i creator
 * (affiliate_links / affiliate_link_requests non esistono in produzione).
 */

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Avatar } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { ProfilesService } from '../../services/profiles.service';
import { theme } from '../../theme';
import type { ProfileScreenProps } from '../../types/navigation';
import type { UserProfile } from '../../types';

export default function ViewUserProfileScreen({
  navigation,
  route,
}: ProfileScreenProps<'ViewUserProfile'>) {
  const { userId } = route.params;
  const { isDark } = useTheme();
  const { t } = useI18n();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    ProfilesService.getProfilesByIds([userId])
      .then((list) => setProfile(list[0] ?? null))
      .catch(() => setProfile(null))
      .finally(() => setLoading(false));
  }, [userId]);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;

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
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={24} color={textColor} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: textColor }]}>{t('common.user')}</Text>
          <View style={styles.headerRight} />
        </View>
        <View style={styles.centered}>
          <Text style={[styles.emptyText, { color: secondary }]}>{t('common.error')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]} numberOfLines={1}>
          {profile.full_name || profile.username || t('common.user')}
        </Text>
        <View style={styles.headerRight} />
      </View>
      <View style={styles.content}>
        <Avatar uri={profile.avatar_url} size={100} />
        <Text style={[styles.name, { color: textColor }]}>{profile.full_name || profile.username || '—'}</Text>
        {profile.username && (
          <Text style={[styles.username, { color: secondary }]}>@{profile.username}</Text>
        )}
        {profile.role && (
          <Text style={[styles.role, { color: secondary }]}>
            {profile.role === 'host' ? 'Host' : profile.role === 'creator' ? 'Creator' : profile.role === 'jolly' ? 'Jolly' : profile.role}
          </Text>
        )}
        {profile.bio && (
          <Text style={[styles.bio, { color: textColor }]}>{profile.bio}</Text>
        )}
      </View>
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
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700', flex: 1, textAlign: 'center' },
  headerRight: { width: 24 },
  content: { alignItems: 'center', padding: theme.spacing.screenPadding },
  name: { ...theme.typography.title1, fontWeight: '700', marginTop: theme.spacing.md },
  username: { ...theme.typography.body, marginTop: 4 },
  role: { ...theme.typography.caption1, marginTop: 4 },
  bio: { ...theme.typography.body, marginTop: theme.spacing.lg, textAlign: 'center' },
  emptyText: { ...theme.typography.body },
});
