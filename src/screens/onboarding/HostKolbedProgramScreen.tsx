/**
 * Host KOL&BED Program Screen
 * Ottava fase onboarding host: adesione programma KOL&BED, notti minime, tipo programma (100%, Pulizie, Visibilità).
 * SOLO UI: kolbed_program / paid_collab_*_budget non esistono su `properties` in produzione
 * (sul sito le preferenze KOL&BED vanno in host_kol_bed_preferences, senza API Bearer per ora).
 * Le scelte restano nel PropertyOnboardingContext e non vengono salvate sul server.
 *
 * Testi del programma ricavi (P11 PR-2, wording di P10): la descrizione "Pulizie" e la nota sulle
 * commissioni vengono da i18n/revenue/onboarding.ts (kolbedProgramCleaningDesc,
 * kolbedCommissionNote): collaborazioni gratuite per l'host, 5% sulle prenotazioni pagate tramite
 * Nomadiqe ridotto dai punti host, quota e cauzione del creator dalla data del preavviso.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { useRevenueT } from '../../i18n/revenue';
import { usePropertyOnboarding, type KolbedProgram } from '../../contexts/PropertyOnboardingContext';
import { theme } from '../../theme';
import type { OnboardingScreenProps } from '../../types/navigation';

type KolbedProgramType = KolbedProgram;

const MIN_NIGHTS_OPTIONS = [7, 14, 21, 28, 35];

export default function HostKolbedProgramScreen({
  navigation,
}: OnboardingScreenProps<'HostKolbedProgram'>) {
  const { isDark } = useTheme();
  const { t } = useI18n();
  const rt = useRevenueT();
  const { state, setKolbedProgram, setPaidCollabBudget } = usePropertyOnboarding();
  const [minNights, setMinNights] = useState(7);
  const [program, setProgram] = useState<KolbedProgramType | null>(state.kolbedProgram);
  const [paidMin, setPaidMin] = useState(state.paidCollabMin != null ? String(state.paidCollabMin) : '');
  const [paidMax, setPaidMax] = useState(state.paidCollabMax != null ? String(state.paidCollabMax) : '');

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';

  const canContinue =
    program !== null &&
    (program !== 'paid_collab' ||
      (paidMin !== '' && paidMax !== '' && parseFloat(paidMin) <= parseFloat(paidMax)));

  const handleContinue = () => {
    if (!canContinue) return;
    // Solo stato locale (nessuna colonna in produzione); le notti minime non sono salvate
    setKolbedProgram(program);
    setPaidCollabBudget(
      program === 'paid_collab' && paidMin ? parseFloat(paidMin) : null,
      program === 'paid_collab' && paidMax ? parseFloat(paidMax) : null
    );
    navigation.navigate('HostBasePrice');
  };

  const cardStyle = (value: KolbedProgramType) => ({
    backgroundColor: program === value ? cardBg : 'transparent',
    borderWidth: 2,
    borderColor:
      program === value
        ? theme.colors.primary.blue
        : isDark
          ? 'rgba(255,255,255,0.2)'
          : 'rgba(0,0,0,0.1)',
  });

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <TouchableOpacity style={styles.backRow} onPress={() => navigation.goBack()}>
        <Ionicons name="arrow-back" size={24} color={textColor} />
      </TouchableOpacity>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.stepTitle, { color: textColor }]}>
          {t('propertyOnboarding.kolbedAdhesionTitle')}
        </Text>
        <Text style={[styles.stepSubtitle, { color: secondary }]}>
          {t('propertyOnboarding.kolbedAdhesionSubtitle')}
        </Text>

        <Text style={[styles.sectionLabel, { color: textColor }]}>
          {t('propertyOnboarding.kolbedMinNightsLabel')}
        </Text>
        <View style={styles.nightsRow}>
          {MIN_NIGHTS_OPTIONS.map((n) => (
            <TouchableOpacity
              key={n}
              style={[
                styles.nightChip,
                {
                  backgroundColor: minNights === n ? theme.colors.primary.blue : cardBg,
                  borderColor: minNights === n ? theme.colors.primary.blue : 'transparent',
                },
              ]}
              onPress={() => setMinNights(n)}
            >
              <Text
                style={[
                  styles.nightChipText,
                  { color: minNights === n ? '#fff' : textColor },
                ]}
              >
                {n}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* 100% - Consigliato */}
        <TouchableOpacity
          style={[styles.programCard, cardStyle('kolbed_100')]}
          onPress={() => setProgram('kolbed_100')}
        >
          <View style={styles.programCardContent}>
            <View style={styles.recommendedBadge}>
              <Text style={styles.recommendedText}>
                {t('propertyOnboarding.kolbedRecommendedBadge')}
              </Text>
            </View>
            <Text style={[styles.programTitle, { color: textColor }]}>
              {t('propertyOnboarding.kolbedProgram100Title')}
            </Text>
            <Text style={[styles.programDesc, { color: secondary }]}>
              {t('propertyOnboarding.kolbedProgram100Desc')}
            </Text>
          </View>
          <Ionicons name="ribbon" size={28} color={theme.colors.primary.blue} />
        </TouchableOpacity>

        {/* Pulizie */}
        <TouchableOpacity
          style={[styles.programCard, cardStyle('gigo_50')]}
          onPress={() => setProgram('gigo_50')}
        >
          <View style={styles.programCardContent}>
            <Text style={[styles.programTitle, { color: textColor }]}>
              {t('propertyOnboarding.kolbedProgramCleaningTitle')}
            </Text>
            <Text style={[styles.programDesc, { color: secondary }]}>
              {rt('onboarding.kolbedProgramCleaningDesc')}
            </Text>
          </View>
          <Ionicons name="sparkles" size={28} color={theme.colors.primary.blue} />
        </TouchableOpacity>

        {/* Visibilità - Consigliato */}
        <TouchableOpacity
          style={[styles.programCard, cardStyle('paid_collab')]}
          onPress={() => setProgram('paid_collab')}
        >
          <View style={styles.programCardContent}>
            <View style={styles.recommendedBadge}>
              <Text style={styles.recommendedText}>
                {t('propertyOnboarding.kolbedRecommendedBadge')}
              </Text>
            </View>
            <Text style={[styles.programTitle, { color: textColor }]}>
              {t('propertyOnboarding.kolbedProgramVisibilityTitle')}
            </Text>
            <Text style={[styles.programDesc, { color: secondary }]}>
              {t('propertyOnboarding.kolbedProgramVisibilityDesc')}
            </Text>
            {program === 'paid_collab' && (
              <View style={styles.budgetRow}>
                <TextInput
                  style={[styles.budgetInput, { backgroundColor: cardBg, color: textColor }]}
                  placeholder="Min €"
                  placeholderTextColor={secondary}
                  value={paidMin}
                  onChangeText={setPaidMin}
                  keyboardType="decimal-pad"
                />
                <Text style={[styles.budgetSep, { color: secondary }]}>–</Text>
                <TextInput
                  style={[styles.budgetInput, { backgroundColor: cardBg, color: textColor }]}
                  placeholder="Max €"
                  placeholderTextColor={secondary}
                  value={paidMax}
                  onChangeText={setPaidMax}
                  keyboardType="decimal-pad"
                />
              </View>
            )}
          </View>
          <Ionicons name="eye" size={28} color={theme.colors.primary.blue} />
        </TouchableOpacity>

        {/* Commissioni e quote del programma ricavi (wording P10) */}
        <View
          style={[
            styles.commissionNote,
            { backgroundColor: `${theme.colors.primary.blue}14`, borderColor: `${theme.colors.primary.blue}44` },
          ]}
          accessibilityRole="text"
        >
          <Ionicons
            name="information-circle-outline"
            size={18}
            color={theme.colors.primary.blue}
            style={styles.commissionIcon}
          />
          <Text style={[styles.commissionText, { color: textColor }]}>{rt('onboarding.kolbedCommissionNote')}</Text>
        </View>

        <Button
          onPress={handleContinue}
          size="lg"
          style={styles.button}
          disabled={!canContinue}
        >
          {t('onboarding.continue')}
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
  scroll: { flex: 1 },
  scrollContent: {
    padding: theme.spacing.screenPadding,
    paddingBottom: theme.spacing['3xl'],
  },
  stepTitle: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
    marginBottom: theme.spacing.sm,
  },
  stepSubtitle: { ...theme.typography.body, marginBottom: theme.spacing.lg },
  sectionLabel: {
    ...theme.typography.headline,
    fontWeight: '600',
    marginBottom: theme.spacing.sm,
  },
  nightsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: theme.spacing.xl },
  nightChip: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
    borderWidth: 2,
  },
  nightChipText: { ...theme.typography.headline, fontWeight: '600' },
  programCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: theme.spacing.lg,
    borderRadius: 12,
    marginBottom: theme.spacing.md,
  },
  programCardContent: { flex: 1 },
  programTitle: { ...theme.typography.headline, fontWeight: '600', marginBottom: 6 },
  programDesc: { ...theme.typography.subheadline },
  recommendedBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#34C759',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 6,
  },
  recommendedText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  budgetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    gap: 8,
  },
  budgetInput: {
    flex: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...theme.typography.body,
  },
  budgetSep: { ...theme.typography.body },
  commissionNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 12,
    padding: theme.spacing.md,
    marginTop: theme.spacing.sm,
  },
  commissionIcon: { marginRight: theme.spacing.sm, marginTop: 1 },
  commissionText: { ...theme.typography.footnote, flex: 1 },
  button: { marginTop: theme.spacing['2xl'] },
});
