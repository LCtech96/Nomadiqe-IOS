/**
 * Utenti bloccati (ProfileStack 'BlockedUsers').
 * Lista da GET /api/moderation/blocked con "Sblocca" (POST /api/moderation/block { block: false }).
 * Finché la funzione non è attiva sul server (503 not_enabled) mostra "Funzione in attivazione"
 * e la lista degli utenti bloccati su questo dispositivo, che si possono comunque sbloccare.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Avatar } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import {
  ModerationService,
  MODERATION_NOT_ENABLED_MESSAGE,
  moderationErrorMessage,
  useBlockedUsers,
  type BlockedUser,
} from '../../services/moderation.service';
import { theme } from '../../theme';
import type { ProfileScreenProps } from '../../types/navigation';

export default function BlockedUsersScreen({ navigation }: ProfileScreenProps<'BlockedUsers'>) {
  const { isDark } = useTheme();
  const { user } = useAuth();
  const { blockedIds } = useBlockedUsers(user?.id);
  const [items, setItems] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [serverEnabled, setServerEnabled] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await ModerationService.getBlockedUsers();
      setItems(res.items);
      setServerEnabled(res.serverEnabled);
      setLoadError(null);
    } catch (err) {
      setLoadError(moderationErrorMessage(err, 'Impossibile caricare gli utenti bloccati.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, user?.id]);

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  const unblock = async (item: BlockedUser) => {
    if (busyId) return;
    setBusyId(item.userId);
    try {
      const { serverSynced } = await ModerationService.setBlocked(item.userId, false);
      setItems((prev) => prev.filter((i) => i.userId !== item.userId));
      if (!serverSynced) {
        Alert.alert('Utente sbloccato', `${MODERATION_NOT_ENABLED_MESSAGE}: per ora la modifica vale su questo dispositivo.`);
      }
    } catch (err) {
      Alert.alert('Errore', moderationErrorMessage(err, "Impossibile sbloccare l'utente. Riprova."));
    } finally {
      setBusyId(null);
    }
  };

  const confirmUnblock = (item: BlockedUser) => {
    const name = item.full_name || item.username || 'questo utente';
    Alert.alert(`Sbloccare ${name}?`, 'Potrai di nuovo vedere i suoi contenuti e ricevere i suoi messaggi.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Sblocca', onPress: () => void unblock(item) },
    ]);
  };

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const borderColor = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)';

  // Lo store locale è allineato alla lista del server: gli sblocchi fatti altrove spariscono subito
  const visibleItems = items.filter((i) => blockedIds.has(i.userId));

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: borderColor }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]}>Utenti bloccati</Text>
        <View style={styles.headerRight} />
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={theme.colors.primary.blue} />
        </View>
      ) : (
        <FlatList
          data={visibleItems}
          keyExtractor={(item) => item.userId}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />
          }
          ListHeaderComponent={
            <>
              {!serverEnabled ? (
                <View style={styles.infoBox}>
                  <Ionicons name="time-outline" size={16} color="#F5A623" />
                  <Text style={styles.infoText}>
                    {MODERATION_NOT_ENABLED_MESSAGE}: qui trovi gli utenti bloccati su questo dispositivo. Il
                    blocco sarà registrato sul tuo account appena possibile.
                  </Text>
                </View>
              ) : null}
              <Text style={[styles.hint, { color: secondary }]}>
                Gli utenti bloccati non possono scriverti e non vedi i loro post, commenti e messaggi.
              </Text>
            </>
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons
                name={loadError ? 'cloud-offline-outline' : 'shield-checkmark-outline'}
                size={40}
                color={secondary}
              />
              <Text style={[styles.emptyText, { color: secondary }]}>
                {loadError ?? 'Non hai bloccato nessun utente.'}
              </Text>
            </View>
          }
          ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: borderColor }]} />}
          renderItem={({ item }) => {
            const name = item.full_name || item.username || 'Utente';
            return (
              <View style={styles.row}>
                <Avatar uri={item.avatar_url} size={44} />
                <View style={styles.rowText}>
                  <Text style={[styles.name, { color: textColor }]} numberOfLines={1}>
                    {name}
                  </Text>
                  {item.username ? (
                    <Text style={[styles.username, { color: secondary }]} numberOfLines={1}>
                      @{item.username}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  style={[styles.unblockBtn, { borderColor }]}
                  onPress={() => confirmUnblock(item)}
                  disabled={busyId !== null}
                  activeOpacity={0.8}
                >
                  {busyId === item.userId ? (
                    <ActivityIndicator size="small" color={theme.colors.primary.blue} />
                  ) : (
                    <Text style={[styles.unblockText, { color: textColor }]}>Sblocca</Text>
                  )}
                </TouchableOpacity>
              </View>
            );
          }}
        />
      )}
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
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700', flex: 1, textAlign: 'center' },
  headerRight: { width: 24 },
  list: { padding: theme.spacing.screenPadding, flexGrow: 1 },
  hint: { ...theme.typography.footnote, marginBottom: theme.spacing.md },
  infoBox: {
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
  infoText: { ...theme.typography.caption1, color: '#F5A623', flex: 1, lineHeight: 16 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: theme.spacing['3xl'], gap: 8 },
  emptyText: { ...theme.typography.body, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: theme.spacing.md },
  rowText: { flex: 1, marginLeft: theme.spacing.md },
  name: { ...theme.typography.headline, fontWeight: '600' },
  username: { ...theme.typography.caption1, marginTop: 2 },
  unblockBtn: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    paddingHorizontal: theme.spacing.lg,
    minHeight: 36,
    minWidth: 90,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unblockText: { ...theme.typography.subheadline, fontWeight: '600' },
  separator: { height: StyleSheet.hairlineWidth },
});
