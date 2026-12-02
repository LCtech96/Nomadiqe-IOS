/**
 * Dashboard Screen
 * Schermata principale per host / creator / jolly: punti, ruolo, collaborazioni.
 *
 * Fase 1 (backend di produzione): tolta la lista "host/creator invitati" (tabella invitations
 * assente) e la legenda dei punti assegnati dall'app (point_events assente): il saldo mostrato
 * è profiles.points, aggiornato dal server.
 *
 * Collaborazioni (tutti i ruoli): GET /api/collaborations/mine (tabella unificata del sito),
 * ricaricate a ogni ritorno sulla schermata e con pull-to-refresh.
 *  - Host: "Richieste da creator" con rifiuta (con conferma) / accetta rapidi via
 *    POST /api/collaborations/[id]/action (i punti li assegna il server).
 *  - Riepilogo "Le mie collaborazioni" (screens/collaborations/list/CollabSummaryCard) con i conteggi,
 *    le prime 3 che richiedono un'azione e "Vedi tutte" → lista nativa (CollabList).
 *  - Ogni riga apre il dettaglio nativo della collaborazione: controproposte, contratto, biglietti,
 *    calendario e rating si gestiscono lì, nell'app (niente più rimandi al sito).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';

import { Avatar } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useI18n } from '../../contexts/I18nContext';
import { CollaborationService, type CollaborationAction } from '../../services/collaboration.service';
import {
  COLLAB_DETAIL_ROUTE,
  collabDetailParams,
  getMyCollabList,
  type CollabListItem,
} from '../../services/collaborationLists.service';
import { CollabSummaryCard } from '../collaborations/list/CollabSummaryCard';
import { theme } from '../../theme';
import type { ProfileScreenProps } from '../../types/navigation';

/** Testi nuovi (it/en: le chiavi i18n non coprono ancora questi casi) */
const TEXTS = {
  it: {
    loadError: 'Impossibile caricare le collaborazioni. Riprova più tardi.',
    rejectTitle: 'Rifiutare la richiesta?',
    rejectMessage: 'La richiesta di collaborazione verrà rifiutata e la controparte riceverà una notifica.',
    cancel: 'Annulla',
  },
  en: {
    loadError: 'Could not load collaborations. Please try again later.',
    rejectTitle: 'Decline the request?',
    rejectMessage: 'The collaboration request will be declined and the other party will be notified.',
    cancel: 'Cancel',
  },
};

/** Ruoli per cui il riepilogo collaborazioni è sempre visibile (anche vuoto) */
const COLLAB_ROLES = ['host', 'creator', 'jolly', 'manager'];

type QuickAction = Extract<CollaborationAction, 'accept' | 'reject'>;

function roleLabel(role: string | null | undefined, t: (key: string) => string): string {
  if (role === 'creator') return 'Creator';
  if (role === 'jolly') return 'Jolly';
  if (role === 'host') return 'Host';
  return role ? t(`roles.${role}`) || role : t('common.user');
}

export default function DashboardScreen({
  navigation,
}: ProfileScreenProps<'Dashboard'>) {
  const { isDark } = useTheme();
  const { profile, refreshProfile } = useAuth();
  const { t, locale } = useI18n();
  const texts = locale === 'it' ? TEXTS.it : TEXTS.en;
  const [collaborations, setCollaborations] = useState<CollabListItem[]>([]);
  const [aggregate, setAggregate] = useState<Record<string, number>>({});
  const [loadingCollab, setLoadingCollab] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState<{ id: string; action: QuickAction } | null>(null);
  /** Solo l'ultima richiesta aggiorna lo stato (focus ripetuti, smontaggio) */
  const requestRef = useRef(0);

  const isHost = profile?.role === 'host';

  useEffect(
    () => () => {
      requestRef.current += 1;
    },
    []
  );

  const loadCollaborations = useCallback(async () => {
    if (!profile?.id) return;
    const requestId = ++requestRef.current;
    setLoadingCollab(true);
    try {
      const res = await getMyCollabList({ limit: 200 });
      if (requestId !== requestRef.current) return;
      setCollaborations(res.items);
      setAggregate(res.aggregate);
      setLoadError(false);
    } catch (e) {
      if (requestId !== requestRef.current) return;
      console.warn('[dashboard] collaborazioni non caricate:', (e as Error)?.message);
      setLoadError(true);
    } finally {
      if (requestId === requestRef.current) setLoadingCollab(false);
    }
  }, [profile?.id]);

  // A ogni ritorno sulla schermata (es. dopo un'azione nel dettaglio della collaborazione)
  useFocusEffect(
    useCallback(() => {
      loadCollaborations();
    }, [loadCollaborations])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([loadCollaborations(), refreshProfile()]);
    } finally {
      setRefreshing(false);
    }
  };

  /** Host: richieste ricevute in attesa di risposta (l'host è il destinatario) */
  const pendingFromCreators = isHost ? collaborations.filter((c) => CollaborationService.canRespond(c)) : [];
  const pendingIds = pendingFromCreators.map((c) => c.id);
  const showSummary =
    !!profile?.id && (COLLAB_ROLES.includes(profile?.role ?? '') || collaborations.length > 0);

  const openDetail = (collaborationId: string) => {
    navigation.navigate(COLLAB_DETAIL_ROUTE, collabDetailParams(collaborationId));
  };

  const perform = async (item: CollabListItem, action: QuickAction) => {
    if (acting) return;
    setActing({ id: item.id, action });
    try {
      await CollaborationService.performAction(item.id, action);
      await loadCollaborations();
      if (action === 'accept') {
        try {
          await refreshProfile();
        } catch (_) {
          // i punti si aggiornano al prossimo caricamento del profilo
        }
      }
    } catch (e) {
      Alert.alert(t('common.error'), (e as Error)?.message || t('common.error'));
    } finally {
      setActing(null);
    }
  };

  const respond = (item: CollabListItem, action: QuickAction) => {
    if (acting) return;
    if (action === 'reject') {
      Alert.alert(texts.rejectTitle, texts.rejectMessage, [
        { text: texts.cancel, style: 'cancel' },
        { text: t('dashboard.reject'), style: 'destructive', onPress: () => void perform(item, 'reject') },
      ]);
      return;
    }
    void perform(item, 'accept');
  };

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]}>{t('dashboard.title')}</Text>
        <View style={styles.headerRight} />
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />
        }
      >
        <View style={[styles.pointsCard, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' }]}>
          <Text style={[styles.pointsLabel, { color: secondary }]}>{t('dashboard.points')}</Text>
          <Text style={[styles.pointsValue, { color: textColor }]}>
            {profile?.points ?? 0}
          </Text>
        </View>

        <Text style={[styles.roleLabel, { color: secondary }]}>{t('dashboard.role')}</Text>
        <Text style={[styles.roleValue, { color: textColor }]}>
          {profile?.role || '—'}
        </Text>
        <Text style={[styles.hint, { color: secondary }]}>
          {t('dashboard.hint')}
        </Text>

        {isHost && (
          <View style={styles.invitedSection}>
            <Text style={[styles.invitedTitle, { color: textColor }]}>{t('dashboard.requestsFromCreatorsTitle')}</Text>
            {loadingCollab && collaborations.length === 0 ? (
              <ActivityIndicator size="small" color={theme.colors.primary.blue} style={styles.loader} />
            ) : loadError && collaborations.length === 0 ? (
              <Text style={[styles.invitedEmpty, { color: secondary }]}>{texts.loadError}</Text>
            ) : pendingFromCreators.length === 0 ? (
              <Text style={[styles.invitedEmpty, { color: secondary }]}>
                {t('dashboard.requestsFromCreatorsEmpty')}
              </Text>
            ) : (
              pendingFromCreators.map((req) => {
                const isActing = acting?.id === req.id;
                return (
                  <View key={req.id} style={styles.pendingBlock}>
                    <TouchableOpacity
                      style={[styles.invitedRow, styles.pendingRow]}
                      onPress={() => openDetail(req.id)}
                      activeOpacity={0.75}
                    >
                      <Avatar uri={req.counterpart?.avatar_url} size={44} />
                      <View style={styles.invitedInfo}>
                        <Text style={[styles.invitedName, { color: textColor }]} numberOfLines={1}>
                          {req.counterpart?.full_name || req.counterpart?.username || t('common.user')}
                        </Text>
                        <Text style={[styles.invitedUsername, { color: secondary }]} numberOfLines={1}>
                          {roleLabel(req.counterpart_role ?? req.counterpart?.role, t)} · {t('dashboard.openRequest')}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={20} color={secondary} />
                    </TouchableOpacity>
                    {/* Rifiuta / Accetta rapidi via API del sito; controproposta e termini nel dettaglio */}
                    <View style={styles.pendingQuickRow}>
                      <TouchableOpacity
                        style={[styles.quickDot, { backgroundColor: '#FF3B30' }]}
                        disabled={acting != null}
                        onPress={() => respond(req, 'reject')}
                        accessibilityLabel={t('dashboard.reject')}
                      >
                        {isActing && acting?.action === 'reject' ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <Ionicons name="close" size={22} color="#fff" />
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.quickDot, { backgroundColor: '#34C759' }]}
                        disabled={acting != null}
                        onPress={() => respond(req, 'accept')}
                        accessibilityLabel={t('dashboard.accept')}
                      >
                        {isActing && acting?.action === 'accept' ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <Ionicons name="checkmark" size={22} color="#fff" />
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}

        {showSummary && (
          <CollabSummaryCard
            items={collaborations}
            aggregate={aggregate}
            loading={loadingCollab}
            error={loadError}
            excludeIds={pendingIds}
            onOpen={openDetail}
            onOpenAll={() => navigation.navigate('CollabList')}
            onRetry={() => {
              loadCollaborations();
            }}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700' },
  headerRight: { width: 24 },
  scroll: { flex: 1 },
  content: {
    padding: theme.spacing.screenPadding,
    paddingBottom: theme.spacing['3xl'],
  },
  pointsCard: {
    padding: theme.spacing.lg,
    borderRadius: 12,
    marginBottom: theme.spacing.xl,
  },
  pointsLabel: { ...theme.typography.caption1, marginBottom: 4 },
  pointsValue: { ...theme.typography.largeTitle, fontWeight: '700' },
  roleLabel: { ...theme.typography.caption1, marginBottom: 4 },
  roleValue: { ...theme.typography.title1, marginBottom: theme.spacing.lg },
  hint: { ...theme.typography.body, marginBottom: theme.spacing.xl },
  invitedSection: { marginTop: theme.spacing.lg },
  invitedTitle: { ...theme.typography.headline, fontWeight: '600', marginBottom: theme.spacing.md },
  loader: { marginVertical: theme.spacing.md },
  invitedEmpty: { ...theme.typography.subheadline },
  invitedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    gap: theme.spacing.md,
  },
  pendingRow: { flexWrap: 'nowrap', alignItems: 'center' },
  pendingBlock: { marginBottom: theme.spacing.md },
  pendingQuickRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.sm,
  },
  quickDot: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  invitedInfo: { flex: 1 },
  invitedName: { ...theme.typography.body, fontWeight: '600' },
  invitedUsername: { ...theme.typography.caption1 },
});
