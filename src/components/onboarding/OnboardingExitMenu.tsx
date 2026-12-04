/**
 * Uscita dall'onboarding (SPEC §10 n. 44): pulsante "…" in alto a destra su ogni schermata
 * dell'onboarding (montato da OnboardingStack con `screenLayout`), con due azioni:
 *  - Esci → conferma, poi utils/safeSignOut (logout anche se la rete non risponde);
 *  - Elimina account → controllo dei blocchi (abbonamento attivo, Stripe collegato: come
 *    Impostazioni), conferma scrivendo ELIMINA, poi AccountService.deleteMyAccount() (RPC
 *    delete_user_account, cancellazione del token push e logout locale).
 * Prima di questo menu chi entrava nell'onboarding non aveva modo di uscire dall'app.
 *
 * Il flusso (conferma di uscita + modale di eliminazione) è anche esportato come hook
 * `useAccountExitFlow`, usato dall'account degli utenti "solo link" (LinkOnlyAccountScreen,
 * SPEC §10 n. 46) con gli stessi controlli e la stessa conferma.
 */

import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Modal,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Linking,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Button, Input } from '../ui';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useRevenueT } from '../../i18n/revenue';
import {
  ACCOUNT_DELETE_CONFIRM_WORD,
  ACCOUNT_SUPPORT_EMAIL,
  AccountService,
  resolveAccountDeletionBlockers,
} from '../../services/account.service';
import { safeSignOut } from '../../utils/safeSignOut';
import { theme } from '../../theme';

type DeleteStep = 'closed' | 'checking' | 'blocked' | 'confirm';

export interface AccountExitFlowOptions {
  /** Testo della conferma di uscita (predefinito: quello dell'onboarding) */
  signOutBody?: string;
}

export interface AccountExitFlow {
  /** true durante il logout */
  signingOut: boolean;
  /** Conferma "Vuoi uscire?" e logout (safeSignOut) */
  confirmSignOut: () => void;
  /** Avvia l'eliminazione: controllo dei blocchi, poi conferma con ELIMINA */
  startDelete: () => Promise<void>;
  /** Modale dell'eliminazione: va renderizzata dalla schermata che usa il flusso */
  deleteModal: React.ReactElement;
}

/** Uscita ed eliminazione dell'account (stesso flusso del menu dell'onboarding). */
export function useAccountExitFlow(options: AccountExitFlowOptions = {}): AccountExitFlow {
  const { profile, signOut, refreshProfile } = useAuth();
  const { isDark } = useTheme();
  const t = useRevenueT();

  const [deleteStep, setDeleteStep] = useState<DeleteStep>('closed');
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  /** Le risposte di un controllo superato (modale chiusa e riaperta) vengono ignorate. */
  const flowSeqRef = useRef(0);

  const palette = isDark ? theme.colors.dark : theme.colors.light;
  const modalBg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.background;
  const signOutBody = options.signOutBody ?? t('onboarding.exitSignOutBody');

  const doSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    // Non serve resettare lo stato: RootNavigator smonta la schermata all'uscita
    await safeSignOut(signOut);
    setSigningOut(false);
  };

  const confirmSignOut = () => {
    Alert.alert(t('onboarding.exitSignOutTitle'), signOutBody, [
      { text: t('onboarding.exitCancel'), style: 'cancel' },
      { text: t('onboarding.exitSignOut'), style: 'destructive', onPress: () => void doSignOut() },
    ]);
  };

  const closeDelete = () => {
    if (deleting) return;
    flowSeqRef.current += 1;
    setDeleteStep('closed');
    setConfirmText('');
    setDeleteError(null);
  };

  const startDelete = async () => {
    const seq = ++flowSeqRef.current;
    setConfirmText('');
    setDeleteError(null);
    setDeleteStep('checking');
    const fresh = await refreshProfile().catch(() => null);
    if (seq !== flowSeqRef.current) return;
    const current = fresh ?? profile;
    if (!current) {
      // Profilo non ancora creato (nessun ruolo scelto): niente blocchi possibili
      setDeleteStep('confirm');
      return;
    }
    try {
      const blockers = await resolveAccountDeletionBlockers(current);
      if (seq !== flowSeqRef.current) return;
      setDeleteStep(blockers.length > 0 ? 'blocked' : 'confirm');
    } catch {
      if (seq !== flowSeqRef.current) return;
      setDeleteStep('closed');
      Alert.alert(t('onboarding.exitDeleteAccount'), t('onboarding.exitDeleteCheckError'));
    }
  };

  const confirmMatches = confirmText.trim() === ACCOUNT_DELETE_CONFIRM_WORD;

  const onDeleteForever = async () => {
    if (!confirmMatches || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await AccountService.deleteMyAccount();
    } catch {
      setDeleting(false);
      setDeleteError(t('onboarding.exitDeleteError', { email: ACCOUNT_SUPPORT_EMAIL }));
      return;
    }
    setDeleting(false);
    setDeleteStep('closed');
    Alert.alert(t('onboarding.exitDeletedTitle'), t('onboarding.exitDeletedBody'));
  };

  const writeSupport = () => {
    Linking.openURL(AccountService.supportDeletionMailto(profile?.username)).catch(() => {
      Alert.alert(t('onboarding.exitWriteSupport'), t('onboarding.exitOpenError', { email: ACCOUNT_SUPPORT_EMAIL }));
    });
  };

  const renderDeleteContent = () => {
    switch (deleteStep) {
      case 'checking':
        return (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.colors.primary.blue} />
            <Text style={[styles.body, styles.bodyCentered, { color: palette.secondaryLabel }]}>
              {t('onboarding.exitDeleteChecking')}
            </Text>
            <Button variant="ghost" onPress={closeDelete}>
              {t('onboarding.exitCancel')}
            </Button>
          </View>
        );
      case 'blocked':
        return (
          <>
            <Ionicons name="alert-circle" size={40} color={theme.colors.warning} style={styles.modalIcon} />
            <Text style={[styles.title, { color: palette.label }]}>{t('onboarding.exitDeleteBlockedTitle')}</Text>
            <Text style={[styles.body, { color: palette.secondaryLabel }]}>{t('onboarding.exitDeleteBlockedBody')}</Text>
            <Button onPress={writeSupport} style={styles.modalButton}>
              {t('onboarding.exitWriteSupport')}
            </Button>
            <Button variant="ghost" onPress={closeDelete} style={styles.modalButton}>
              {t('onboarding.exitClose')}
            </Button>
          </>
        );
      case 'confirm':
        return (
          <>
            <Ionicons name="trash-outline" size={40} color={theme.colors.error} style={styles.modalIcon} />
            <Text style={[styles.title, { color: palette.label }]}>{t('onboarding.exitDeleteTitle')}</Text>
            <Text style={[styles.body, { color: palette.secondaryLabel }]}>
              {t('onboarding.exitDeleteBody', { word: ACCOUNT_DELETE_CONFIRM_WORD })}
            </Text>
            <Input
              label={t('onboarding.exitDeleteConfirmLabel')}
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
                  ? t('onboarding.exitDeleteMismatch', { word: ACCOUNT_DELETE_CONFIRM_WORD })
                  : undefined
              }
            />
            {deleteError ? <Text style={styles.errorText}>{deleteError}</Text> : null}
            <Button
              variant="destructive"
              onPress={onDeleteForever}
              loading={deleting}
              disabled={!confirmMatches || deleting}
              style={styles.modalButton}
            >
              {t('onboarding.exitDeleteForever')}
            </Button>
            <Button variant="outline" onPress={closeDelete} disabled={deleting} style={styles.modalButton}>
              {t('onboarding.exitCancel')}
            </Button>
          </>
        );
      default:
        return null;
    }
  };

  const deleteModal = (
    <Modal visible={deleteStep !== 'closed'} transparent animationType="fade" onRequestClose={closeDelete}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: modalBg }]}>{renderDeleteContent()}</View>
      </KeyboardAvoidingView>
    </Modal>
  );

  return { signingOut, confirmSignOut, startDelete, deleteModal };
}

interface OnboardingExitMenuProps {
  style?: StyleProp<ViewStyle>;
}

export function OnboardingExitMenu({ style }: OnboardingExitMenuProps) {
  const { isDark } = useTheme();
  const t = useRevenueT();
  const { signingOut, confirmSignOut, startDelete, deleteModal } = useAccountExitFlow();

  const palette = isDark ? theme.colors.dark : theme.colors.light;
  const buttonBg = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.06)';

  const openMenu = () => {
    Alert.alert(t('onboarding.exitMenuA11y'), undefined, [
      { text: t('onboarding.exitSignOut'), onPress: confirmSignOut },
      { text: t('onboarding.exitDeleteAccount'), style: 'destructive', onPress: () => void startDelete() },
      { text: t('onboarding.exitCancel'), style: 'cancel' },
    ]);
  };

  return (
    <>
      <TouchableOpacity
        onPress={openMenu}
        disabled={signingOut}
        style={[styles.trigger, { backgroundColor: buttonBg }, style]}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t('onboarding.exitMenuA11y')}
      >
        {signingOut ? (
          <ActivityIndicator size="small" color={palette.label} />
        ) : (
          <Ionicons name="ellipsis-horizontal" size={20} color={palette.label} />
        )}
      </TouchableOpacity>

      {deleteModal}
    </>
  );
}

export default OnboardingExitMenu;

const styles = StyleSheet.create({
  trigger: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: theme.spacing.screenPadding,
  },
  sheet: {
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
  },
  centered: { alignItems: 'center', gap: theme.spacing.md },
  modalIcon: { alignSelf: 'center', marginBottom: theme.spacing.sm },
  title: {
    ...theme.typography.title3,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: theme.spacing.sm,
  },
  body: { ...theme.typography.subheadline, marginBottom: theme.spacing.md },
  bodyCentered: { textAlign: 'center' },
  modalButton: { marginTop: theme.spacing.sm },
  errorText: {
    ...theme.typography.footnote,
    color: theme.colors.error,
    marginBottom: theme.spacing.sm,
  },
});
