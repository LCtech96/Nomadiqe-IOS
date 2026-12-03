/**
 * Revisione host (SPEC §10 n. 16, 17): ultima schermata dell'onboarding host.
 *
 * Due modalità:
 *  - "da completare": host con la struttura già creata ma onboarding non chiuso (es. vecchi host
 *    fermi a onboarding_step 6, o rientrati dopo aver chiuso l'app). Mostra i tre documenti da
 *    accettare (Termini, Privacy, Condizioni host) e chiama POST /api/onboarding/host/complete
 *    (OnboardingService.completeHost, acceptTerms: true): il server registra le accettazioni,
 *    il modello di pagamento e invia il riepilogo, poi apre la richiesta di revisione.
 *  - "inviata": esito di /complete (in_review | active): cosa succede ora (dashboard e calendario
 *    all'approvazione) e "Vai all'app" → refreshProfile(): RootNavigator passa all'app, dove il
 *    Profilo mostra AccountStatusBanner finché l'admin non attiva l'account.
 *
 * La rotta 'HostInReview' è dichiarata qui (HostInReviewRouteParams) e unita alla param list
 * dell'onboarding in navigation/OnboardingStack.tsx. HostLegalChecklist è riusata da
 * HostOnboardingScreen.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { Button } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { clearPersistedPropertyOnboarding, hostOnboardingPersistKey } from '../../contexts/PropertyOnboardingContext';
import { useRevenueT } from '../../i18n/revenue';
import { legalPageUrl } from '../../services/legal.service';
import {
  OnboardingService,
  getApiErrorCode,
  getApiErrorMissing,
  type OnboardingReviewStatus,
} from '../../services/onboarding.service';
import { isOnboardingCompleted } from '../../types/user';
import { theme } from '../../theme';
import type { OnboardingStackParamList } from '../../types/navigation';

/** Parametri della rotta 'HostInReview' (unita a OnboardingStackParamList in OnboardingStack). */
export type HostInReviewRouteParams = {
  HostInReview: { status?: OnboardingReviewStatus } | undefined;
};

export type HostOnboardingRouteParams = OnboardingStackParamList & HostInReviewRouteParams;

type Props = NativeStackScreenProps<HostOnboardingRouteParams, 'HostInReview'>;

// ──────────────────────────────────────────────────────────────────────────
// Documenti da accettare (Termini, Privacy, Condizioni host)
// ──────────────────────────────────────────────────────────────────────────

export type HostLegalState = { terms: boolean; privacy: boolean; hostTerms: boolean };

export const EMPTY_HOST_LEGAL: HostLegalState = { terms: false, privacy: false, hostTerms: false };

export function isHostLegalComplete(state: HostLegalState): boolean {
  return state.terms && state.privacy && state.hostTerms;
}

/**
 * Pagine legali del sito in modalità app (?embed=app, SPEC §0.6/§0.7: niente barra del
 * sito, footer, prezzi o link di accesso). host_terms = Condizioni per gli host.
 */
const LEGAL_ITEMS: { key: keyof HostLegalState; label: 'terms' | 'privacy' | 'hostTerms'; url: string }[] = [
  { key: 'terms', label: 'terms', url: legalPageUrl('terms') },
  { key: 'privacy', label: 'privacy', url: legalPageUrl('privacy') },
  { key: 'hostTerms', label: 'hostTerms', url: legalPageUrl('host_terms') },
];

function openLegal(url: string) {
  WebBrowser.openBrowserAsync(url, {
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
    dismissButtonStyle: 'close',
  }).catch(() => {});
}

export function HostLegalChecklist({
  value,
  onChange,
  showError,
}: {
  value: HostLegalState;
  onChange: (next: HostLegalState) => void;
  /** true → messaggio "accetta tutti i documenti" se manca qualcosa */
  showError?: boolean;
}) {
  const { isDark } = useTheme();
  const t = useRevenueT();
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)';
  const labels = {
    terms: t('onboarding.hostLegalTerms'),
    privacy: t('onboarding.hostLegalPrivacy'),
    hostTerms: t('onboarding.hostLegalHostTerms'),
  };

  return (
    <View style={[legalStyles.box, { backgroundColor: cardBg }]}>
      <Text style={[legalStyles.title, { color: textColor }]}>{t('onboarding.hostLegalTitle')}</Text>
      {LEGAL_ITEMS.map((item) => {
        const checked = value[item.key];
        return (
          <View key={item.key} style={legalStyles.row}>
            <TouchableOpacity
              style={legalStyles.checkTouch}
              onPress={() => onChange({ ...value, [item.key]: !checked })}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              accessibilityLabel={labels[item.label]}
              activeOpacity={0.7}
            >
              <View
                style={[
                  legalStyles.checkbox,
                  {
                    borderColor: checked ? theme.colors.primary.blue : showError ? theme.colors.error : secondary,
                    backgroundColor: checked ? theme.colors.primary.blue : 'transparent',
                  },
                ]}
              >
                {checked ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
              </View>
              <Text style={[legalStyles.label, { color: textColor }]}>{labels[item.label]}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => openLegal(item.url)} hitSlop={8} accessibilityRole="link">
              <Text style={[legalStyles.read, { color: theme.colors.primary.blue }]}>{t('onboarding.hostLegalRead')}</Text>
            </TouchableOpacity>
          </View>
        );
      })}
      {showError && !isHostLegalComplete(value) ? (
        <Text style={legalStyles.error}>{t('onboarding.hostLegalRequired')}</Text>
      ) : null}
    </View>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Schermata
// ──────────────────────────────────────────────────────────────────────────

export default function HostInReviewScreen({ navigation, route }: Props) {
  const { user, profile, refreshProfile } = useAuth();
  const { isDark } = useTheme();
  const t = useRevenueT();

  const routeStatus = route.params?.status;
  const [submittedStatus, setSubmittedStatus] = useState<OnboardingReviewStatus | null>(routeStatus ?? null);
  const [legal, setLegal] = useState<HostLegalState>(EMPTY_HOST_LEGAL);
  const [showLegalError, setShowLegalError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)';

  // Esito noto (appena inviato) oppure onboarding già chiuso sul server
  const status: OnboardingReviewStatus | null =
    submittedStatus ?? (isOnboardingCompleted(profile) ? (profile?.dashboard_enabled ? 'active' : 'in_review') : null);

  const goToApp = async () => {
    if (leaving) return;
    setLeaving(true);
    if (user?.id) await clearPersistedPropertyOnboarding(hostOnboardingPersistKey(user.id));
    // Profilo con onboarding completato → RootNavigator monta l'app (Profilo con il banner di stato)
    const fresh = await refreshProfile().catch(() => null);
    if (!fresh) setLeaving(false);
  };

  const submit = async () => {
    if (submitting) return;
    if (!isHostLegalComplete(legal)) {
      setShowLegalError(true);
      return;
    }
    setSubmitting(true);
    try {
      const res = await OnboardingService.completeHost({ acceptTerms: true });
      if (user?.id) void clearPersistedPropertyOnboarding(hostOnboardingPersistKey(user.id));
      setSubmittedStatus(res.status);
    } catch (err) {
      if (getApiErrorCode(err) === 'conflict' && getApiErrorMissing(err).includes('property')) {
        Alert.alert(t('onboarding.hostFinishTitle'), t('onboarding.hostPropertyMissing'), [
          { text: t('onboarding.hostAddProperty'), onPress: () => navigation.navigate('HostPropertyTypeSelection') },
        ]);
      } else {
        const msg = err instanceof Error && err.message ? err.message : t('onboarding.hostCompleteError');
        Alert.alert(t('onboarding.hostFinishTitle'), msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!status) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: bg }]}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.iconCircle}>
            <Ionicons name="document-text-outline" size={36} color={theme.colors.primary.blue} />
          </View>
          <Text style={[styles.title, { color: textColor }]}>{t('onboarding.hostFinishTitle')}</Text>
          <Text style={[styles.body, { color: secondary }]}>{t('onboarding.hostFinishBody')}</Text>
          <HostLegalChecklist
            value={legal}
            onChange={(next) => {
              setLegal(next);
              if (showLegalError && isHostLegalComplete(next)) setShowLegalError(false);
            }}
            showError={showLegalError}
          />
        </ScrollView>
        <View style={styles.footer}>
          <Button onPress={submit} loading={submitting} disabled={submitting} size="lg" style={styles.cta}>
            {t('onboarding.hostSubmitForReview')}
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  const active = status === 'active';
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.iconCircle, active ? styles.iconCircleActive : null]}>
          <Ionicons
            name={active ? 'checkmark-circle-outline' : 'time-outline'}
            size={40}
            color={active ? theme.colors.success : theme.colors.primary.blue}
          />
        </View>
        <Text style={[styles.title, { color: textColor }]}>
          {active ? t('onboarding.hostActiveTitle') : t('onboarding.hostInReviewTitle')}
        </Text>
        <Text style={[styles.body, { color: secondary }]}>
          {active ? t('onboarding.hostActiveBody') : t('onboarding.hostInReviewBody')}
        </Text>
        {!active ? (
          <View style={[styles.nextBox, { backgroundColor: cardBg }]}>
            <Text style={[styles.nextTitle, { color: textColor }]}>{t('onboarding.hostInReviewNextTitle')}</Text>
            {(['onboarding.hostInReviewNext1', 'onboarding.hostInReviewNext2', 'onboarding.hostInReviewNext3'] as const).map(
              (key, index) => (
                <View key={key} style={styles.nextRow}>
                  <Text style={[styles.nextIndex, { color: theme.colors.primary.blue }]}>{index + 1}</Text>
                  <Text style={[styles.nextText, { color: textColor }]}>{t(key)}</Text>
                </View>
              )
            )}
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        <Button onPress={goToApp} loading={leaving} disabled={leaving} size="lg" style={styles.cta}>
          {t('onboarding.goToApp')}
        </Button>
      </View>
    </SafeAreaView>
  );
}

const legalStyles = StyleSheet.create({
  box: {
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.md,
    gap: theme.spacing.md,
    marginTop: theme.spacing.md,
  },
  title: { ...theme.typography.headline, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  checkTouch: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  label: { ...theme.typography.subheadline, flex: 1 },
  read: { ...theme.typography.subheadline, fontWeight: '600' },
  error: { ...theme.typography.footnote, color: theme.colors.error },
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: theme.spacing.screenPadding,
    // spazio per il menu "…" in alto a destra (OnboardingExitMenu)
    paddingTop: theme.spacing['3xl'],
    paddingBottom: 120,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,122,255,0.1)',
    marginBottom: theme.spacing.lg,
  },
  iconCircleActive: { backgroundColor: 'rgba(52,199,89,0.12)' },
  title: { ...theme.typography.title1, fontWeight: '700', textAlign: 'center', marginBottom: theme.spacing.sm },
  body: { ...theme.typography.body, textAlign: 'center', marginBottom: theme.spacing.lg },
  nextBox: { borderRadius: theme.borderRadius.xl, padding: theme.spacing.md, gap: theme.spacing.sm },
  nextTitle: { ...theme.typography.headline, fontWeight: '700', marginBottom: theme.spacing.xs },
  nextRow: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
  nextIndex: { ...theme.typography.subheadline, fontWeight: '700', width: 18 },
  nextText: { ...theme.typography.subheadline, flex: 1 },
  footer: { padding: theme.spacing.screenPadding },
  cta: { width: '100%' },
});
