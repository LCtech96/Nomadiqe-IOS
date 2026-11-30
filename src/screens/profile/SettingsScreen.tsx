/**
 * Settings Screen
 * Menu impostazioni: assistenza (email + FAQ sul sito), tema.
 *
 * Fase 1 (backend di produzione): tolti i ticket di assistenza in-app (support_tickets*)
 * e "Invita host / Invita creator" (invitations): tabelle che in produzione non esistono.
 * L'assistenza è un contatto testuale aperto con Linking (mail / browser).
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { theme } from '../../theme';
import { config } from '../../constants/config';
import type { ProfileScreenProps } from '../../types/navigation';

/** Indirizzo di assistenza pubblicato sul sito (pagine legali di www.nomadiqe.com). */
const SUPPORT_EMAIL = 'support@nomadiqe.com';
/** Pagina pubblica del sito con le domande frequenti. */
const SUPPORT_FAQ_URL = `${config.website.baseUrl}/faq`;

/** Testi dell'assistenza (it/en: le chiavi i18n non coprono ancora questi casi) */
const SUPPORT_TEXTS = {
  it: {
    hint: "Per problemi con account, prenotazioni o app scrivici: ti rispondiamo via email.",
    emailLabel: 'Email',
    faqLabel: 'Domande frequenti',
    openError: 'Impossibile aprire il link. Scrivici a',
  },
  en: {
    hint: 'For account, booking or app issues write to us: we will reply by email.',
    emailLabel: 'Email',
    faqLabel: 'FAQ',
    openError: 'Unable to open the link. Write to us at',
  },
} as const;

/** URL leggibile per il testo del link (senza protocollo). */
function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

export default function SettingsScreen({ navigation }: ProfileScreenProps<'Settings'>) {
  const { isDark, setTheme } = useTheme();
  const { t, locale } = useI18n();
  const supportTexts = locale === 'it' ? SUPPORT_TEXTS.it : SUPPORT_TEXTS.en;

  const backgroundColor = isDark
    ? theme.colors.dark.background
    : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondaryColor = isDark
    ? theme.colors.dark.secondaryLabel
    : theme.colors.light.secondaryLabel;

  const openSupportLink = (url: string) => {
    Linking.openURL(url).catch(() => {
      Alert.alert(t('common.error'), `${supportTexts.openError} ${SUPPORT_EMAIL}`);
    });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor }]} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]}>{t('settings.title')}</Text>
        <View style={styles.headerRight} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {/* Assistenza: contatto testuale (email + FAQ del sito) al posto dei ticket in-app */}
        <View style={styles.supportBlock}>
          <View style={styles.rowLeft}>
            <Ionicons
              name="help-circle-outline"
              size={24}
              color={theme.colors.primary.blue}
            />
            <Text style={[styles.rowText, { color: textColor }]}>
              {t('settings.requestSupport')}
            </Text>
          </View>
          <Text style={[styles.supportHint, { color: secondaryColor }]}>{supportTexts.hint}</Text>
          <Text style={[styles.supportLine, { color: secondaryColor }]}>
            {supportTexts.emailLabel}:{' '}
            <Text
              style={styles.supportLink}
              onPress={() => openSupportLink(`mailto:${SUPPORT_EMAIL}`)}
              accessibilityRole="link"
            >
              {SUPPORT_EMAIL}
            </Text>
          </Text>
          <Text style={[styles.supportLine, { color: secondaryColor }]}>
            {supportTexts.faqLabel}:{' '}
            <Text
              style={styles.supportLink}
              onPress={() => openSupportLink(SUPPORT_FAQ_URL)}
              accessibilityRole="link"
            >
              {displayUrl(SUPPORT_FAQ_URL)}
            </Text>
          </Text>
        </View>

        <TouchableOpacity
          style={styles.row}
          onPress={() => setTheme(isDark ? 'light' : 'dark')}
        >
          <Ionicons
            name={isDark ? 'sunny' : 'moon'}
            size={24}
            color={theme.colors.primary.blue}
          />
          <Text style={[styles.rowText, { color: textColor }]}>
            {isDark ? t('common.themeLight') : t('common.themeDark')}
          </Text>
          <Ionicons name="chevron-forward" size={20} color={secondaryColor} />
        </TouchableOpacity>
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
  content: { paddingHorizontal: theme.spacing.screenPadding },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: theme.spacing.md },
  rowText: { ...theme.typography.body, flex: 1, fontWeight: '500' },
  supportBlock: {
    paddingVertical: theme.spacing.lg,
    gap: theme.spacing.sm,
  },
  supportHint: { ...theme.typography.footnote },
  supportLine: { ...theme.typography.subheadline },
  supportLink: { color: theme.colors.primary.blue, fontWeight: '600' },
});
