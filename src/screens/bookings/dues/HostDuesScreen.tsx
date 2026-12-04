/**
 * Commissioni da saldare (rotta 'AccountHostDues', stack Profilo; SPEC §5.5/§5.6).
 * Commissioni Nomadiqe sulle prenotazioni che gli ospiti hanno pagato all'host con bonifico.
 *   GET  /api/host/dues                         → elenco (colonne di host_commission_dues)
 *   POST /api/host/dues/[id]/checkout           → pagamento con carta (foglio, kind 'stay_due')
 *   POST /api/host/dues/[id]/bank-transfer      → "Ho fatto un bonifico" { reference ≤ 140 }
 * "Scaduta" è derivato (due, oltre scadenza + tolleranza, nessun bonifico dichiarato).
 * È un pagamento tra aziende per un servizio reale (intermediazione di soggiorni): niente IAP.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../../theme';
import { useTheme } from '../../../contexts/ThemeContext';
import { Button } from '../../../components/ui/Button';
import { sheetStyles } from '../../../components/bookings/ReviewSheet';
import { formatEuroCents, useRevenueI18n } from '../../../i18n/revenue';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import { BookingsService, formatDateIt, payHostDue, type HostDue } from '../../../services/bookings.service';
import { EmptyState, Notice, ScreenHeader, SectionTitle, StatusPill, bookingStyles, useBookingPalette } from '../bookingUi';
import { checkoutOutcomeMessage, dueStatusInfo, formatDateOnly, stayErrorMessage } from '../stayUi';

const REFERENCE_MAX = 140;

export default function HostDuesScreen({ navigation }: RevenueScreenProps<'AccountHostDues'>) {
  const { locale, t } = useRevenueI18n();
  const p = useBookingPalette();
  const [dues, setDues] = useState<HostDue[]>([]);
  const [graceDays, setGraceDays] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [declareFor, setDeclareFor] = useState<HostDue | null>(null);

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  const load = useCallback(async () => {
    try {
      const summary = await BookingsService.getHostDues();
      setDues(summary.dues);
      setGraceDays(summary.graceDays);
      setError(null);
    } catch (err) {
      setError(stayErrorMessage(err, t, t('stays.duesLoadError')));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = () => {
    setRefreshing(true);
    void load();
  };

  const payByCard = async (due: HostDue) => {
    if (busyId) return;
    setBusyId(due.id);
    try {
      const result = await payHostDue(due.id);
      const msg = checkoutOutcomeMessage(result, t);
      if (msg.ok) Alert.alert(t('common.paymentSuccess'), t('stays.duePaid'));
      else if (result.outcome !== 'dismissed' || msg.message) Alert.alert(msg.title, msg.message || undefined);
    } catch (err) {
      Alert.alert(t('common.paymentOpenError'), stayErrorMessage(err, t));
    } finally {
      setBusyId(null);
      void load();
    }
  };

  const open = dues.filter((d) => d.status === 'due');
  const history = dues.filter((d) => d.status !== 'due');

  const renderDue = (due: HostDue) => {
    const info = dueStatusInfo(due, graceDays, t);
    const dates =
      due.check_in && due.check_out ? `${formatDateIt(due.check_in)} → ${formatDateIt(due.check_out)}` : null;
    const claimPending = due.cancel_claim_status === 'pending';
    const canAct = due.status === 'due' && !claimPending && !due.dispute_open;
    return (
      <View key={due.id} style={[bookingStyles.card, { backgroundColor: p.card }]}>
        <View style={bookingStyles.cardTopRow}>
          <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={2}>
            {due.property_name || (dates ? t('stays.dueBookingLine', { dates }) : t('stays.hostDuesTitle'))}
          </Text>
          <StatusPill label={info.label} tone={info.tone} />
        </View>
        {due.property_name && dates ? (
          <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>{t('stays.dueBookingLine', { dates })}</Text>
        ) : null}
        <Text style={[styles.amount, { color: p.text }]}>{formatEuroCents(due.amount_cents, locale)}</Text>
        <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
          {t('stays.dueAmountLine', {
            percent: String(due.percent).replace('.', locale === 'it' ? ',' : '.'),
            base: formatEuroCents(due.base_cents, locale),
          })}
        </Text>
        {due.status === 'due' && due.due_at ? (
          <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
            {t('stays.dueDueAt', { date: formatDateOnly(due.due_at, locale) })}
          </Text>
        ) : null}
        {due.status === 'paid' && due.paid_at ? (
          <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
            {t('stays.paidOn', { date: formatDateOnly(due.paid_at, locale) })}
          </Text>
        ) : null}
        {due.status === 'due' && due.declared_at ? (
          <View style={styles.noticeWrap}>
            <Notice icon="time-outline" tone="info">
              {t('stays.dueDeclared', { date: formatDateOnly(due.declared_at, locale) })}
            </Notice>
          </View>
        ) : null}
        {claimPending && due.status === 'due' ? (
          <View style={styles.noticeWrap}>
            <Notice icon="help-circle-outline" tone="neutral">
              {t('stays.dueClaimPending')}
            </Notice>
          </View>
        ) : null}
        {due.dispute_open ? (
          <View style={styles.noticeWrap}>
            <Notice icon="alert-circle-outline" tone="warning">
              {t('stays.dueDisputeOpen')}
            </Notice>
          </View>
        ) : null}
        {canAct ? (
          <View style={bookingStyles.actionsRow}>
            <Button
              size="sm"
              style={bookingStyles.flex1}
              onPress={() => void payByCard(due)}
              loading={busyId === due.id}
              disabled={busyId !== null && busyId !== due.id}
            >
              {t('stays.duePayCard')}
            </Button>
            {!due.declared_at ? (
              <Button
                size="sm"
                variant="outline"
                style={bookingStyles.flex1}
                onPress={() => setDeclareFor(due)}
                disabled={busyId !== null}
              >
                {t('stays.dueDeclareTransfer')}
              </Button>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('stays.hostDuesTitle')} onBack={goBack} />
      {loading ? (
        <View style={bookingStyles.centered}>
          <ActivityIndicator color={theme.colors.primary.blue} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={bookingStyles.scroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          <Text style={[styles.intro, { color: p.secondary }]}>{t('stays.duesIntro')}</Text>
          {error ? (
            <Notice icon="alert-circle-outline" tone="error">
              {error}
            </Notice>
          ) : null}
          {!error && dues.length === 0 ? <EmptyState icon="receipt-outline" text={t('stays.hostDuesEmpty')} /> : null}
          {open.length > 0 ? (
            <>
              <SectionTitle>{t('stays.duesOpen')}</SectionTitle>
              {open.map(renderDue)}
            </>
          ) : null}
          {history.length > 0 ? (
            <>
              <SectionTitle>{t('stays.duesHistory')}</SectionTitle>
              {history.map(renderDue)}
            </>
          ) : null}
        </ScrollView>
      )}
      <DeclareTransferModal
        due={declareFor}
        onClose={() => setDeclareFor(null)}
        onDone={() => {
          setDeclareFor(null);
          void load();
        }}
      />
    </SafeAreaView>
  );
}

function DeclareTransferModal({ due, onClose, onDone }: { due: HostDue | null; onClose: () => void; onDone: () => void }) {
  const { isDark } = useTheme();
  const { t } = useRevenueI18n();
  const [reference, setReference] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dueId = due?.id ?? null;

  useEffect(() => {
    setReference('');
    setSending(false);
    setError(null);
  }, [dueId]);

  const submit = async () => {
    if (!dueId || sending) return;
    const clean = reference.trim();
    if (!clean) {
      setError(t('stays.dueDeclareRequired'));
      return;
    }
    setSending(true);
    setError(null);
    try {
      await BookingsService.declareDueBankTransfer(dueId, clean);
      Alert.alert(t('stays.dueDeclareTitle'), t('stays.dueDeclareDone'));
      onDone();
    } catch (err) {
      setError(stayErrorMessage(err, t));
    } finally {
      setSending(false);
    }
  };

  const bg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const border = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)';
  const inputBg = isDark ? theme.colors.dark.tertiaryBackground : theme.colors.light.secondaryBackground;

  return (
    <Modal visible={!!due} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={sheetStyles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={sheetStyles.backdrop} activeOpacity={1} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={[sheetStyles.sheet, { backgroundColor: bg }]}>
          <View style={sheetStyles.sheetHeader}>
            <Text style={[sheetStyles.sheetTitle, { color: textColor }]}>{t('stays.dueDeclareTitle')}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={24} color={textColor} />
            </TouchableOpacity>
          </View>
          <Text style={[sheetStyles.subtitle, { color: secondary }]}>{t('stays.dueDeclareBody')}</Text>
          <TextInput
            style={[sheetStyles.input, { backgroundColor: inputBg, color: textColor, borderColor: border }]}
            placeholder={t('stays.dueDeclarePlaceholder')}
            placeholderTextColor={secondary}
            value={reference}
            onChangeText={(v) => {
              setReference(v);
              setError(null);
            }}
            maxLength={REFERENCE_MAX}
            autoCorrect={false}
            editable={!sending}
          />
          {error ? (
            <View style={sheetStyles.errorBox}>
              <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
              <Text style={[sheetStyles.errorText, { color: theme.colors.error }]}>{error}</Text>
            </View>
          ) : null}
          <Button onPress={() => void submit()} loading={sending} style={sheetStyles.fullButton}>
            {t('stays.dueDeclareSubmit')}
          </Button>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  intro: { ...theme.typography.footnote, marginBottom: theme.spacing.md },
  amount: { ...theme.typography.title3, fontWeight: '700', marginTop: theme.spacing.sm },
  noticeWrap: { marginTop: theme.spacing.sm },
});
