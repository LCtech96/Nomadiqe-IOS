/**
 * Jolly Onboarding Screen (SPEC §10 n. 33, 34): passo jolly dopo ProfileCompletion.
 *
 *  1. Primo servizio: "Crea il servizio" apre JollyServiceForm (schermata del pacchetto jolly,
 *     montata anche nello stack dell'onboarding). POST /api/jolly/create-service accetta il jolly
 *     finché jolly_approval_status è vuoto, cioè prima dell'invio. I servizi creati si rileggono
 *     da GET /api/jolly/services al ritorno sulla schermata (e tirando giù).
 *  2. "Invia per l'approvazione" → POST /api/onboarding/jolly/submit (OnboardingService.submitJolly):
 *     il server chiude l'onboarding, mette jolly_approval_status = 'pending' e invia il riepilogo.
 *     409 missing ['first_service'] → serve almeno un servizio (impostazione
 *     onboarding.jolly_requires_first_service).
 *  3. refreshProfile(): RootNavigator apre l'app, dove il Profilo mostra il banner "in attesa di
 *     approvazione" (AccountStatusBanner) e la voce Dashboard jolly.
 */

import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, Alert, ScrollView, RefreshControl, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { Button } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useRevenueT } from '../../i18n/revenue';
import { theme } from '../../theme';
import { OnboardingService, getApiErrorCode, getApiErrorMissing } from '../../services/onboarding.service';
import { JollyServicesService, type JollyServiceRow } from '../../services/jollyServices.service';
import type { OnboardingStackParamList, ProfileStackParamList } from '../../types/navigation';

type JollyStepRoutes = OnboardingStackParamList & Pick<ProfileStackParamList, 'JollyServiceForm'>;

export default function JollyOnboardingScreen({
  navigation,
}: NativeStackScreenProps<JollyStepRoutes, 'JollyOnboarding'>) {
  const { refreshProfile } = useAuth();
  const { isDark } = useTheme();
  const t = useRevenueT();

  const [services, setServices] = useState<JollyServiceRow[]>([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const backgroundColor = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondaryColor = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)';

  const loadServices = useCallback(async () => {
    try {
      const list = await JollyServicesService.listMyServices();
      setServices(list.services);
      setLoadError(false);
    } catch (err) {
      console.warn('[jolly-onboarding] servizi non letti:', (err as Error)?.message);
      setLoadError(true);
    } finally {
      setLoadingServices(false);
    }
  }, []);

  // Al primo ingresso e al ritorno da JollyServiceForm
  useFocusEffect(
    useCallback(() => {
      void loadServices();
    }, [loadServices])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadServices();
    setRefreshing(false);
  };

  const openServiceForm = () => navigation.navigate('JollyServiceForm');

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await OnboardingService.submitJolly();
      Alert.alert(t('onboarding.jollyStepSubmittedTitle'), t('onboarding.jollyStepSubmittedBody'));
      // onboarding_completed = true sul server → RootNavigator passa all'app (banner di attesa)
      await refreshProfile();
    } catch (error: unknown) {
      if (getApiErrorCode(error) === 'conflict' && getApiErrorMissing(error).includes('first_service')) {
        Alert.alert(t('onboarding.jollyStepTitle'), t('onboarding.jollyStepServiceRequired'), [
          { text: t('onboarding.exitCancel'), style: 'cancel' },
          { text: t('onboarding.jollyStepCreateService'), onPress: openServiceForm },
        ]);
        return;
      }
      const msg = error instanceof Error && error.message ? error.message : t('onboarding.jollyStepSubmitError');
      Alert.alert(t('onboarding.jollyStepTitle'), msg);
    } finally {
      setSubmitting(false);
    }
  };

  const hasServices = services.length > 0;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor }]}>
      <TouchableOpacity
        style={styles.backRow}
        onPress={() => {
          if (navigation.canGoBack()) navigation.goBack();
        }}
        accessibilityRole="button"
      >
        <Ionicons name="arrow-back" size={24} color={textColor} />
      </TouchableOpacity>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.header}>
          <Text style={styles.emoji}>💼</Text>
          <Text style={[styles.title, { color: textColor }]}>{t('onboarding.jollyStepTitle')}</Text>
          <Text style={[styles.subtitle, { color: secondaryColor }]}>{t('onboarding.jollyStepBody')}</Text>
        </View>

        <View style={[styles.servicesBox, { backgroundColor: cardBg }]}>
          <Text style={[styles.servicesTitle, { color: textColor }]}>
            {t('onboarding.jollyStepServicesCount', { count: services.length })}
          </Text>
          {loadingServices ? null : loadError ? (
            <Text style={[styles.servicesHint, { color: theme.colors.error }]}>{t('onboarding.jollyStepLoadError')}</Text>
          ) : hasServices ? (
            services.map((s) => (
              <View key={s.id} style={styles.serviceRow}>
                <Ionicons name="checkmark-circle" size={18} color={theme.colors.success} />
                <Text style={[styles.serviceName, { color: textColor }]} numberOfLines={1}>
                  {s.title}
                </Text>
              </View>
            ))
          ) : (
            <Text style={[styles.servicesHint, { color: secondaryColor }]}>{t('onboarding.jollyStepNoServices')}</Text>
          )}
          <Button
            variant={hasServices ? 'outline' : 'primary'}
            onPress={openServiceForm}
            disabled={submitting}
            style={styles.serviceButton}
          >
            {hasServices ? t('onboarding.jollyStepAddAnother') : t('onboarding.jollyStepCreateService')}
          </Button>
        </View>

        {/* Il server decide se serve un servizio (409 first_service → avviso con "Crea il servizio") */}
        <Button
          onPress={handleSubmit}
          loading={submitting}
          disabled={submitting}
          size="lg"
          style={styles.button}
        >
          {t('onboarding.jollyStepSubmit')}
        </Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
  },
  scrollContent: {
    padding: theme.spacing.screenPadding,
    paddingBottom: theme.spacing['3xl'],
  },
  header: {
    alignItems: 'center',
    marginBottom: theme.spacing.xl,
  },
  emoji: {
    fontSize: 72,
    marginBottom: theme.spacing.lg,
  },
  title: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
    marginBottom: theme.spacing.sm,
    textAlign: 'center',
  },
  subtitle: {
    ...theme.typography.body,
    textAlign: 'center',
    paddingHorizontal: theme.spacing.md,
  },
  servicesBox: {
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.xl,
  },
  servicesTitle: { ...theme.typography.headline, fontWeight: '700' },
  servicesHint: { ...theme.typography.subheadline },
  serviceRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  serviceName: { ...theme.typography.subheadline, flex: 1 },
  serviceButton: { marginTop: theme.spacing.sm },
  button: {
    marginBottom: theme.spacing.md,
  },
});
