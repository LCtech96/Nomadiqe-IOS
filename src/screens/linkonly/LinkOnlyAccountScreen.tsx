/**
 * Account degli utenti "solo link" (P11 PR-2, SPEC §10 n. 46): chi si è registrato da un link
 * condiviso non ha la tab Profilo né le Impostazioni, ma deve poter vedere le sue prenotazioni,
 * leggere i documenti legali, uscire ed eliminare l'account (App Store 5.1.1(v)).
 *
 *  - Le mie prenotazioni → rotta 'MyBookings' dello stack "solo link";
 *  - Termini, Privacy, Regole della community → browser in-app in modalità app (?embed=app);
 *  - Esci / Elimina account → useAccountExitFlow (stesso flusso del menu dell'onboarding:
 *    controllo dei blocchi, conferma scrivendo ELIMINA, AccountService.deleteMyAccount()).
 */

import React from 'react';
import { Alert, ScrollView, Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';

import { useAuth } from '../../contexts/AuthContext';
import { useRevenueT, type RevenueKey } from '../../i18n/revenue';
import { theme } from '../../theme';
import { Button } from '../../components/ui';
import { useAccountExitFlow } from '../../components/onboarding/OnboardingExitMenu';
import { LEGAL_URLS } from '../../services/account.service';
import { withEmbedParam } from '../../services/legal.service';
import { ScreenHeader, SectionTitle, bookingStyles, useBookingPalette } from '../bookings/bookingUi';
import type { LinkOnlyAppScreenProps } from './linkOnlyShared';

const LEGAL_ROWS: ReadonlyArray<{ key: RevenueKey; url: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { key: 'onboarding.linkOnlyAccountTerms', url: LEGAL_URLS.terms, icon: 'document-text-outline' },
  { key: 'onboarding.linkOnlyAccountPrivacy', url: LEGAL_URLS.privacy, icon: 'shield-checkmark-outline' },
  { key: 'onboarding.linkOnlyAccountCommunity', url: LEGAL_URLS.communityRules, icon: 'people-outline' },
];

export function LinkOnlyAccountScreen({ navigation }: LinkOnlyAppScreenProps<'LinkOnlyAccount'>) {
  const { user, profile } = useAuth();
  const t = useRevenueT();
  const p = useBookingPalette();
  const { signingOut, confirmSignOut, startDelete, deleteModal } = useAccountExitFlow({
    signOutBody: t('onboarding.linkOnlySignOutBody'),
  });

  const displayName = profile?.full_name?.trim() || profile?.username?.trim() || null;
  const email = user?.email ?? null;

  const openLegal = (url: string) => {
    WebBrowser.openBrowserAsync(withEmbedParam(url), {
      presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      dismissButtonStyle: 'close',
    }).catch(() => Alert.alert(t('onboarding.linkOnlyAccountOpenError')));
  };

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('onboarding.linkOnlyAccountTitle')} onBack={goBack} />
      <ScrollView contentContainerStyle={bookingStyles.scroll}>
        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <View style={bookingStyles.cardRow}>
            <Ionicons name="person-circle-outline" size={44} color={p.secondary} />
            <View style={bookingStyles.cardBody}>
              {displayName ? (
                <Text style={[bookingStyles.cardTitle, { color: p.text }]} numberOfLines={1}>
                  {displayName}
                </Text>
              ) : null}
              {email ? (
                <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
                  {email}
                </Text>
              ) : null}
            </View>
          </View>
          <Text style={[styles.intro, { color: p.secondary }]}>{t('onboarding.linkOnlyAccountIntro')}</Text>
        </View>

        <TouchableOpacity
          style={[bookingStyles.card, styles.row, { backgroundColor: p.card }]}
          onPress={() => navigation.navigate('MyBookings')}
          accessibilityRole="button"
          activeOpacity={0.75}
        >
          <Ionicons name="calendar-outline" size={20} color={theme.colors.primary.blue} />
          <Text style={[styles.rowText, { color: p.text }]}>{t('onboarding.linkOnlyMyBookings')}</Text>
          <Ionicons name="chevron-forward" size={18} color={p.secondary} />
        </TouchableOpacity>

        <SectionTitle>{t('onboarding.linkOnlyAccountDocuments')}</SectionTitle>
        <View style={[bookingStyles.card, styles.listCard, { backgroundColor: p.card }]}>
          {LEGAL_ROWS.map((row, index) => (
            <TouchableOpacity
              key={row.key}
              style={[
                styles.row,
                styles.listRow,
                index > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.border } : null,
              ]}
              onPress={() => openLegal(row.url)}
              accessibilityRole="link"
              activeOpacity={0.75}
            >
              <Ionicons name={row.icon} size={20} color={theme.colors.primary.blue} />
              <Text style={[styles.rowText, { color: p.text }]}>{t(row.key)}</Text>
              <Ionicons name="open-outline" size={16} color={p.secondary} />
            </TouchableOpacity>
          ))}
        </View>

        <Button variant="outline" onPress={confirmSignOut} loading={signingOut} disabled={signingOut} style={styles.action}>
          {t('onboarding.exitSignOut')}
        </Button>
        <Button
          variant="ghost"
          onPress={() => void startDelete()}
          disabled={signingOut}
          style={styles.action}
        >
          <Text style={styles.deleteText}>{t('onboarding.exitDeleteAccount')}</Text>
        </Button>
      </ScrollView>
      {deleteModal}
    </SafeAreaView>
  );
}

export default LinkOnlyAccountScreen;

const styles = StyleSheet.create({
  intro: { ...theme.typography.footnote, marginTop: theme.spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  rowText: { ...theme.typography.body, flex: 1 },
  listCard: { paddingVertical: theme.spacing.xs },
  listRow: { paddingVertical: theme.spacing.md },
  action: { marginTop: theme.spacing.md },
  deleteText: { ...theme.typography.body, fontWeight: '600', color: theme.colors.error },
});
