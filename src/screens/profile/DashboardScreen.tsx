/**
 * Dashboard Screen
 * Schermata principale per host / creator / jolly: punti, ruolo, richieste di collaborazione (host).
 *
 * Fase 1 (backend di produzione): tolta la lista "host/creator invitati" (tabella invitations
 * assente) e la legenda dei punti assegnati dall'app (point_events assente): il saldo mostrato
 * è profiles.points, aggiornato dal server.
 * Collaborazioni (host): lista da GET /api/collaborations/mine (tabella unificata del sito);
 * accetta/rifiuta via POST /api/collaborations/[id]/action (i punti li assegna il server).
 * Fase 2: controproposta "gialla" (metà costi / sconto) → oggi si gestisce dal sito.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Alert, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Avatar } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useI18n } from '../../contexts/I18nContext';
import {
  CollaborationService,
  collaborationStatusLabel,
  type CollaborationItem,
  type CollaborationAction,
} from '../../services/collaboration.service';
import { theme } from '../../theme';
import type { ProfileScreenProps } from '../../types/navigation';

/** Testi nuovi (it/en: le chiavi i18n non coprono ancora questi casi) */
const TEXTS = {
  it: {
    loadError: 'Impossibile caricare le collaborazioni. Riprova più tardi.',
    manageOnWebsite: 'Gestisci le collaborazioni dal sito',
    counterOnWebsite: 'Controproposte, contratto e biglietti si gestiscono dal sito.',
    openError: 'Impossibile aprire il sito.',
  },
  en: {
    loadError: 'Could not load collaborations. Please try again later.',
    manageOnWebsite: 'Manage collaborations on the website',
    counterOnWebsite: 'Counter-offers, contract and tickets are managed on the website.',
    openError: 'Could not open the website.',
  },
};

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
  const [collaborations, setCollaborations] = useState<CollaborationItem[]>([]);
  const [loadingCollab, setLoadingCollab] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  const loadHostData = useCallback(async () => {
    if (!profile?.id || profile?.role !== 'host') return;
    setLoadingCollab(true);
    setLoadError(false);
    try {
      setCollaborations(await CollaborationService.getMyCollaborations());
    } catch (e) {
      console.warn('[dashboard] collaborazioni non caricate:', (e as Error)?.message);
      setCollaborations([]);
      setLoadError(true);
    } finally {
      setLoadingCollab(false);
    }
  }, [profile?.id, profile?.role]);

  useEffect(() => {
    loadHostData();
  }, [loadHostData]);

  /** Richieste ricevute in attesa di risposta (l'host è il destinatario) */
  const pendingFromCreators = collaborations.filter((c) => CollaborationService.canRespond(c));
  /** Richieste inviate dall'host o già accettate, ancora aperte */
  const otherCollaborations = collaborations.filter(
    (c) => !CollaborationService.canRespond(c) && CollaborationService.isOpen(c.status)
  );

  const openWebsite = (id?: string) => {
    Linking.openURL(CollaborationService.websiteUrl(id)).catch(() => Alert.alert(t('common.error'), texts.openError));
  };

  const respond = async (item: CollaborationItem, action: Extract<CollaborationAction, 'accept' | 'reject'>) => {
    if (actingId) return;
    setActingId(item.id);
    try {
      await CollaborationService.performAction(item.id, action);
      await loadHostData();
      if (action === 'accept') await refreshProfile?.();
    } catch (e) {
      Alert.alert(t('common.error'), (e as Error)?.message || t('common.error'));
    } finally {
      setActingId(null);
    }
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
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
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

        {profile?.role === 'host' && (
          <>
            {loadError && (
              <Text style={[styles.invitedEmpty, { color: secondary }]}>{texts.loadError}</Text>
            )}
            <View style={styles.invitedSection}>
              <Text style={[styles.invitedTitle, { color: textColor }]}>{t('dashboard.requestsFromCreatorsTitle')}</Text>
              {loadingCollab ? (
                <ActivityIndicator size="small" color={theme.colors.primary.blue} style={styles.loader} />
              ) : pendingFromCreators.length === 0 ? (
                <Text style={[styles.invitedEmpty, { color: secondary }]}>
                  {t('dashboard.requestsFromCreatorsEmpty')}
                </Text>
              ) : (
                pendingFromCreators.map((req) => {
                  const isActing = actingId === req.id;
                  return (
                    <View key={req.id} style={styles.pendingBlock}>
                      <TouchableOpacity
                        style={[styles.invitedRow, styles.pendingRow]}
                        onPress={() => navigation.navigate('HostCollaborationRequestDetail', { requestId: req.id })}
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
                      {/* Rifiuta / Accetta via API del sito. La controproposta (giallo) è sul sito: Fase 2 */}
                      <View style={styles.pendingQuickRow}>
                        <TouchableOpacity
                          style={[styles.quickDot, { backgroundColor: '#FF3B30' }]}
                          disabled={isActing || actingId != null}
                          onPress={() => respond(req, 'reject')}
                          accessibilityLabel={t('dashboard.reject')}
                        >
                          <Ionicons name="close" size={22} color="#fff" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.quickDot, { backgroundColor: '#34C759' }]}
                          disabled={isActing || actingId != null}
                          onPress={() => respond(req, 'accept')}
                          accessibilityLabel={t('dashboard.accept')}
                        >
                          {isActing ? (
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
            <View style={styles.invitedSection}>
              <Text style={[styles.invitedTitle, { color: textColor }]}>{t('dashboard.creatorsApprovedTitle')}</Text>
              {loadingCollab ? (
                <ActivityIndicator size="small" color={theme.colors.primary.blue} style={styles.loader} />
              ) : otherCollaborations.length === 0 ? (
                <Text style={[styles.invitedEmpty, { color: secondary }]}>
                  {t('dashboard.collabRequestsEmpty')}
                </Text>
              ) : (
                otherCollaborations.map((req) => (
                  <TouchableOpacity
                    key={req.id}
                    style={styles.invitedRow}
                    onPress={() => navigation.navigate('HostCollaborationRequestDetail', { requestId: req.id })}
                    activeOpacity={0.7}
                  >
                    <Avatar uri={req.counterpart?.avatar_url} size={44} />
                    <View style={styles.invitedInfo}>
                      <Text style={[styles.invitedName, { color: textColor }]} numberOfLines={1}>
                        {req.counterpart?.full_name || req.counterpart?.username || t('common.user')}
                      </Text>
                      <Text style={[styles.invitedUsername, { color: secondary }]} numberOfLines={1}>
                        {roleLabel(req.counterpart_role ?? req.counterpart?.role, t)} · {collaborationStatusLabel(req.status, locale)}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={secondary} />
                  </TouchableOpacity>
                ))
              )}
            </View>

            <Text style={[styles.websiteHint, { color: secondary }]}>{texts.counterOnWebsite}</Text>
            <TouchableOpacity
              style={[styles.structureBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' }]}
              onPress={() => openWebsite()}
              activeOpacity={0.75}
            >
              <Ionicons name="open-outline" size={20} color={theme.colors.primary.blue} />
              <Text style={[styles.structureBtnText, { color: theme.colors.primary.blue }]}>{texts.manageOnWebsite}</Text>
            </TouchableOpacity>
          </>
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
  structureBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.md,
    borderRadius: 12,
    marginTop: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  structureBtnText: { ...theme.typography.body, fontWeight: '600', flex: 1 },
  websiteHint: { ...theme.typography.caption1, marginTop: theme.spacing.xl },
});
