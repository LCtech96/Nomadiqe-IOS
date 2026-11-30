/**
 * Host: dettaglio di una richiesta di collaborazione (KOL&BED).
 *
 * Fase 1 (backend di produzione): `requestId` è l'id della tabella unificata
 * collaboration_requests (lo passa la Dashboard da GET /api/collaborations/mine).
 * - Dettaglio: GET /api/collaborations/[id]
 * - Accetta / Rifiuta (solo destinatario, richiesta in attesa): POST /api/collaborations/[id]/action
 * - Fase 2: controproposta gialla (metà costi / sconto 50%) e form dettagli (date, servizi
 *   accessori, collaborazione a pagamento, descrizione, programma parziale, contenuti) tolti:
 *   le colonne non esistono in host_creator_collaboration_requests e il client non può
 *   aggiornarla (nessuna policy UPDATE). Si gestiscono dal sito (link "Apri sul sito").
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Avatar, Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useI18n } from '../../contexts/I18nContext';
import {
  CollaborationService,
  collaborationStatusLabel,
  type CollaborationDetail,
  type CollaborationAction,
} from '../../services/collaboration.service';
import { theme } from '../../theme';
import type { ProfileScreenProps } from '../../types/navigation';

/** Testi nuovi (it/en: le chiavi i18n non coprono ancora questi casi) */
const TEXTS = {
  it: {
    status: 'Stato',
    goal: 'Obiettivo',
    message: 'Messaggio',
    nights: 'Notti',
    travelCovered: 'Copertura spese di viaggio offerta',
    manageTitle: 'Gestisci questa richiesta dal sito',
    manageBody:
      'Controproposte, termini dell’accordo, firma, biglietti e calendario si gestiscono per ora dal sito Nomadiqe.',
    openWebsite: 'Apri sul sito',
    openError: 'Impossibile aprire il sito.',
    loadError: 'Impossibile caricare la richiesta.',
  },
  en: {
    status: 'Status',
    goal: 'Goal',
    message: 'Message',
    nights: 'Nights',
    travelCovered: 'Travel costs coverage offered',
    manageTitle: 'Manage this request on the website',
    manageBody:
      'Counter-offers, agreement terms, signature, tickets and calendar are managed on the Nomadiqe website for now.',
    openWebsite: 'Open on website',
    openError: 'Could not open the website.',
    loadError: 'Could not load the request.',
  },
};

function roleLabel(role: string | null | undefined, t: (key: string) => string): string {
  if (role === 'creator') return 'Creator';
  if (role === 'jolly') return 'Jolly';
  if (role === 'host') return 'Host';
  return role ? t(`roles.${role}`) || role : '—';
}

export default function HostCollaborationRequestDetailScreen({
  navigation,
  route,
}: ProfileScreenProps<'HostCollaborationRequestDetail'>) {
  const { requestId } = route.params;
  const { isDark } = useTheme();
  const { refreshProfile } = useAuth();
  const { t, locale } = useI18n();
  const texts = locale === 'it' ? TEXTS.it : TEXTS.en;
  const [detail, setDetail] = useState<CollaborationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await CollaborationService.getCollaborationById(requestId));
    } catch (e) {
      console.warn('[collab-detail] richiesta non caricata:', (e as Error)?.message);
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    load();
  }, [load]);

  const openWebsite = () => {
    Linking.openURL(CollaborationService.websiteUrl(requestId)).catch(() =>
      Alert.alert(t('common.error'), texts.openError)
    );
  };

  const respond = async (action: Extract<CollaborationAction, 'accept' | 'reject'>) => {
    if (acting) return;
    setActing(true);
    try {
      await CollaborationService.performAction(requestId, action);
      if (action === 'accept') await refreshProfile?.();
      navigation.goBack();
    } catch (e) {
      Alert.alert(t('common.error'), (e as Error)?.message || t('common.error'));
    } finally {
      setActing(false);
    }
  };

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? theme.colors.dark.card : theme.colors.light.card;

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => navigation.goBack()}>
        <Ionicons name="arrow-back" size={24} color={textColor} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, { color: textColor }]} numberOfLines={1}>
        {t('collabRequestDetail.title')}
      </Text>
      <View style={styles.headerRight} />
    </View>
  );

  const websiteBox = (
    <View style={[styles.card, { backgroundColor: cardBg }]}>
      <Text style={[styles.sectionLabel, { color: textColor }]}>{texts.manageTitle}</Text>
      <Text style={[styles.hint, { color: secondary }]}>{texts.manageBody}</Text>
      <Button variant="outline" onPress={openWebsite} style={styles.websiteButton}>
        {texts.openWebsite}
      </Button>
    </View>
  );

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }
  if (!detail) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
        {header}
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <Text style={[styles.emptyText, { color: secondary }]}>{texts.loadError}</Text>
          {websiteBox}
        </ScrollView>
      </SafeAreaView>
    );
  }

  const { collab, viewer } = detail;
  const counterpart = viewer.role === 'initiator' ? detail.target : detail.initiator;
  const counterpartRole = (viewer.role === 'initiator' ? collab.target_role : collab.initiator_role) ?? counterpart?.role;
  const canRespond = CollaborationService.canRespond({ status: collab.status, viewer });
  const dates =
    collab.requested_start_date || collab.requested_end_date
      ? `${collab.requested_start_date ?? '—'} → ${collab.requested_end_date ?? '—'}`
      : null;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      {header}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {canRespond && (
          <>
            <Text style={[styles.sectionLabel, { color: textColor }]}>{t('collabRequestDetail.pendingHostActions')}</Text>
            {/* Rifiuta / Accetta via API del sito. Fase 2: controproposta gialla (oggi dal sito) */}
            <View style={styles.hostActionRow}>
              <TouchableOpacity
                style={[styles.hostActBtn, { backgroundColor: '#FF3B30' }]}
                disabled={acting}
                onPress={() => respond('reject')}
                accessibilityLabel={t('dashboard.reject')}
              >
                <Ionicons name="close" size={22} color="#fff" />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.hostActBtn, { backgroundColor: '#34C759' }]}
                disabled={acting}
                onPress={() => respond('accept')}
                accessibilityLabel={t('dashboard.accept')}
              >
                {acting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="checkmark" size={24} color="#fff" />
                )}
              </TouchableOpacity>
            </View>
          </>
        )}

        {/* Controparte (creator / jolly) */}
        <View style={[styles.summaryCard, { backgroundColor: cardBg }]}>
          <Avatar uri={counterpart?.avatar_url} size={64} />
          <View style={styles.summaryInfo}>
            <Text style={[styles.summaryName, { color: textColor }]} numberOfLines={1}>
              {counterpart?.full_name || counterpart?.username || '—'}
            </Text>
            <Text style={[styles.summaryRole, { color: secondary }]}>
              {roleLabel(counterpartRole, t)} · {collaborationStatusLabel(collab.status, locale)}
            </Text>
          </View>
        </View>

        {/* Dati della richiesta (sola lettura) */}
        <View style={[styles.card, { backgroundColor: cardBg }]}>
          <Text style={[styles.fieldLabel, { color: secondary }]}>{texts.status}</Text>
          <Text style={[styles.fieldValue, { color: textColor }]}>{collaborationStatusLabel(collab.status, locale)}</Text>
          {collab.goal ? (
            <>
              <Text style={[styles.fieldLabel, { color: secondary }]}>{texts.goal}</Text>
              <Text style={[styles.fieldValue, { color: textColor }]}>{collab.goal}</Text>
            </>
          ) : null}
          {dates ? (
            <>
              <Text style={[styles.fieldLabel, { color: secondary }]}>{t('collabRequestDetail.preferredDates')}</Text>
              <Text style={[styles.fieldValue, { color: textColor }]}>{dates}</Text>
            </>
          ) : null}
          {collab.requested_nights ? (
            <>
              <Text style={[styles.fieldLabel, { color: secondary }]}>{texts.nights}</Text>
              <Text style={[styles.fieldValue, { color: textColor }]}>{collab.requested_nights}</Text>
            </>
          ) : null}
          {collab.offer_covers_travel_costs ? (
            <Text style={[styles.fieldValue, { color: textColor }]}>✓ {texts.travelCovered}</Text>
          ) : null}
          {collab.message ? (
            <>
              <Text style={[styles.fieldLabel, { color: secondary }]}>{texts.message}</Text>
              <Text style={[styles.fieldValue, { color: textColor }]}>{collab.message}</Text>
            </>
          ) : null}
        </View>

        {websiteBox}
      </ScrollView>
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
  headerTitle: { ...theme.typography.headline, fontWeight: '700', flex: 1 },
  headerRight: { width: 24 },
  scroll: { flex: 1 },
  content: { padding: theme.spacing.screenPadding, paddingBottom: theme.spacing['3xl'] },
  emptyText: { ...theme.typography.body, marginBottom: theme.spacing.lg },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.lg,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  summaryInfo: { flex: 1 },
  summaryName: { ...theme.typography.title3, fontWeight: '600' },
  summaryRole: { ...theme.typography.caption1, marginTop: 2 },
  card: {
    padding: theme.spacing.lg,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.lg,
  },
  sectionLabel: { ...theme.typography.subheadline, fontWeight: '600', marginBottom: theme.spacing.sm },
  fieldLabel: { ...theme.typography.caption1, marginTop: theme.spacing.sm },
  fieldValue: { ...theme.typography.body, marginTop: 2 },
  hint: { ...theme.typography.caption1, marginBottom: theme.spacing.md },
  websiteButton: { marginTop: theme.spacing.xs },
  hostActionRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: theme.spacing.lg,
    marginBottom: theme.spacing.xl,
  },
  hostActBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
