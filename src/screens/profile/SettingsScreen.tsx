/**
 * Settings Screen
 * Menu impostazioni: assistenza (email + FAQ), tema, privacy e sicurezza (utenti bloccati),
 * note legali, abbonamento ed eliminazione dell'account.
 *
 * Fase 1 (backend di produzione): tolti i ticket di assistenza in-app (support_tickets*)
 * e "Invita host / Invita creator" (invitations): tabelle che in produzione non esistono.
 * L'assistenza è un contatto testuale: email con mailto:, FAQ e note legali (pagine del sito)
 * nel browser in-app (WebBrowser), senza uscire dall'app.
 *
 * Fase 2 (App Store):
 *  - 5.1.1(v) "Elimina account": conferma in due passaggi nell'app (conseguenze → digita
 *    ELIMINA), poi AccountService.deleteMyAccount (services/account.service.ts): cancella il
 *    token push di questa installazione dal server, RPC delete_user_account e uscita.
 *    Blocchi (resolveAccountDeletionBlockers): Account Pro non disdetto → "Gestisci abbonamento"
 *    apre la schermata nativa AccountSubscription (disdetta a fine periodo; un Pro già disdetto
 *    non blocca più); piano annuale → richiesta di disdetta all'assistenza (il sito non ha
 *    un'API per disdirlo); Stripe Connect collegato → assistenza.
 *  - 1.2 "Utenti bloccati" (BlockedUsers) e link a Termini, Privacy e Regole della community
 *    (stessi indirizzi della schermata di accettazione, LEGAL_URLS di account.service).
 *  - 3.1.1 nessun acquisto, prezzo o link all'acquisto di piani a pagamento: la riga
 *    "Abbonamento" compare solo a chi ha già un piano (pro / annuale) e permette solo di
 *    vederlo e disdirlo.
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
import * as WebBrowser from 'expo-web-browser';

import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { useAuth } from '../../contexts/AuthContext';
import { Button, Input } from '../../components/ui';
import { theme } from '../../theme';
import { config } from '../../constants/config';
import { withEmbedParam } from '../../services/legal.service';
import {
  ACCOUNT_DELETE_CONFIRM_WORD,
  AccountService,
  LEGAL_URLS,
  getSubscriptionSummary,
  hasManageableSubscription,
  resolveAccountDeletionBlockers,
  type AccountDeletionBlocker,
  type SubscriptionKind,
} from '../../services/account.service';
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
    subscription: 'Abbonamento',
    subscriptionHint: 'Vedi il tuo piano e disdici l\'abbonamento.',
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
    blockedSubscriptionPro:
      'Hai un Account Pro attivo. Disdicilo da Impostazioni → Abbonamento: resterà attivo fino a fine periodo e non ti verrà più addebitato, poi potrai eliminare l\'account.',
    blockedSubscriptionAnnual:
      'Hai un piano annuale attivo: per disdirlo scrivi all\'assistenza, così non verrà rinnovato. Dopo la disdetta potrai eliminare l\'account.',
    blockedSubscriptionOther:
      'Hai un abbonamento attivo: scrivi all\'assistenza per disdirlo, così non riceverai altri addebiti. Poi potrai eliminare l\'account.',
    blockedPayouts:
      'Hai un account Stripe collegato per ricevere i pagamenti. Per chiudere eventuali pagamenti in sospeso e scollegare Stripe scrivi all\'assistenza: ti aiutiamo a completare l\'eliminazione.',
    manageSubscription: 'Gestisci abbonamento',
    requestSubscriptionCancel: 'Richiedi la disdetta',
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
    subscription: 'Subscription',
    subscriptionHint: 'See your plan and cancel your subscription.',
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
    blockedSubscriptionPro:
      'You have an active Pro account. Cancel it from Settings → Subscription: it stays active until the end of the period and you will not be charged again, then you can delete your account.',
    blockedSubscriptionAnnual:
      'You have an active yearly plan: to cancel it write to support, so it is not renewed. After the cancellation you can delete your account.',
    blockedSubscriptionOther:
      'You have an active subscription: write to support to cancel it, so you are not charged again. Then you can delete your account.',
    blockedPayouts:
      'You have a Stripe account connected to receive payments. To settle any pending payouts and disconnect Stripe, write to support: we will help you complete the deletion.',
    manageSubscription: 'Manage subscription',
    requestSubscriptionCancel: 'Request cancellation',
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
  /** Tipo di piano al momento della verifica (testo e azione del blocco abbonamento) */
  const [blockedSubscriptionKind, setBlockedSubscriptionKind] = useState<SubscriptionKind>('none');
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

  const showOpenError = () => {
    Alert.alert(t('common.error'), `${supportTexts.openError} ${SUPPORT_EMAIL}`);
  };

  /**
   * Pagine del sito (FAQ, note legali) nel browser in-app: l'utente resta nell'app.
   * Le pagine del sito si aprono in modalità app (?embed=app, SPEC §0.6/§0.7: niente
   * barra del sito, prezzi o link di accesso). mailto: e gli altri schemi passano da
   * Linking (app Mail).
   */
  const openSupportLink = (url: string) => {
    if (/^https?:\/\//i.test(url)) {
      const target = url.startsWith(config.website.baseUrl) ? withEmbedParam(url) : url;
      WebBrowser.openBrowserAsync(target, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
        dismissButtonStyle: 'close',
      }).catch(() => {
        Linking.openURL(target).catch(showOpenError);
      });
      return;
    }
    Linking.openURL(url).catch(showOpenError);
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

  /**
   * Apre il flusso: ricarica il profilo per avere lo stato aggiornato di abbonamento/Stripe e,
   * per l'Account Pro, verifica se è già stato disdetto (allora non blocca).
   */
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
    const found = await resolveAccountDeletionBlockers(current);
    if (seq !== deleteFlowSeqRef.current) return;
    setBlockers(found);
    setBlockedSubscriptionKind(getSubscriptionSummary(current).kind);
    setDeleteStep(found.length > 0 ? 'blocked' : 'info');
  };

  /** Dal blocco dell'eliminazione alla schermata nativa dell'abbonamento. */
  const goToSubscription = () => {
    closeDeleteFlow();
    navigation.navigate('AccountSubscription');
  };

  const confirmMatches = confirmText.trim() === ACCOUNT_DELETE_CONFIRM_WORD;

  const onDeleteForever = async () => {
    if (!confirmMatches || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      // Token push cancellato dal server, RPC e uscita (signOut locale):
      // RootNavigator torna alla schermata di accesso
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
        // Account Pro: disdetta nativa; piano annuale (o non riconosciuto): richiesta all'assistenza
        const isProSubscription = hasSubscription && blockedSubscriptionKind === 'pro';
        const subscriptionText = isProSubscription
          ? texts.blockedSubscriptionPro
          : blockedSubscriptionKind === 'annual'
            ? texts.blockedSubscriptionAnnual
            : texts.blockedSubscriptionOther;
        return (
          <>
            <Ionicons name="alert-circle" size={40} color={theme.colors.warning} style={styles.modalIcon} />
            <Text style={[styles.modalTitle, { color: textColor }]}>{texts.blockedTitle}</Text>
            {hasSubscription ? (
              <Text style={[styles.modalBody, { color: secondaryColor }]}>{subscriptionText}</Text>
            ) : null}
            {blockers.includes('payouts') ? (
              <Text style={[styles.modalBody, { color: secondaryColor }]}>{texts.blockedPayouts}</Text>
            ) : null}
            {isProSubscription ? (
              <Button onPress={goToSubscription} style={styles.modalButton}>
                {texts.manageSubscription}
              </Button>
            ) : hasSubscription ? (
              <Button
                onPress={() =>
                  openSupportLink(
                    AccountService.supportSubscriptionMailto(
                      profile?.username,
                      blockedSubscriptionKind === 'annual' ? 'annual' : 'other'
                    )
                  )
                }
                style={styles.modalButton}
              >
                {texts.requestSubscriptionCancel}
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

        {/* Account: abbonamento (solo chi ha già un piano; mai acquisti, App Store 3.1.1) ed
            eliminazione nell'app (App Store 5.1.1(v)) */}
        <View style={[styles.section, { borderTopColor: separatorColor }]}>
          {renderSectionTitle(texts.sectionAccount)}
          {hasManageableSubscription(profile) ? (
            <>
              {renderLinkRow('card-outline', texts.subscription, () => navigation.navigate('AccountSubscription'))}
              <Text style={[styles.rowHint, { color: secondaryColor }]}>{texts.subscriptionHint}</Text>
            </>
          ) : null}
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
