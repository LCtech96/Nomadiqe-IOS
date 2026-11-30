/**
 * ReportSheet
 * Modale di segnalazione (requisito App Store 1.2): motivo + dettagli facoltativi →
 * POST /api/moderation/report. Dopo l'invio mostra il toast di conferma
 * "Segnalazione inviata, la verificheremo entro 24 ore" e si chiude da solo.
 * Se il server non è ancora attivo (503 not_enabled) mostra "Funzione in attivazione".
 *
 * Contenuti segnalabili: post, commenti, utenti, messaggi e strutture (pagina della struttura).
 *
 * Helper condivisi per i menu "⋯" di post, commenti, profili e conversazioni:
 *  - openActionMenu: action sheet nativo su iOS (Alert con pulsanti altrove)
 *  - toggleBlockUser: conferma + blocco/sblocco con effetto locale immediato. Finché il server
 *    non applica il blocco i testi non promettono che l'utente non potrà scriverti: dicono
 *    solo che verrà nascosto dal tuo feed e dalle tue chat.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  ActionSheetIOS,
  Animated,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import {
  ModerationService,
  REPORT_REASONS,
  REPORT_DETAILS_MAX_LENGTH,
  REPORT_SENT_MESSAGE,
  MODERATION_NOT_ENABLED_MESSAGE,
  isModerationNotEnabled,
  moderationErrorMessage,
  type ReportReason,
  type ReportTargetType,
} from '../../services/moderation.service';

/** Durata del toast di conferma prima della chiusura automatica. */
const TOAST_DURATION_MS = 2200;

export interface ReportTarget {
  type: ReportTargetType;
  id: string;
  /** Nome dell'utente, dell'autore del contenuto o della struttura mostrato nel sottotitolo */
  name?: string | null;
}

const TITLES: Record<ReportTargetType, string> = {
  post: 'Segnala post',
  comment: 'Segnala commento',
  user: 'Segnala utente',
  message: 'Segnala messaggio',
  property: 'Segnala struttura',
};

const QUESTIONS: Record<ReportTargetType, string> = {
  post: 'Perché vuoi segnalare questo post?',
  comment: 'Perché vuoi segnalare questo commento?',
  user: 'Perché vuoi segnalare questo utente?',
  message: 'Perché vuoi segnalare questo messaggio?',
  property: 'Perché vuoi segnalare questa struttura?',
};

/** Etichetta del motivo "fake" adattata al contenuto segnalato (non è sempre un profilo). */
const FAKE_REASON_LABELS: Record<ReportTargetType, string> = {
  post: 'Contenuto falso o ingannevole',
  comment: 'Contenuto falso o ingannevole',
  user: 'Profilo falso',
  message: 'Contenuto falso o ingannevole',
  property: 'Annuncio falso o ingannevole',
};

function reasonLabelFor(reason: ReportReason, fallback: string, targetType: ReportTargetType): string {
  return reason === 'fake' ? FAKE_REASON_LABELS[targetType] : fallback;
}

export interface ReportSheetProps {
  visible: boolean;
  onClose: () => void;
  target: ReportTarget | null;
  /** Chiamata dopo una segnalazione inviata con successo */
  onReported?: (target: ReportTarget) => void;
}

export function ReportSheet({ visible, onClose, target, onReported }: ReportSheetProps) {
  const { isDark } = useTheme();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notEnabled, setNotEnabled] = useState(false);
  const [sent, setSent] = useState(false);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Stato pulito a ogni apertura / cambio di contenuto segnalato
  useEffect(() => {
    if (!visible) return;
    setReason(null);
    setDetails('');
    setSending(false);
    setError(null);
    setNotEnabled(false);
    setSent(false);
    toastOpacity.setValue(0);
  }, [visible, target?.type, target?.id, toastOpacity]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    []
  );

  const close = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    onClose();
  };

  const submit = async () => {
    if (!target || !reason || sending) return;
    setSending(true);
    setError(null);
    try {
      await ModerationService.report({
        targetType: target.type,
        targetId: target.id,
        reason,
        details,
      });
      setSent(true);
      Animated.timing(toastOpacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      onReported?.(target);
      closeTimer.current = setTimeout(() => {
        closeTimer.current = null;
        onClose();
      }, TOAST_DURATION_MS);
    } catch (err) {
      if (isModerationNotEnabled(err)) {
        setNotEnabled(true);
        setError(`${MODERATION_NOT_ENABLED_MESSAGE}: le segnalazioni dall'app saranno disponibili a breve.`);
      } else {
        setError(moderationErrorMessage(err, 'Impossibile inviare la segnalazione. Riprova.'));
      }
    } finally {
      setSending(false);
    }
  };

  if (!target) return null;

  const bg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const border = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)';
  const inputBg = isDark ? theme.colors.dark.tertiaryBackground : theme.colors.light.secondaryBackground;
  const canSubmit = !!reason && !sending && !notEnabled;

  return (
    <Modal visible={visible} animationType={sent ? 'fade' : 'slide'} transparent onRequestClose={close}>
      {sent ? (
        // Toast di conferma (tocca per chiudere subito)
        <TouchableOpacity style={styles.toastOverlay} activeOpacity={1} onPress={close}>
          <Animated.View style={[styles.toast, { opacity: toastOpacity }]}>
            <Ionicons name="checkmark-circle" size={22} color={theme.colors.system.green} />
            <Text style={styles.toastText}>{REPORT_SENT_MESSAGE}</Text>
          </Animated.View>
        </TouchableOpacity>
      ) : (
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={close} />
          <View style={[styles.sheet, { backgroundColor: bg }]}>
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: textColor }]}>{TITLES[target.type]}</Text>
              <TouchableOpacity onPress={close} hitSlop={12} accessibilityLabel="Chiudi">
                <Ionicons name="close" size={24} color={textColor} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={[styles.question, { color: secondary }]}>
                {QUESTIONS[target.type]}
                {target.name ? ` (${target.name})` : ''}
              </Text>

              {REPORT_REASONS.map((r) => {
                const selected = reason === r.value;
                return (
                  <TouchableOpacity
                    key={r.value}
                    style={[
                      styles.reasonRow,
                      { borderColor: selected ? theme.colors.primary.blue : border },
                      selected && styles.reasonRowSelected,
                    ]}
                    onPress={() => setReason(r.value)}
                    disabled={sending}
                    activeOpacity={0.75}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                  >
                    <Ionicons
                      name={r.icon as keyof typeof Ionicons.glyphMap}
                      size={20}
                      color={selected ? theme.colors.primary.blue : secondary}
                    />
                    <Text style={[styles.reasonLabel, { color: textColor }]}>
                      {reasonLabelFor(r.value, r.label, target.type)}
                    </Text>
                    <Ionicons
                      name={selected ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={selected ? theme.colors.primary.blue : secondary}
                    />
                  </TouchableOpacity>
                );
              })}

              <Text style={[styles.label, { color: textColor }]}>Dettagli (facoltativo)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: inputBg, color: textColor, borderColor: border }]}
                placeholder="Aggiungi informazioni utili alla verifica…"
                placeholderTextColor={secondary}
                value={details}
                onChangeText={setDetails}
                multiline
                maxLength={REPORT_DETAILS_MAX_LENGTH}
                editable={!sending}
              />

              {error ? (
                <View style={[styles.errorBox, notEnabled && styles.infoBox]}>
                  <Ionicons
                    name={notEnabled ? 'time-outline' : 'alert-circle-outline'}
                    size={16}
                    color={notEnabled ? '#F5A623' : theme.colors.system.red}
                  />
                  <Text style={[styles.errorText, { color: notEnabled ? '#F5A623' : theme.colors.system.red }]}>
                    {error}
                  </Text>
                </View>
              ) : null}

              <TouchableOpacity
                style={[styles.primaryBtn, !canSubmit && styles.primaryBtnDisabled]}
                onPress={submit}
                disabled={!canSubmit}
                activeOpacity={0.85}
              >
                {sending ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>Invia segnalazione</Text>
                )}
              </TouchableOpacity>
              <Text style={[styles.footnote, { color: secondary }]}>
                Il nostro team verifica ogni segnalazione entro 24 ore e rimuove i contenuti che violano i
                Termini di utilizzo.
              </Text>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Helper per i menu "⋯"
// ---------------------------------------------------------------------------

export interface ActionMenuOption {
  label: string;
  onPress: () => void;
  destructive?: boolean;
}

/** Action sheet nativo (iOS) o Alert con pulsanti, con "Annulla" in fondo. */
export function openActionMenu(options: ActionMenuOption[], title?: string): void {
  if (options.length === 0) return;
  if (Platform.OS === 'ios') {
    const labels = [...options.map((o) => o.label), 'Annulla'];
    const destructiveButtonIndex = options
      .map((o, i) => (o.destructive ? i : -1))
      .filter((i) => i >= 0);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: labels,
        cancelButtonIndex: labels.length - 1,
        destructiveButtonIndex: destructiveButtonIndex.length > 0 ? destructiveButtonIndex : undefined,
      },
      (index) => {
        if (index >= 0 && index < options.length) options[index].onPress();
      }
    );
    return;
  }
  Alert.alert(title ?? 'Opzioni', undefined, [
    ...options.map((o) => ({
      text: o.label,
      style: o.destructive ? ('destructive' as const) : ('default' as const),
      onPress: o.onPress,
    })),
    { text: 'Annulla', style: 'cancel' as const },
  ]);
}

/**
 * Blocca (con conferma) o sblocca un utente. L'effetto locale è immediato: le schermate che
 * usano useBlockedUsers nascondono subito post, commenti, messaggi e conversazioni dell'utente.
 * Il blocco non impedisce ancora all'utente di scriverti (lo farà il server una volta attivo),
 * quindi la conferma parla solo di contenuti nascosti dal feed e dalle chat.
 * onChanged riceve il nuovo stato (true = bloccato) solo se l'operazione è riuscita.
 */
export function toggleBlockUser(params: {
  userId: string;
  name?: string | null;
  block: boolean;
  onChanged?: (blocked: boolean) => void;
}): void {
  const { userId, block, onChanged } = params;
  const name = params.name?.trim() || 'questo utente';

  const run = async () => {
    try {
      const { serverSynced } = await ModerationService.setBlocked(userId, block);
      onChanged?.(block);
      if (!serverSynced) {
        Alert.alert(
          block ? 'Utente bloccato' : 'Utente sbloccato',
          `${MODERATION_NOT_ENABLED_MESSAGE}: per ora la modifica vale su questo dispositivo e sarà registrata sul tuo account appena possibile.`
        );
      }
    } catch (err) {
      Alert.alert(
        'Errore',
        moderationErrorMessage(err, block ? "Impossibile bloccare l'utente. Riprova." : "Impossibile sbloccare l'utente. Riprova.")
      );
    }
  };

  if (!block) {
    void run();
    return;
  }
  Alert.alert(
    `Bloccare ${name}?`,
    'Verrà nascosto dal tuo feed e dalle tue chat: non vedrai più i suoi post, commenti e messaggi. Puoi sbloccarlo in qualsiasi momento dal suo profilo o da "Utenti bloccati" nelle impostazioni.',
    [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Blocca', style: 'destructive', onPress: () => void run() },
    ]
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    borderTopLeftRadius: theme.borderRadius.xl,
    borderTopRightRadius: theme.borderRadius.xl,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: theme.spacing.xl,
    maxHeight: '88%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.md,
  },
  sheetTitle: { ...theme.typography.title3, fontWeight: '700' },
  scroll: { flexGrow: 0 },
  question: { ...theme.typography.subheadline, marginBottom: theme.spacing.md },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: 12,
    paddingHorizontal: theme.spacing.md,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.sm,
  },
  reasonRowSelected: { backgroundColor: 'rgba(79,70,229,0.08)' },
  reasonLabel: { ...theme.typography.body, flex: 1 },
  label: {
    ...theme.typography.subheadline,
    fontWeight: '600',
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  input: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    minHeight: 90,
    maxHeight: 160,
    padding: 12,
    textAlignVertical: 'top',
    ...theme.typography.body,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: theme.spacing.sm,
    borderRadius: theme.borderRadius.md,
    backgroundColor: 'rgba(255,59,48,0.1)',
    marginTop: theme.spacing.md,
  },
  infoBox: { backgroundColor: 'rgba(255,165,0,0.12)' },
  errorText: { ...theme.typography.footnote, flex: 1 },
  primaryBtn: {
    backgroundColor: theme.colors.primary.blue,
    paddingVertical: 16,
    borderRadius: theme.borderRadius.lg,
    alignItems: 'center',
    marginTop: theme.spacing.lg,
  },
  primaryBtnDisabled: { opacity: 0.5 },
  primaryBtnText: { color: '#fff', ...theme.typography.headline, fontWeight: '600' },
  footnote: { ...theme.typography.caption1, marginTop: theme.spacing.md, textAlign: 'center' },
  toastOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: 110,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: 14,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.borderRadius['2xl'],
    backgroundColor: 'rgba(28,28,30,0.95)',
    maxWidth: 420,
    ...theme.shadows.lg,
  },
  toastText: { ...theme.typography.subheadline, color: '#fff', fontWeight: '600', flexShrink: 1 },
});

export default ReportSheet;
