/**
 * Notifications Screen
 * Lista notifiche in-app, segna come letto.
 *
 * Fase 1 (backend di produzione): i dati arrivano da /api/notifications/inbox del sito
 * (NotificationsService; la tabella notifications non è accessibile dall'app).
 * Il tocco segna sempre la notifica come letta e apre la schermata nativa collegata, con la stessa
 * logica delle notifiche push (resolvePushTarget + openAppTarget in services/push.service.ts):
 * url salvato con la notifica oppure related_id in base al tipo. Collaborazioni → dettaglio o lista
 * nativa, /dashboard/* → Dashboard / prenotazioni host / struttura, strutture, admin, profili, post,
 * messaggi. Il browser in-app solo per percorsi del sito senza schermata nativa.
 *
 * Fase 2: in cima l'interruttore "Attiva notifiche" per le notifiche push (services/push.service.ts).
 * Spento → token cancellato dal server e scelta ricordata; acceso → permesso iOS (o Impostazioni
 * se negato) e registrazione del token. Simulatore o server non ancora attivo (503 not_enabled):
 * interruttore disattivato con un breve messaggio.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Switch,
  Alert,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { NotificationsService, type Notification } from '../../services/notifications.service';
import {
  getPushStatus,
  enablePush,
  disablePush,
  openPushSettings,
  openAppTarget,
  resolvePushTarget,
  type PushStatus,
  type PushTarget,
} from '../../services/push.service';
import { formatRelativeTime } from '../../utils/formatters';
import type { ProfileScreenProps } from '../../types/navigation';

/** Destinazione nell'app di una notifica della campanella (stessa logica delle push). */
function notificationTarget(n: Notification): PushTarget {
  return resolvePushTarget({
    url: typeof n.url === 'string' ? n.url : null,
    type: n.type,
    related_id: n.related_id,
  });
}

/** Icona in base al tipo di notifica. */
function notificationIcon(type: string): keyof typeof Ionicons.glyphMap {
  if (type.includes('like')) return 'heart';
  if (type.includes('comment')) return 'chatbubble';
  if (type.includes('follow')) return 'person-add';
  if (type.includes('message')) return 'mail';
  if (type.includes('collab') || type.startsWith('jolly_booking')) return 'people';
  if (type.includes('booking')) return 'calendar';
  if (type.includes('payment')) return 'card';
  if (type.includes('bio_link')) return 'link';
  if (type.includes('post')) return 'image';
  return 'notifications';
}

/** Interruttore "Attiva notifiche" (push) in cima alla lista. */
function PushToggleCard({ userId, isDark }: { userId: string; isDark: boolean }) {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await getPushStatus(userId));
    } catch (e) {
      console.warn('[push] stato non letto:', (e as Error)?.message);
    }
  }, [userId]);

  useEffect(() => {
    refresh();
    // Al ritorno dalle Impostazioni di iOS il permesso può essere cambiato
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  if (!status) return null;

  const notEnabled = status.serverEnabled === false;
  const blocked = status.permission === 'denied' && !status.disabledByUser;
  const isOn = status.supported && status.permission === 'granted' && !status.disabledByUser && !notEnabled;
  const switchDisabled = busy || !status.supported || notEnabled;

  const description = !status.supported
    ? "Le notifiche push funzionano solo sull'app installata su un dispositivo fisico."
    : notEnabled
      ? 'Le notifiche push saranno disponibili a breve.'
      : blocked
        ? "Bloccate nelle Impostazioni di iOS: tocca l'interruttore per consentirle."
        : isOn
          ? 'Ricevi avvisi su messaggi, prenotazioni e collaborazioni anche ad app chiusa.'
          : 'Attivale per ricevere avvisi su messaggi, prenotazioni e collaborazioni.';

  const onToggle = async (value: boolean) => {
    setBusy(true);
    setNotice(null);
    try {
      if (value) {
        const result = await enablePush(userId);
        if (result === 'denied' || result === 'undetermined') {
          Alert.alert(
            'Notifiche bloccate',
            'Per ricevere le notifiche push consentile a Nomadiqe nelle Impostazioni di iOS.',
            [
              { text: 'Annulla', style: 'cancel' },
              { text: 'Apri Impostazioni', onPress: openPushSettings },
            ]
          );
        } else if (result === 'error') {
          setNotice('Impossibile attivare le notifiche push. Controlla la connessione e riprova.');
        }
        // not_enabled: il messaggio "disponibili a breve" arriva da status.serverEnabled
      } else {
        const ok = await disablePush(userId);
        if (!ok) setNotice('Impossibile disattivare le notifiche push. Controlla la connessione e riprova.');
      }
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const cardBg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.secondaryBackground;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;

  return (
    <View style={[styles.pushCard, { backgroundColor: cardBg }]}>
      <View style={styles.pushRow}>
        <View style={styles.iconWrap}>
          <Ionicons
            name={isOn ? 'notifications' : 'notifications-off-outline'}
            size={22}
            color={theme.colors.primary.blue}
          />
        </View>
        <View style={styles.body}>
          <Text style={[styles.title, { color: textColor }]}>Attiva notifiche</Text>
          <Text style={[styles.message, { color: secondary }]}>{description}</Text>
        </View>
        {busy ? (
          <ActivityIndicator style={styles.pushSpinner} color={theme.colors.primary.blue} />
        ) : (
          <Switch
            value={isOn}
            onValueChange={onToggle}
            disabled={switchDisabled}
            trackColor={{ true: theme.colors.primary.blue, false: undefined }}
            accessibilityLabel="Attiva notifiche push"
          />
        )}
      </View>
      {notice ? <Text style={[styles.pushNotice, { color: theme.colors.error }]}>{notice}</Text> : null}
    </View>
  );
}

export default function NotificationsScreen({
  navigation,
}: ProfileScreenProps<'Notifications'>) {
  const { user, permissions } = useAuth();
  const { isDark } = useTheme();
  const [list, setList] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const load = async () => {
    if (!user?.id) return;
    try {
      const data = await NotificationsService.getNotifications(user.id);
      setList(data);
      setLoadError(false);
    } catch (e) {
      console.warn('[notifications] caricamento non riuscito:', (e as Error)?.message);
      setLoadError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
  }, [user?.id]);

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  const handleMarkAllRead = async () => {
    const unreadIds = list.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length === 0) return;
    const done = new Set(await NotificationsService.markAllAsRead(unreadIds));
    setList((prev) => prev.map((n) => (done.has(n.id) ? { ...n, read: true } : n)));
  };

  const handlePress = async (item: Notification) => {
    if (!item.read) {
      try {
        await NotificationsService.markAsRead(item.id);
        setList((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
      } catch (_) {}
    }
    const target = notificationTarget(item);
    if (target.kind === 'notifications') return;
    try {
      await openAppTarget(target, navigation, permissions);
    } catch (e) {
      console.warn('[notifications] apertura non riuscita:', (e as Error)?.message);
    }
  };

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

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]}>Notifiche</Text>
        {list.some((n) => !n.read) ? (
          <TouchableOpacity onPress={handleMarkAllRead}>
            <Text style={[styles.markAll, { color: theme.colors.primary.blue }]}>Segna tutte lette</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.headerRight} />
        )}
      </View>
      <FlatList
        data={list}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={user?.id ? <PushToggleCard userId={user.id} isDark={isDark} /> : undefined}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="notifications-off-outline" size={48} color={secondary} />
            <Text style={[styles.emptyText, { color: secondary }]}>
              {loadError ? 'Impossibile caricare le notifiche. Trascina per riprovare.' : 'Nessuna notifica'}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const iconName = notificationIcon((item.type || '').toLowerCase());
          const canNavigate = notificationTarget(item).kind !== 'notifications';
          return (
            <TouchableOpacity
              style={[styles.row, !item.read && styles.rowUnread]}
              onPress={() => handlePress(item)}
              activeOpacity={canNavigate || !item.read ? 0.7 : 1}
              disabled={!canNavigate && item.read}
            >
              <View style={styles.iconWrap}>
                <Ionicons name={iconName} size={22} color={theme.colors.primary.blue} />
              </View>
              <View style={styles.body}>
                <Text style={[styles.title, { color: textColor }]} numberOfLines={1}>{item.title}</Text>
                {item.message ? (
                  <Text style={[styles.message, { color: secondary }]} numberOfLines={2}>{item.message}</Text>
                ) : null}
                <Text style={[styles.time, { color: secondary }]}>{formatRelativeTime(item.created_at)}</Text>
              </View>
            </TouchableOpacity>
          );
        }}
      />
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
  headerRight: { width: 80 },
  markAll: { ...theme.typography.footnote, fontWeight: '600' },
  list: { padding: theme.spacing.screenPadding, paddingBottom: 40 },
  empty: { alignItems: 'center', paddingVertical: theme.spacing['3xl'] },
  emptyText: { ...theme.typography.body, marginTop: theme.spacing.md },
  row: {
    flexDirection: 'row',
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.sm,
    borderRadius: 12,
    marginBottom: theme.spacing.xs,
  },
  rowUnread: { backgroundColor: 'rgba(79, 70, 229, 0.08)' },
  iconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(79, 70, 229, 0.15)', justifyContent: 'center', alignItems: 'center', marginRight: theme.spacing.sm },
  body: { flex: 1 },
  title: { ...theme.typography.headline, fontWeight: '600' },
  message: { ...theme.typography.footnote, marginTop: 2 },
  time: { ...theme.typography.caption2, marginTop: 4 },
  pushCard: {
    borderRadius: 12,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  pushRow: { flexDirection: 'row', alignItems: 'center' },
  pushSpinner: { marginLeft: theme.spacing.sm, width: 51 },
  pushNotice: { ...theme.typography.footnote, marginTop: theme.spacing.sm },
});
