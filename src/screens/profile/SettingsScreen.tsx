/**
 * Settings Screen
 * Menu impostazioni: assistenza (email + FAQ sul sito), tema, privacy e sicurezza
 * (utenti bloccati), note legali e eliminazione dell'account.
 *
 * Fase 1 (backend di produzione): tolti i ticket di assistenza in-app (support_tickets*)
 * e "Invita host / Invita creator" (invitations): tabelle che in produzione non esistono.
 * L'assistenza è un contatto testuale aperto con Linking (mail / browser).
 *
 * Fase 2 (App Store):
 *  - 5.1.1(v) "Elimina account": conferma in due passaggi nell'app (conseguenze → digita
 *    ELIMINA), RPC delete_user_account (services/account.service.ts) e uscita. Con un
 *    abbonamento attivo o Stripe Connect collegato l'eliminazione si blocca con un
 *    messaggio e il link al sito / all'assistenza.
 *  - 1.2 "Utenti bloccati" (BlockedUsers) e link a Termini, Privacy e Regole della community.
 *  - 3.1.1 nessun acquisto né link all'acquisto di piani a pagamento (Account Pro):
 *    qui l'abbonamento compare solo come motivo di blocco dell'eliminazione.
 */

import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Linking,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { useAuth } from '../../contexts/AuthContext';
import { Button, Input } from '../../components/ui';
import { theme } from '../../theme';
import { config } from '../../constants/config';
import {
  ACCOUNT_DELETE_CONFIRM_WORD,
  AccountService,
  getAccountDeletionBlockers,
  type AccountDeletionBlocker,
} from '../../services/account.service';
import type { ProfileScreenProps } from '../../types/navigation';

/** Indirizzo di assistenza pubblicato sul sito (pagine legali di www.nomadiqe.com). */
const SUPPORT_EMAIL = 'support@nomadiqe.com';
/** Pagina pubblica del sito con le domande frequenti. */
const SUPPORT_FAQ_URL = `${config.website.baseUrl}/faq`;

/** Pagine legali del sito (app/legal/* di Nomadiqe-nuovo). */
const LEGAL_URLS = {
  terms: `${config.website.baseUrl}/legal/terms`,
  privacy: `${config.website.baseUrl}/legal/privacy`,
  /** "Codice di Condotta Utenti": regole della community, tolleranza zero (sezione 15) */
  communityRules: `${config.website.baseUrl}/legal/user-conduct`,
  all: `${config.website.baseUrl}/legal`,
} as const;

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

/** Testi delle sezioni Privacy, Note legali e Account (it/en, come SUPPORT_TEXTS). */
const SETTINGS_TEXTS = {
  it: {
    sectionPrivacy: 'Privacy e sicurezza',
    blockedUsers: 'Utenti bloccati',
    sectionLegal: 'Note legali',
    terms: 'Termini di servizio',
    privacy: 'Informativa privacy',
    communityRules: 'Regole della community',
    allLegal: 'Tutte le note legali',
    sectionAccount: 'Account',
    deleteAccount: 'Elimina account',
    deleteAccountHint: 'Elimina definitivamente il tuo account e i dati collegati.',
    checking: 'Verifica dell\'account in corso…',
    checkError:
      'Non riusciamo a verificare il tuo account. Controlla la connessione e riprova.',
    infoTitle: 'Eliminare l\'account?',
    infoIntro: 'L\'eliminazione è definitiva e non può essere annullata. Verranno cancellati:',
    infoItems: [
      'il profilo, la foto e i dati di accesso',
      'post, commenti, like e follower',
      'messaggi e notifiche',
      'strutture pubblicate, collaborazioni e richieste di servizio',
      'le prenotazioni collegate al tuo account, anche quelle future',
      'punti, livelli e badge',
    ],
    infoNote:
      'Se hai soggiorni in programma, pagamenti in corso o collaborazioni attive, scrivi prima all\'assistenza.',
    continue: 'Continua',
    cancel: 'Annulla',
    close: 'Chiudi',
    confirmTitle: 'Conferma eliminazione',
    confirmBody: `Per confermare scrivi ${ACCOUNT_DELETE_CONFIRM_WORD} qui sotto.`,
    confirmLabel: 'Conferma',
    confirmMismatch: `Scrivi ${ACCOUNT_DELETE_CONFIRM_WORD} in maiuscolo per confermare.`,
    deleteForever: 'Elimina definitivamente',
    deleteError:
      'Non è stato possibile eliminare l\'account: nessun dato è stato cancellato. Riprova o scrivi a',
    deletedTitle: 'Account eliminato',
    deletedMessage: 'Il tuo account e i dati collegati sono stati eliminati. Grazie per aver usato Nomadiqe.',
    blockedTitle: 'Prima di eliminare l\'account',
    blockedSubscription:
      'Hai un abbonamento attivo (Account Pro o piano annuale). Disdicilo dal tuo profilo sul sito nomadiqe.com, così non riceverai altri addebiti; poi torna qui per eliminare l\'account.',
    blockedPayouts:
      'Hai un account Stripe collegato per ricevere i pagamenti. Per chiudere eventuali pagamenti in sospeso e scollegare Stripe scrivi all\'assistenza: ti aiutiamo a completare l\'eliminazione.',
    openWebsite: 'Gestisci abbonamento sul sito',
    writeSupport: 'Scrivi all\'assistenza',
  },
  en: {
    sectionPrivacy: 'Privacy and safety',
    blockedUsers: 'Blocked users',
    sectionLegal: 'Legal',
    terms: 'Terms of Service',
    privacy: 'Privacy Policy',
    communityRules: 'Community rules',
    allLegal: 'All legal notices',
    sectionAccount: 'Account',
    deleteAccount: 'Delete account',
    deleteAccountHint: 'Permanently delete your account and the related data.',
    checking: 'Checking your account…',
    checkError: 'We could not check your account. Check your connection and try again.',
    infoTitle: 'Delete your account?',
    infoIntro: 'Deletion is permanent and cannot be undone. The following will be deleted:',
    infoItems: [
      'your profile, photo and login data',
      'posts, comments, likes and followers',
      'messages and notifications',
      'listed properties, collaborations and service requests',
      'bookings linked to your account, including future ones',
      'points, levels and badges',
    ],
    infoNote:
      'If you have upcoming stays, pending payments or active collaborations, contact support first.',
    continue: 'Continue',
    cancel: 'Cancel',
    close: 'Close',
    confirmTitle: 'Confirm deletion',
    confirmBody: `To confirm, type ${ACCOUNT_DELETE_CONFIRM_WORD} below.`,
    confirmLabel: 'Confirmation',
    confirmMismatch: `Type ${ACCOUNT_DELETE_CONFIRM_WORD} in capital letters to confirm.`,
    deleteForever: 'Delete permanently',
    deleteError: 'We could not delete your account: no data was deleted. Try again or write to',
    deletedTitle: 'Account deleted',
    deletedMessage: 'Your account and the related data have been deleted. Thank you for using Nomadiqe.',
    blockedTitle: 'Before deleting your account',
    blockedSubscription:
      'You have an active subscription (Pro Account or yearly plan). Cancel it from your profile on nomadiqe.com so you are not charged again, then come back here to delete your account.',
    blockedPayouts:
      'You have a Stripe account connected to receive payments. To settle any pending payouts and disconnect Stripe, write to support: we will help you complete the deletion.',
    openWebsite: 'Manage subscription on the website',
    writeSupport: 'Write to support',
  },
} as const;

/** Passi del flusso di eliminazione (modale). */
type DeleteStep = 'closed' | 'checking' | 'info' | 'blocked' | 'confirm';

/** URL leggibile per il testo del link (senza protocollo). */
function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

export default function SettingsScreen({ navigation }: ProfileScreenProps<'Settings'>) {
  const { isDark, setTheme } = useTheme();
  const { t, locale } = useI18n();
  const { profile, refreshProfile } = useAuth();
  const supportTexts = locale === 'it' ? SUPPORT_TEXTS.it : SUPPORT_TEXTS.en;
  const texts = locale === 'it' ? SETTINGS_TEXTS.it : SETTINGS_TEXTS.en;

  // Eliminazione account
  const [deleteStep, setDeleteStep] = useState<DeleteStep>('closed');
  const [blockers, setBlockers] = useState<AccountDeletionBlocker[]>([]);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  /** Apertura corrente del flusso: una verifica finita dopo la chiusura non riapre la modale */
  const deleteFlowSeqRef = useRef(0);

  const backgroundColor = isDark
    ? theme.colors.dark.background
    : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondaryColor = isDark
    ? theme.colors.dark.secondaryLabel
    : theme.colors.light.secondaryLabel;
  const separatorColor = isDark
    ? theme.colors.dark.separator
    : theme.colors.light.opaqueSeparator;
  const modalBackground = isDark
    ? theme.colors.dark.secondaryBackground
    : theme.colors.light.background;

  const openSupportLink = (url: string) => {
    Linking.openURL(url).catch(() => {
      Alert.alert(t('common.error'), `${supportTexts.openError} ${SUPPORT_EMAIL}`);
    });
  };

  // ---------------------------------------------------------------------------
  // Eliminazione account (due passaggi nell'app)

  const closeDeleteFlow = () => {
    if (deleting) return;
    deleteFlowSeqRef.current += 1;
    setDeleteStep('closed');
    setConfirmText('');
    setDeleteError(null);
  };

  /** Apre il flusso: ricarica il profilo per avere lo stato aggiornato di abbonamento/Stripe. */
  const startDeleteFlow = async () => {
    const seq = ++deleteFlowSeqRef.current;
    setConfirmText('');
    setDeleteError(null);
    setDeleteStep('checking');
    const fresh = await refreshProfile().catch(() => null);
    if (seq !== deleteFlowSeqRef.current) return;
    const current = fresh ?? profile;
    if (!current) {
      setDeleteStep('closed');
      Alert.alert(t('common.error'), texts.checkError);
      return;
    }
    const found = getAccountDeletionBlockers(current);
    setBlockers(found);
    setDeleteStep(found.length > 0 ? 'blocked' : 'info');
  };

  const confirmMatches = confirmText.trim() === ACCOUNT_DELETE_CONFIRM_WORD;

  const onDeleteForever = async () => {
    if (!confirmMatches || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      // RPC + uscita (signOut locale): RootNavigator torna alla schermata di accesso
      await AccountService.deleteMyAccount();
    } catch {
      setDeleting(false);
      setDeleteError(`${texts.deleteError} ${SUPPORT_EMAIL}.`);
      return;
    }
    setDeleting(false);
    setDeleteStep('closed');
    Alert.alert(texts.deletedTitle, texts.deletedMessage);
  };

  // ---------------------------------------------------------------------------

  const renderSectionTitle = (title: string) => (
    <Text style={[styles.sectionTitle, { color: secondaryColor }]}>{title.toUpperCase()}</Text>
  );

  const renderLinkRow = (
    icon: keyof typeof Ionicons.glyphMap,
    label: string,
    onPress: () => void,
    options: { external?: boolean; destructive?: boolean } = {}
  ) => {
    const color = options.destructive ? theme.colors.error : textColor;
    return (
      <TouchableOpacity
        style={styles.row}
        onPress={onPress}
        accessibilityRole={options.external ? 'link' : 'button'}
      >
        <Ionicons
          name={icon}
          size={24}
          color={options.destructive ? theme.colors.error : theme.colors.primary.blue}
        />
        <Text style={[styles.rowText, { color }]}>{label}</Text>
        <Ionicons
          name={options.external ? 'open-outline' : 'chevron-forward'}
          size={20}
          color={secondaryColor}
        />
      </TouchableOpacity>
    );
  };

  const renderDeleteContent = () => {
    switch (deleteStep) {
      case 'checking':
        return (
          <View style={styles.modalCentered}>
            <ActivityIndicator color={theme.colors.primary.blue} />
            <Text style={[styles.modalBody, styles.modalBodyCentered, { color: secondaryColor }]}>
              {texts.checking}
            </Text>
            <Button variant="ghost" onPress={closeDeleteFlow}>
              {texts.cancel}
            </Button>
          </View>
        );

      case 'blocked': {
        const hasSubscription = blockers.includes('subscription');
        return (
          <>
            <Ionicons name="alert-circle" size={40} color={theme.colors.warning} style={styles.modalIcon} />
            <Text style={[styles.modalTitle, { color: textColor }]}>{texts.blockedTitle}</Text>
            {hasSubscription ? (
              <Text style={[styles.modalBody, { color: secondaryColor }]}>{texts.blockedSubscription}</Text>
            ) : null}
            {blockers.includes('payouts') ? (
              <Text style={[styles.modalBody, { color: secondaryColor }]}>{texts.blockedPayouts}</Text>
            ) : null}
            {hasSubscription ? (
              <Button
                onPress={() => openSupportLink(AccountService.websiteManageUrl(profile?.role))}
                style={styles.modalButton}
              >
                {texts.openWebsite}
              </Button>
            ) : null}
            <Button
              variant={hasSubscription ? 'outline' : 'primary'}
              onPress={() => openSupportLink(AccountService.supportDeletionMailto(profile?.username))}
              style={styles.modalButton}
            >
              {texts.writeSupport}
            </Button>
            <Button variant="ghost" onPress={closeDeleteFlow} style={styles.modalButton}>
              {texts.close}
            </Button>
          </>
        );
      }

      case 'confirm':
        return (
          <>
            <Text style={[styles.modalTitle, { color: textColor }]}>{texts.confirmTitle}</Text>
            <Text style={[styles.modalBody, { color: secondaryColor }]}>{texts.confirmBody}</Text>
            <Input
              label={texts.confirmLabel}
              placeholder={ACCOUNT_DELETE_CONFIRM_WORD}
              value={confirmText}
              onChangeText={(v) => {
                setConfirmText(v);
                if (deleteError) setDeleteError(null);
              }}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              editable={!deleting}
              returnKeyType="done"
              onSubmitEditing={onDeleteForever}
              error={
                confirmText.trim().length >= ACCOUNT_DELETE_CONFIRM_WORD.length && !confirmMatches
                  ? texts.confirmMismatch
                  : undefined
              }
              containerStyle={styles.confirmInput}
            />
            {deleteError ? <Text style={styles.errorText}>{deleteError}</Text> : null}
            <Button
              variant="destructive"
              onPress={onDeleteForever}
              loading={deleting}
              disabled={!confirmMatches || deleting}
              style={styles.modalButton}
            >
              {texts.deleteForever}
            </Button>
            <Button variant="outline" onPress={closeDeleteFlow} disabled={deleting} style={styles.modalButton}>
              {texts.cancel}
            </Button>
          </>
        );

      case 'info':
        return (
          <>
            <Ionicons name="trash-outline" size={40} color={theme.colors.error} style={styles.modalIcon} />
            <Text style={[styles.modalTitle, { color: textColor }]}>{texts.infoTitle}</Text>
            <Text style={[styles.modalBody, { color: secondaryColor }]}>{texts.infoIntro}</Text>
            {texts.infoItems.map((item) => (
              <View key={item} style={styles.bulletRow}>
                <Text style={[styles.bullet, { color: secondaryColor }]}>•</Text>
                <Text style={[styles.bulletText, { color: textColor }]}>{item}</Text>
              </View>
            ))}
            <Text style={[styles.modalBody, styles.modalNote, { color: secondaryColor }]}>{texts.infoNote}</Text>
            <Button variant="destructive" onPress={() => setDeleteStep('confirm')} style={styles.modalButton}>
              {texts.continue}
            </Button>
            <Button variant="outline" onPress={closeDeleteFlow} style={styles.modalButton}>
              {texts.cancel}
            </Button>
          </>
        );

      default:
        return null;
    }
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

        {/* Privacy e sicurezza (App Store 1.2: blocco utenti) */}
        <View style={[styles.section, { borderTopColor: separatorColor }]}>
          {renderSectionTitle(texts.sectionPrivacy)}
          {renderLinkRow('ban-outline', texts.blockedUsers, () => navigation.navigate('BlockedUsers'))}
        </View>

        {/* Note legali (pagine del sito) */}
        <View style={[styles.section, { borderTopColor: separatorColor }]}>
          {renderSectionTitle(texts.sectionLegal)}
          {renderLinkRow('document-text-outline', texts.terms, () => openSupportLink(LEGAL_URLS.terms), { external: true })}
          {renderLinkRow('lock-closed-outline', texts.privacy, () => openSupportLink(LEGAL_URLS.privacy), { external: true })}
          {renderLinkRow('people-outline', texts.communityRules, () => openSupportLink(LEGAL_URLS.communityRules), { external: true })}
          {renderLinkRow('library-outline', texts.allLegal, () => openSupportLink(LEGAL_URLS.all), { external: true })}
        </View>

        {/* Account (App Store 5.1.1(v): eliminazione nell'app) */}
        <View style={[styles.section, { borderTopColor: separatorColor }]}>
          {renderSectionTitle(texts.sectionAccount)}
          {renderLinkRow('trash-outline', texts.deleteAccount, startDeleteFlow, { destructive: true })}
          <Text style={[styles.rowHint, { color: secondaryColor }]}>{texts.deleteAccountHint}</Text>
        </View>
      </ScrollView>

      <Modal
        visible={deleteStep !== 'closed'}
        transparent
        animationType="fade"
        onRequestClose={closeDeleteFlow}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalCard, { backgroundColor: modalBackground }]}>
            <ScrollView
              contentContainerStyle={styles.modalContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {renderDeleteContent()}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: theme.spacing['3xl'],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: theme.spacing.md },
  rowText: { ...theme.typography.body, flex: 1, fontWeight: '500' },
  rowHint: { ...theme.typography.footnote, marginTop: -theme.spacing.sm },
  supportBlock: {
    paddingVertical: theme.spacing.lg,
    gap: theme.spacing.sm,
  },
  supportHint: { ...theme.typography.footnote },
  supportLine: { ...theme.typography.subheadline },
  supportLink: { color: theme.colors.primary.blue, fontWeight: '600' },
  section: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: theme.spacing.lg,
    marginTop: theme.spacing.sm,
  },
  sectionTitle: {
    ...theme.typography.footnote,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    padding: theme.spacing.screenPadding,
  },
  modalCard: {
    borderRadius: theme.borderRadius.modal,
    maxHeight: '90%',
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  modalContent: {
    padding: theme.spacing.xl,
  },
  modalCentered: {
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
    gap: theme.spacing.md,
  },
  modalIcon: { alignSelf: 'center', marginBottom: theme.spacing.md },
  modalTitle: {
    ...theme.typography.title3,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: theme.spacing.md,
  },
  modalBody: {
    ...theme.typography.callout,
    marginBottom: theme.spacing.md,
  },
  modalBodyCentered: { textAlign: 'center', marginBottom: 0 },
  modalNote: { marginTop: theme.spacing.sm },
  modalButton: { marginTop: theme.spacing.sm },
  bulletRow: {
    flexDirection: 'row',
    marginBottom: theme.spacing.xs,
    paddingRight: theme.spacing.sm,
  },
  bullet: { ...theme.typography.callout, width: 18 },
  bulletText: { ...theme.typography.callout, flex: 1 },
  confirmInput: { marginTop: theme.spacing.sm },
  errorText: {
    ...theme.typography.footnote,
    color: theme.colors.error,
    marginBottom: theme.spacing.sm,
  },
});
