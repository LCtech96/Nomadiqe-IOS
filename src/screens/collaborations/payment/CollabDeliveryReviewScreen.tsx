/**
 * Verifica della consegna da parte dell'host (P5, SPEC §6.3 / §6.7 / §6.8).
 * Rotta 'CollabDeliveryReview' (stack Profilo) registrata in navigation/revenueRoutes.tsx; aperta dal
 * dettaglio della collaborazione e dal link delle notifiche (/collaborations/<id>/delivery/review).
 *
 * POST /api/collaborations/[id]/delivery/review:
 *   { action: 'confirm' }                 → la cauzione viene rimborsata al creator
 *   { action: 'dispute', reason }         → motivo 3–1000 caratteri; oltre il massimo decide l'assistenza
 *   { action: 'extend', days }            → proroga della scadenza (totale ≤ max_extension_days)
 * Se l'host non risponde, la consegna si conferma da sola dopo N giorni.
 */

import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { theme } from '../../../theme';
import { useRevenueI18n } from '../../../i18n/revenue';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import {
  canReviewCollabDelivery,
  collabPaymentErrorMessage,
  formatCollabPayDate,
  isCollabPaymentPaidLike,
  reviewCollabDelivery,
  type DeliveryReviewAction,
} from '../../../services/collabPayments.service';
import CollabPaymentCard, { collabDeliveryStatusInfo } from '../../../components/collaborations/CollabPaymentCard';
import {
  EmptyState,
  Notice,
  ScreenHeader,
  StatusPill,
  bookingStyles,
  useBookingPalette,
} from '../../bookings/bookingUi';
import { CollabActionButton } from '../collabUi';
import { DeliveredItems } from './CollabDeliveryScreen';
import { useCollabPaymentData } from './useCollabPaymentData';

type Panel = 'none' | 'dispute' | 'extend';

export default function CollabDeliveryReviewScreen({ navigation, route }: RevenueScreenProps<'CollabDeliveryReview'>) {
  const { t, locale } = useRevenueI18n();
  const p = useBookingPalette();
  const collabId = route.params.collaborationId;
  const { data, loading, refreshing, error, reload } = useCollabPaymentData(collabId, true);
  const [panel, setPanel] = useState<Panel>('none');
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState<DeliveryReviewAction | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  const payment = data?.payment ?? null;
  const side = data?.side ?? null;
  const items = data?.items ?? [];

  const maxExt = payment?.maxExtensionDays ?? null;
  const extLeft = maxExt !== null && payment ? Math.max(0, maxExt - payment.extensionDaysTotal) : null;
  const maxDisputes = payment?.maxHostDisputes ?? null;
  const disputesLeft = maxDisputes !== null && payment ? Math.max(0, maxDisputes - payment.disputeCount) : null;

  const send = async (action: DeliveryReviewAction) => {
    setFormError(null);
    setDone(null);
    const body: { action: DeliveryReviewAction; reason?: string; days?: number } = { action };
    if (action === 'dispute') {
      const r = reason.trim();
      if (r.length < 3 || r.length > 1000) {
        setFormError(t('collab.errReasonRequired'));
        return;
      }
      body.reason = r;
    }
    if (action === 'extend') {
      const n = Number(days.trim());
      if (!Number.isInteger(n) || n < 1 || (extLeft !== null && n > extLeft)) {
        setFormError(t('collab.errDays'));
        return;
      }
      body.days = n;
    }
    setBusy(action);
    try {
      await reviewCollabDelivery(collabId, body);
      setDone(
        action === 'confirm'
          ? t('collab.reviewConfirmed')
          : action === 'dispute'
            ? t('collab.reviewDisputed')
            : t('collab.reviewExtended')
      );
      setPanel('none');
      setReason('');
      setDays('');
      await reload('silent');
    } catch (err) {
      setFormError(collabPaymentErrorMessage(err, t));
    } finally {
      setBusy(null);
    }
  };

  const askConfirm = () => {
    Alert.alert(t('collab.reviewConfirm'), t('collab.reviewConfirmAsk'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.confirm'), onPress: () => void send('confirm') },
    ]);
  };

  let content: React.ReactNode;
  if (loading && !data) {
    content = (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  } else if (error && !data) {
    content = (
      <>
        <EmptyState icon="alert-circle-outline" text={error} />
        <CollabActionButton label={t('common.retry')} icon="refresh" variant="outline" onPress={() => void reload('initial')} />
      </>
    );
  } else if (!payment || payment.depositCents <= 0) {
    content = <EmptyState icon="shield-checkmark-outline" text={t('collab.notAvailable')} />;
  } else if (side !== 'host') {
    content = (
      <>
        <EmptyState icon="person-outline" text={t('collab.onlyHost')} />
        {side === 'creator' ? (
          <CollabActionButton
            label={t('collab.openDelivery')}
            icon="cloud-upload-outline"
            onPress={() => navigation.replace('CollabDelivery', { collaborationId: collabId })}
          />
        ) : null}
      </>
    );
  } else if (!isCollabPaymentPaidLike(payment)) {
    // non ancora pagata: "In attesa del pagamento del creator"
    content = <CollabPaymentCard payment={payment} side={side} />;
  } else {
    const reviewable = canReviewCollabDelivery(payment);
    const canExtend =
      payment.status === 'paid' && payment.deliveryStatus !== 'confirmed' && (extLeft === null || extLeft > 0);
    const delivery = collabDeliveryStatusInfo(payment.deliveryStatus, t);
    const anyBusy = busy !== null;

    content = (
      <>
        {done ? (
          <Notice tone="success" icon="checkmark-circle-outline">
            {done}
          </Notice>
        ) : null}

        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <View style={styles.pillRow}>
            <StatusPill label={delivery.label} tone={delivery.tone} />
          </View>
          <Text style={[styles.body, { color: p.text }]}>{t('collab.reviewIntro')}</Text>
          {payment.deliveryDeadlineAt && payment.deliveryStatus !== 'confirmed' ? (
            <Text style={[styles.strong, { color: p.text }]}>
              {t('collab.deliveryDeadline', { deadline: formatCollabPayDate(payment.deliveryDeadlineAt, locale) })}
            </Text>
          ) : null}
        </View>

        {reviewable && payment.autoConfirmAt ? (
          <Notice tone="info" icon="timer-outline">
            {t('collab.reviewAutoConfirm', { date: formatCollabPayDate(payment.autoConfirmAt, locale, true) })}
          </Notice>
        ) : null}
        {payment.adminReviewRequired ? (
          <Notice tone="info" icon="people-outline">
            {t('collab.adminReview')}
          </Notice>
        ) : null}
        {payment.disputeOpen ? (
          <Notice tone="error" icon="alert-circle-outline">
            {t('collab.disputeOpenNote')}
          </Notice>
        ) : null}

        {items.length > 0 ? (
          <DeliveredItems title={t('collab.items')} items={items} t={t} />
        ) : (
          <Notice tone="neutral" icon="document-outline">
            {t('collab.reviewNothing')}
          </Notice>
        )}

        {payment.deliveryStatus === 'disputed' && payment.disputeReason ? (
          <Notice tone="warning" icon="chatbubble-ellipses-outline">
            {t('collab.disputeReason', { reason: payment.disputeReason })}
          </Notice>
        ) : null}

        {formError ? <Text style={[styles.error, { color: theme.colors.error }]}>{formError}</Text> : null}

        {reviewable ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <CollabActionButton
              label={t('collab.reviewConfirm')}
              icon="checkmark-done-outline"
              variant="success"
              onPress={askConfirm}
              loading={busy === 'confirm'}
              disabled={anyBusy}
            />
            <Text style={[styles.hint, { color: p.secondary }]}>{t('collab.reviewConfirmHint')}</Text>
          </View>
        ) : null}

        {reviewable || canExtend ? (
          <View style={styles.panelButtons}>
            {reviewable ? (
              <View style={styles.flex1}>
                <CollabActionButton
                  label={t('collab.reviewDispute')}
                  icon="alert-circle-outline"
                  variant={panel === 'dispute' ? 'yellow' : 'outline'}
                  onPress={() => setPanel(panel === 'dispute' ? 'none' : 'dispute')}
                  disabled={anyBusy}
                />
              </View>
            ) : null}
            {reviewable && canExtend ? <View style={styles.gap} /> : null}
            {canExtend ? (
              <View style={styles.flex1}>
                <CollabActionButton
                  label={t('collab.reviewExtend')}
                  icon="calendar-outline"
                  variant={panel === 'extend' ? 'yellow' : 'outline'}
                  onPress={() => setPanel(panel === 'extend' ? 'none' : 'extend')}
                  disabled={anyBusy}
                />
              </View>
            ) : null}
          </View>
        ) : null}

        {panel === 'dispute' && reviewable ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card, marginTop: theme.spacing.md }]}>
            <Text style={[styles.label, { color: p.text }]}>{t('collab.reviewDisputeReason')}</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder={t('collab.reviewDisputePlaceholder')}
              placeholderTextColor={p.secondary}
              multiline
              maxLength={1000}
              editable={!anyBusy}
              style={[styles.input, styles.inputMultiline, { color: p.text, borderColor: p.border }]}
            />
            {disputesLeft !== null ? (
              <Text style={[styles.hint, { color: p.secondary }]}>
                {disputesLeft > 0 ? t('collab.reviewDisputeLeft', { left: disputesLeft }) : t('collab.reviewDisputeLast')}
              </Text>
            ) : null}
            <CollabActionButton
              label={t('collab.reviewSend')}
              icon="send-outline"
              onPress={() => void send('dispute')}
              loading={busy === 'dispute'}
              disabled={anyBusy}
            />
          </View>
        ) : null}

        {panel === 'extend' && canExtend ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card, marginTop: theme.spacing.md }]}>
            <Text style={[styles.label, { color: p.text }]}>{t('collab.reviewExtendDays')}</Text>
            <TextInput
              value={days}
              onChangeText={(v) => setDays(v.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              maxLength={3}
              editable={!anyBusy}
              style={[styles.input, styles.inputDays, { color: p.text, borderColor: p.border }]}
            />
            {extLeft !== null ? (
              <Text style={[styles.hint, { color: p.secondary }]}>{t('collab.reviewExtendLeft', { days: extLeft })}</Text>
            ) : null}
            <CollabActionButton
              label={t('collab.reviewSend')}
              icon="send-outline"
              onPress={() => void send('extend')}
              loading={busy === 'extend'}
              disabled={anyBusy}
            />
          </View>
        ) : null}

        {!reviewable && !canExtend && payment.deliveryStatus !== 'confirmed' ? (
          <Text style={[styles.hint, { color: p.secondary }]}>{t('collab.reviewClosed')}</Text>
        ) : null}
        {extLeft === 0 && payment.status === 'paid' && payment.deliveryStatus !== 'confirmed' ? (
          <Text style={[styles.hint, { color: p.secondary }]}>{t('collab.reviewExtendNone')}</Text>
        ) : null}

        <View style={styles.cardGap} />
        <CollabPaymentCard payment={payment} side={side} />
      </>
    );
  }

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('collab.deliveryReviewScreenTitle')} onBack={goBack} />
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload('refresh')} />}
      >
        {content}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  gap: { width: theme.spacing.sm },
  cardGap: { height: theme.spacing.md },
  loading: { paddingVertical: theme.spacing['4xl'], alignItems: 'center' },
  pillRow: { flexDirection: 'row', marginBottom: theme.spacing.sm },
  body: { ...theme.typography.subheadline },
  strong: { ...theme.typography.subheadline, fontWeight: '600', marginTop: theme.spacing.sm },
  hint: { ...theme.typography.footnote, marginTop: theme.spacing.xs },
  error: { ...theme.typography.footnote, marginBottom: theme.spacing.sm },
  panelButtons: { flexDirection: 'row', alignItems: 'center' },
  label: { ...theme.typography.subheadline, fontWeight: '600', marginBottom: theme.spacing.xs },
  input: {
    ...theme.typography.subheadline,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  inputDays: { width: 96 },
});
