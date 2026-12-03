/**
 * Terms Acceptance Screen
 * Accettazione una tantum di Termini di servizio, Informativa privacy e Regole della
 * community (App Store 1.2: termini che escludono i contenuti abusivi, tolleranza zero).
 *
 * Mostrata a schermo intero da RootNavigator dopo il login, a profilo pronto, a ogni
 * account che non l'ha ancora accettata nell'app: account già esistenti e account demo
 * della revisione compresi (la casella di SignUpScreen precede la creazione dell'account
 * e non è legata a un id utente). Fuori dal NavigationContainer: nessuna navigazione.
 *
 * L'accettazione è salvata per id utente + versione (TERMS_ACCEPTANCE_VERSION in
 * services/account.service.ts → useTermsAcceptance). Se il salvataggio fallisce l'utente
 * entra comunque: errore solo nei log.
 * In più viene registrata sul sito (services/legal.service.ts → POST /api/legal/accept, versione
 * decisa dal server) per terms, privacy e community_rules: in background, senza attese né
 * blocchi; un errore finisce solo nei log.
 *
 * Link: stesse pagine del sito delle Impostazioni (LEGAL_URLS), aperte nel browser in-app in
 * modalità app (?embed=app: niente barra del sito, prezzi o link di accesso, SPEC §0.6).
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';

import { Button } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../services/supabase';
import { LEGAL_URLS } from '../../services/account.service';
import { acceptDocuments, withEmbedParam, type LegalDocumentType } from '../../services/legal.service';
import { theme } from '../../theme';
import { useAuthTexts, type AuthTextKey } from './authTexts';
import { useAuthColors } from './AuthShared';

/** Testi propri della schermata (it/en come le altre schermate di stato). */
const TERMS_SCREEN_TEXTS = {
  it: {
    title: 'Prima di continuare',
    intro:
      'Per usare Nomadiqe leggi e accetta i Termini di servizio, l\'Informativa privacy e le Regole della community. Te lo chiediamo una sola volta.',
    documents: 'Documenti',
    safety:
      'Puoi segnalare contenuti e utenti inappropriati e bloccare gli utenti che non vuoi più vedere.',
    accept: 'Accetto',
    decline: 'Non accetto, esci',
    declineTitle: 'Uscire da Nomadiqe?',
    declineBody:
      'Senza accettare Termini, Informativa privacy e Regole della community non puoi usare l\'app. Potrai accettarli al prossimo accesso.',
    declineConfirm: 'Esci',
    cancel: 'Annulla',
    openError: 'Impossibile aprire il link.',
  },
  en: {
    title: 'Before you continue',
    intro:
      'To use Nomadiqe, read and accept the Terms of Service, the Privacy Policy and the Community Rules. We only ask you once.',
    documents: 'Documents',
    safety: 'You can report inappropriate content and users and block users you no longer want to see.',
    accept: 'I accept',
    decline: 'I do not accept, sign out',
    declineTitle: 'Sign out of Nomadiqe?',
    declineBody:
      'Without accepting the Terms, Privacy Policy and Community Rules you cannot use the app. You can accept them the next time you sign in.',
    declineConfirm: 'Sign out',
    cancel: 'Cancel',
    openError: 'Could not open the link.',
  },
} as const;

/** Segnaposto di 'auth.terms.accept' → pagina legale (come SignUpScreen). */
const INLINE_LINKS: Record<string, { label: AuthTextKey; url: string }> = {
  '[terms]': { label: 'auth.waitlist.legalTerms', url: LEGAL_URLS.terms },
  '[privacy]': { label: 'auth.waitlist.legalPrivacy', url: LEGAL_URLS.privacy },
  '[rules]': { label: 'auth.terms.communityRules', url: LEGAL_URLS.communityRules },
};

/** Righe dei documenti in evidenza sopra la casella. */
const DOCUMENT_ROWS: { label: AuthTextKey; url: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { label: 'auth.waitlist.legalTerms', url: LEGAL_URLS.terms, icon: 'document-text-outline' },
  { label: 'auth.waitlist.legalPrivacy', url: LEGAL_URLS.privacy, icon: 'lock-closed-outline' },
  { label: 'auth.terms.communityRules', url: LEGAL_URLS.communityRules, icon: 'people-outline' },
];

/** Documenti accettati con questa schermata, registrati anche sul sito (legal_acceptances). */
const ACCEPTED_DOCUMENTS: readonly LegalDocumentType[] = ['terms', 'privacy', 'community_rules'];

/** Registrazione sul sito in background: non blocca mai l'ingresso nell'app. */
function recordAcceptanceOnServer(): void {
  acceptDocuments(ACCEPTED_DOCUMENTS).catch((err: unknown) => {
    console.warn('[terms] registrazione accettazione sul sito non riuscita:', (err as Error)?.message ?? err);
  });
}

export interface TermsAcceptanceScreenProps {
  /** Salva l'accettazione e sblocca l'app (non deve lanciare: useTermsAcceptance().accept) */
  onAccept: () => Promise<void> | void;
}

export default function TermsAcceptanceScreen({ onAccept }: TermsAcceptanceScreenProps) {
  const { tx, locale } = useAuthTexts();
  const texts = locale === 'it' ? TERMS_SCREEN_TEXTS.it : TERMS_SCREEN_TEXTS.en;
  const colors = useAuthColors();
  const { signOut } = useAuth();

  const [checked, setChecked] = useState(false);
  const [showError, setShowError] = useState(false);
  const [saving, setSaving] = useState(false);

  const openLegal = async (url: string) => {
    const target = withEmbedParam(url);
    try {
      await WebBrowser.openBrowserAsync(target);
    } catch (_) {
      Linking.openURL(target).catch(() => Alert.alert(texts.openError));
    }
  };

  const toggle = () => {
    if (saving) return;
    setChecked((v) => !v);
    setShowError(false);
  };

  const handleAccept = async () => {
    if (saving) return;
    if (!checked) {
      setShowError(true);
      return;
    }
    setSaving(true);
    recordAcceptanceOnServer();
    try {
      await onAccept();
    } catch (err) {
      // onAccept non dovrebbe lanciare: in ogni caso l'utente non resta bloccato qui
      console.warn('[terms] accettazione: errore inatteso', err);
    } finally {
      setSaving(false);
    }
  };

  /** Logout robusto: se la chiamata al server fallisce cancella comunque la sessione locale */
  const doSignOut = async () => {
    try {
      await signOut();
    } catch (_) {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch (__) {
        // ignore
      }
    }
  };

  const handleDecline = () => {
    if (saving) return;
    Alert.alert(texts.declineTitle, texts.declineBody, [
      { text: texts.cancel, style: 'cancel' },
      { text: texts.declineConfirm, style: 'destructive', onPress: () => void doSignOut() },
    ]);
  };

  const checkboxColor = checked
    ? theme.colors.primary.blue
    : showError
      ? theme.colors.error
      : colors.secondary;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Image source={require('../../../assets/icon.png')} style={styles.logo} resizeMode="contain" />
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {texts.title}
        </Text>
        <Text style={[styles.intro, { color: colors.secondary }]}>{texts.intro}</Text>

        <Text style={[styles.sectionTitle, { color: colors.secondary }]}>{texts.documents.toUpperCase()}</Text>
        <View style={[styles.card, { backgroundColor: colors.card }]}>
          {DOCUMENT_ROWS.map((row, index) => (
            <TouchableOpacity
              key={row.url}
              style={[
                styles.docRow,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
              ]}
              onPress={() => void openLegal(row.url)}
              accessibilityRole="link"
            >
              <Ionicons name={row.icon} size={22} color={theme.colors.primary.blue} />
              <Text style={[styles.docLabel, { color: colors.text }]}>{tx(row.label)}</Text>
              <Ionicons name="open-outline" size={18} color={colors.secondary} />
            </TouchableOpacity>
          ))}
        </View>

        <View style={[styles.notice, { backgroundColor: colors.card }]}>
          <Ionicons name="shield-checkmark-outline" size={22} color={theme.colors.primary.blue} />
          <View style={styles.noticeTextWrap}>
            <Text style={[styles.noticeText, { color: colors.text }]}>{tx('auth.terms.zeroTolerance')}</Text>
            <Text style={[styles.noticeText, styles.noticeSpacing, { color: colors.secondary }]}>
              {texts.safety}
            </Text>
          </View>
        </View>

        <View style={styles.checkRow}>
          <TouchableOpacity
            onPress={toggle}
            hitSlop={8}
            accessibilityRole="checkbox"
            accessibilityState={{ checked, disabled: saving }}
            accessibilityLabel={tx('auth.terms.a11y')}
          >
            <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={26} color={checkboxColor} />
          </TouchableOpacity>
          <Text style={[styles.checkText, { color: colors.text }]} onPress={toggle}>
            {tx('auth.terms.accept')
              .split(/(\[terms\]|\[privacy\]|\[rules\])/)
              .map((part, index) => {
                const link = INLINE_LINKS[part];
                if (!link) return <React.Fragment key={index}>{part}</React.Fragment>;
                return (
                  <Text
                    key={index}
                    style={[styles.inlineLink, { color: theme.colors.primary.blue }]}
                    onPress={() => void openLegal(link.url)}
                    accessibilityRole="link"
                  >
                    {tx(link.label)}
                  </Text>
                );
              })}
          </Text>
        </View>
        {showError ? <Text style={styles.errorText}>{tx('auth.terms.required')}</Text> : null}

        <Button onPress={handleAccept} loading={saving} disabled={saving} style={styles.acceptButton}>
          {texts.accept}
        </Button>
        <Button variant="ghost" onPress={handleDecline} disabled={saving} style={styles.declineButton}>
          {texts.decline}
        </Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing['2xl'],
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  logo: {
    width: 72,
    height: 72,
    alignSelf: 'center',
    marginBottom: theme.spacing.lg,
  },
  title: {
    ...theme.typography.title2,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: theme.spacing.sm,
  },
  intro: {
    ...theme.typography.callout,
    textAlign: 'center',
    marginBottom: theme.spacing.xl,
  },
  sectionTitle: {
    ...theme.typography.footnote,
    fontWeight: '600',
    letterSpacing: 0.5,
    marginBottom: theme.spacing.xs,
    marginLeft: theme.spacing.xs,
  },
  card: {
    borderRadius: theme.borderRadius.card,
    paddingHorizontal: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md,
  },
  docLabel: {
    ...theme.typography.body,
    flex: 1,
    fontWeight: '500',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    marginBottom: theme.spacing.xl,
  },
  noticeTextWrap: { flex: 1 },
  noticeText: { ...theme.typography.footnote },
  noticeSpacing: { marginTop: theme.spacing.sm },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
  },
  checkText: {
    ...theme.typography.subheadline,
    flex: 1,
  },
  inlineLink: { fontWeight: '600' },
  errorText: {
    ...theme.typography.footnote,
    color: theme.colors.error,
    marginTop: theme.spacing.sm,
  },
  acceptButton: { marginTop: theme.spacing.xl },
  declineButton: { marginTop: theme.spacing.sm },
});
