/**
 * Foglio "Accetta la richiesta" dell'host (SPEC §5.2 punto 3, §5.6).
 * - Metodo: online con carta (Stripe Connect, se i pagamenti dell'host sono attivi) o bonifico.
 * - Bonifico: IBAN obbligatorio (controllo mod-97 anche sul server).
 * - Pagamenti online non attivi: PayoutGateNotice (P4) con il collegamento a Pagamenti.
 * - POST /api/bookings/accept { messageId, method, iban?, confirmReprice? } → { bookingId, checkoutUrl? }.
 *   409 conflict → mostra il nuovo totale e chiede conferma (confirmReprice: true);
 *   409 host_not_ready (missing) · offline_suspended · already_handled · dates_taken.
 * L'ospite paga il totale del preventivo che ha visto (salvato nella richiesta): qui solo mostrato.
 */

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { Button } from '../ui/Button';
import { PayoutGateNotice } from '../payments/PayoutGateNotice';
import { formatEuroCents, useRevenueI18n } from '../../i18n/revenue';
import { getConnectStatus, type PayoutApprovalStatus } from '../../services/payouts.service';
import {
  BookingsService,
  formatDateIt,
  isPlausibleIban,
  missingFromError,
  quoteFromError,
  requestGuestTotalCents,
  stayErrorCode,
  type AcceptMethod,
  type AcceptStayResult,
  type BookingRequestMessage,
} from '../../services/bookings.service';
import { stayErrorMessage } from '../../screens/bookings/stayUi';
import { sheetStyles } from './ReviewSheet';

export interface HostAcceptSheetProps {
  visible: boolean;
  request: BookingRequestMessage | null;
  /** Nome dell'ospite (titolo); se assente si usa sender della richiesta. */
  guestName?: string | null;
  onClose: () => void;
  /**
   * Fine del flusso: accepted=true con l'esito del server; accepted=false se la richiesta risulta
   * già gestita o le date non sono più libere (ricaricare la lista).
   */
  onDone: (outcome: { accepted: boolean; result?: AcceptStayResult }) => void;
  /** Apre la configurazione dei pagamenti (AccountPayouts). */
  onOpenPayouts?: () => void;
}

type PayoutState =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'not_ready'; missing: string[]; approvalStatus?: PayoutApprovalStatus }
  | { kind: 'unknown' };

export function HostAcceptSheet({ visible, request, guestName, onClose, onDone, onOpenPayouts }: HostAcceptSheetProps) {
  const { isDark } = useTheme();
  const { locale, t } = useRevenueI18n();
  const [payout, setPayout] = useState<PayoutState>({ kind: 'loading' });
  const [method, setMethod] = useState<AcceptMethod>('stripe');
  const [iban, setIban] = useState('');
  const [ibanError, setIbanError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const requestId = request?.id ?? null;

  // Stato pulito e lettura dei pagamenti online a ogni apertura
  useEffect(() => {
    if (!visible || !requestId) return;
    let cancelled = false;
    setIban('');
    setIbanError(null);
    setError(null);
    setSending(false);
    setPayout({ kind: 'loading' });
    setMethod('stripe');
    getConnectStatus()
      .then((status) => {
        if (cancelled) return;
        if (status.ready) {
          setPayout({ kind: 'ready' });
          setMethod('stripe');
        } else {
          setPayout({ kind: 'not_ready', missing: status.missing, approvalStatus: status.approvalStatus });
          setMethod('offline');
        }
      })
      .catch(() => {
        // Stato non leggibile: si lascia scegliere, decide il server (409 host_not_ready)
        if (!cancelled) setPayout({ kind: 'unknown' });
      });
    return () => {
      cancelled = true;
    };
  }, [visible, requestId]);

  if (!request) return null;

  const req: BookingRequestMessage = request;
  const data = req.data;
  const name = guestName?.trim() || req.sender?.full_name || req.sender?.username || '';
  const totalCents = requestGuestTotalCents(data);
  const stripeBlocked = payout.kind === 'not_ready';

  const finishAccepted = (result: AcceptStayResult) => {
    Alert.alert(
      t('stays.acceptDoneTitle'),
      result.method === 'stripe' ? t('stays.acceptDoneStripe') : t('stays.acceptDoneOffline')
    );
    onDone({ accepted: true, result });
  };

  const send = async (confirmReprice: boolean) => {
    if (sending) return;
    setError(null);
    const cleanIban = iban.replace(/\s+/g, '').toUpperCase();
    if (method === 'offline') {
      if (!cleanIban) {
        setIbanError(t('stays.acceptIbanRequired'));
        return;
      }
      if (!isPlausibleIban(cleanIban)) {
        setIbanError(t('stays.acceptIbanInvalid'));
        return;
      }
    }
    if (method === 'stripe' && stripeBlocked) {
      setError(t('stays.acceptStripeNotReady'));
      return;
    }
    setIbanError(null);
    setSending(true);
    try {
      const result = await BookingsService.acceptStay({
        messageId: req.id,
        method,
        iban: method === 'offline' ? cleanIban : undefined,
        confirmReprice,
      });
      finishAccepted(result);
    } catch (err) {
      const code = stayErrorCode(err);
      if (code === 'conflict' && !confirmReprice) {
        const quote = quoteFromError(err);
        if (quote) {
          Alert.alert(
            t('stays.acceptRepriceTitle'),
            t('stays.acceptRepriceBody', {
              total: formatEuroCents(quote.guestTotalCents, locale),
              old: formatEuroCents(totalCents, locale),
            }),
            [
              { text: t('common.cancel'), style: 'cancel' },
              { text: t('stays.acceptRepriceConfirm'), onPress: () => void send(true) },
            ]
          );
        } else {
          setError(stayErrorMessage(err, t));
        }
      } else if (code === 'host_not_ready') {
        const missing = missingFromError(err);
        setPayout({ kind: 'not_ready', missing: missing.length > 0 ? missing : ['account'] });
        setMethod('offline');
        setError(t('stays.acceptStripeNotReady'));
      } else if (code === 'already_handled' || code === 'dates_taken') {
        Alert.alert(t('stays.acceptTitle'), stayErrorMessage(err, t));
        onDone({ accepted: false });
      } else if (code === 'validation' && method === 'offline') {
        setIbanError(stayErrorMessage(err, t));
      } else {
        setError(stayErrorMessage(err, t));
      }
    } finally {
      setSending(false);
    }
  };

  const bg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const border = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)';
  const inputBg = isDark ? theme.colors.dark.tertiaryBackground : theme.colors.light.secondaryBackground;
  const nights = data.nights ?? 0;

  const methodRow = (value: AcceptMethod, label: string, hint: string, disabled: boolean) => {
    const selected = method === value;
    return (
      <TouchableOpacity
        key={value}
        style={[
          styles.methodRow,
          { borderColor: selected ? theme.colors.primary.blue : border },
          selected && styles.methodRowSelected,
          disabled && styles.methodRowDisabled,
        ]}
        onPress={() => {
          setMethod(value);
          setError(null);
        }}
        disabled={sending}
        activeOpacity={0.75}
        accessibilityRole="radio"
        accessibilityState={{ selected, disabled }}
      >
        <Ionicons
          name={selected ? 'radio-button-on' : 'radio-button-off'}
          size={20}
          color={selected ? theme.colors.primary.blue : secondary}
        />
        <View style={styles.methodBody}>
          <Text style={[styles.methodLabel, { color: textColor }]}>{label}</Text>
          <Text style={[styles.methodHint, { color: secondary }]}>{hint}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={[styles.sheet, { backgroundColor: bg }]}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: textColor }]} numberOfLines={1}>
              {t('stays.acceptTitle')}
            </Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={24} color={textColor} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={[styles.summary, { borderColor: border }]}>
              {name ? (
                <Text style={[styles.summaryTitle, { color: textColor }]}>{t('stays.acceptRequestFrom', { name })}</Text>
              ) : null}
              {data.property_name ? (
                <Text style={[styles.summaryLine, { color: secondary }]}>{data.property_name}</Text>
              ) : null}
              <Text style={[styles.summaryLine, { color: secondary }]}>
                {formatDateIt(data.check_in)} → {formatDateIt(data.check_out)}
                {nights > 0 ? ` · ${nights === 1 ? t('stays.nightsOne') : t('stays.nightsMany', { count: nights })}` : ''}
                {` · ${data.guests === 1 ? t('stays.guestsOne') : t('stays.guestsMany', { count: data.guests })}`}
              </Text>
              <View style={styles.totalRow}>
                <Text style={[styles.summaryLine, { color: textColor }]}>{t('stays.acceptGuestPays')}</Text>
                <Text style={[styles.totalValue, { color: textColor }]}>{formatEuroCents(totalCents, locale)}</Text>
              </View>
            </View>

            <Text style={[styles.sectionLabel, { color: textColor }]}>{t('stays.acceptMethodTitle')}</Text>
            {payout.kind === 'loading' ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={theme.colors.primary.blue} />
                <Text style={[styles.methodHint, { color: secondary, marginLeft: theme.spacing.sm }]}>
                  {t('stays.acceptCheckingPayouts')}
                </Text>
              </View>
            ) : null}
            {methodRow('stripe', t('stays.acceptMethodStripe'), t('stays.acceptMethodStripeHint'), stripeBlocked)}
            {payout.kind === 'not_ready' ? (
              <PayoutGateNotice
                missing={payout.missing}
                approvalStatus={payout.approvalStatus}
                actionLabel={onOpenPayouts ? t('stays.acceptOpenPayouts') : undefined}
                onAction={onOpenPayouts}
                style={styles.gate}
              />
            ) : null}
            {methodRow('offline', t('stays.acceptMethodOffline'), t('stays.acceptMethodOfflineHint'), false)}

            {method === 'offline' ? (
              <>
                <Text style={[styles.sectionLabel, { color: textColor }]}>{t('stays.acceptIbanLabel')}</Text>
                <TextInput
                  style={[
                    styles.ibanInput,
                    { backgroundColor: inputBg, color: textColor, borderColor: ibanError ? theme.colors.error : border },
                  ]}
                  placeholder={t('stays.acceptIbanPlaceholder')}
                  placeholderTextColor={secondary}
                  value={iban}
                  onChangeText={(v) => {
                    setIban(v.toUpperCase());
                    setIbanError(null);
                  }}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={42}
                  editable={!sending}
                />
                {ibanError ? <Text style={[styles.fieldError, { color: theme.colors.error }]}>{ibanError}</Text> : null}
                <Text style={[styles.methodHint, { color: secondary, marginTop: theme.spacing.sm }]}>
                  {t('stays.acceptOfflineCommissionNote')}
                </Text>
              </>
            ) : null}

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
                <Text style={[styles.errorText, { color: theme.colors.error }]}>{error}</Text>
              </View>
            ) : null}

            <Button
              onPress={() => void send(false)}
              loading={sending}
              disabled={payout.kind === 'loading' || (method === 'stripe' && stripeBlocked)}
              style={styles.fullButton}
            >
              {method === 'stripe' ? t('stays.acceptConfirmStripe') : t('stays.acceptConfirmOffline')}
            </Button>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  ...sheetStyles,
  summary: { borderWidth: 1, borderRadius: theme.borderRadius.lg, padding: theme.spacing.md, marginBottom: theme.spacing.md },
  summaryTitle: { ...theme.typography.headline, marginBottom: 2 },
  summaryLine: { ...theme.typography.subheadline, marginTop: 2 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: theme.spacing.sm },
  totalValue: { ...theme.typography.headline, fontWeight: '700' },
  sectionLabel: { ...theme.typography.subheadline, fontWeight: '600', marginTop: theme.spacing.md, marginBottom: theme.spacing.sm },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.md,
    paddingVertical: 12,
    paddingHorizontal: theme.spacing.md,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.sm,
  },
  methodRowSelected: { backgroundColor: 'rgba(79,70,229,0.08)' },
  methodRowDisabled: { opacity: 0.6 },
  methodBody: { flex: 1 },
  methodLabel: { ...theme.typography.body, fontWeight: '600' },
  methodHint: { ...theme.typography.footnote, marginTop: 2 },
  gate: { marginTop: 0, marginBottom: theme.spacing.sm },
  ibanInput: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    letterSpacing: 1,
    ...theme.typography.body,
  },
  fieldError: { ...theme.typography.footnote, marginTop: theme.spacing.xs },
  loadingRow: { flexDirection: 'row', alignItems: 'center', marginBottom: theme.spacing.sm },
});

export default HostAcceptSheet;
