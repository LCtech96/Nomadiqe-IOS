/**
 * Riquadro "Quota di servizio e cauzione" di una collaborazione (P5, SPEC §6.6 / §6.8).
 *
 *  - da pagare (riga `unpaid` o supplemento `deposit_topup` `unpaid`):
 *      creator → importi, spiegazione della cauzione, "Paga entro il …", pulsante Paga;
 *      host    → "In attesa del pagamento del creator (entro il …)".
 *  - pagato  → stato del pagamento e della consegna, scadenza, rimborsi, link alla consegna.
 *  - annullato (void) → motivo.
 * Gli importi arrivano dal server (SPEC §0.2): qui si mostrano soltanto.
 */

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { formatEuroCents, useRevenueI18n, type RevenueKey, type RevenueT } from '../../i18n/revenue';
import {
  canReviewCollabDelivery,
  canSubmitCollabDelivery,
  formatCollabPayDate,
  isCollabPaymentPaidLike,
  type CollabDeliveryStatus,
  type CollabPaymentInfo,
  type CollabPaymentStatus,
  type CollabSide,
} from '../../services/collabPayments.service';
import { InfoRow, Notice, StatusPill, useBookingPalette, type Tone } from '../../screens/bookings/bookingUi';
import { CollabActionButton } from '../../screens/collaborations/collabUi';
import DepositExplainer from './DepositExplainer';

const STATUS_INFO: Record<CollabPaymentStatus, { key: RevenueKey; tone: Tone }> = {
  quoted: { key: 'collab.statusQuoted', tone: 'neutral' },
  unpaid: { key: 'collab.statusUnpaid', tone: 'warning' },
  paid: { key: 'collab.statusPaid', tone: 'success' },
  refund_pending: { key: 'collab.statusRefundPending', tone: 'info' },
  refunded: { key: 'collab.statusRefunded', tone: 'success' },
  refund_failed: { key: 'collab.statusRefundFailed', tone: 'error' },
  forfeit_pending: { key: 'collab.statusForfeitPending', tone: 'warning' },
  forfeited: { key: 'collab.statusForfeited', tone: 'error' },
  settled: { key: 'collab.statusSettled', tone: 'neutral' },
  void: { key: 'collab.statusVoid', tone: 'neutral' },
};

const DELIVERY_INFO: Record<CollabDeliveryStatus, { key: RevenueKey; tone: Tone }> = {
  awaiting: { key: 'collab.deliveryAwaiting', tone: 'warning' },
  submitted: { key: 'collab.deliverySubmitted', tone: 'info' },
  disputed: { key: 'collab.deliveryDisputed', tone: 'error' },
  confirmed: { key: 'collab.deliveryConfirmed', tone: 'success' },
  missed: { key: 'collab.deliveryMissed', tone: 'error' },
};

/** Etichetta + colore dello stato del pagamento. */
export function collabPaymentStatusInfo(status: CollabPaymentStatus, t: RevenueT): { label: string; tone: Tone } {
  const info = STATUS_INFO[status];
  return { label: t(info.key), tone: info.tone };
}

/** Etichetta + colore dello stato della consegna. */
export function collabDeliveryStatusInfo(status: CollabDeliveryStatus, t: RevenueT): { label: string; tone: Tone } {
  const info = DELIVERY_INFO[status];
  return { label: t(info.key), tone: info.tone };
}

function nightsLabel(nights: number, t: RevenueT): string {
  return nights === 1 ? t('collab.nightsOne') : t('collab.nights', { nights });
}

export interface CollabPaymentCardProps {
  payment: CollabPaymentInfo;
  /** lato dell'utente: il creator paga e consegna, l'host aspetta e verifica */
  side: CollabSide | null;
  /** pulsante "Paga" (solo creator, riga pagabile) */
  onPay?: () => void;
  /** "Consegna i contenuti" / "Vedi la consegna" (creator) */
  onOpenDelivery?: () => void;
  /** "Verifica la consegna" / "Vedi la consegna" (host) */
  onOpenReview?: () => void;
  /** pulsante Paga in caricamento */
  busy?: boolean;
  /** senza titolo e senza bordo (dentro un'altra card) */
  embedded?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function CollabPaymentCard({
  payment,
  side,
  onPay,
  onOpenDelivery,
  onOpenReview,
  busy = false,
  embedded = false,
  style,
}: CollabPaymentCardProps) {
  const { t, locale } = useRevenueI18n();
  const p = useBookingPalette();
  const money = (cents: number) => formatEuroCents(cents, locale);
  const date = (iso: string | null) => formatCollabPayDate(iso, locale);

  const isTopup = payment.payable && payment.payableIsTopup;
  const title = isTopup ? t('collab.topupTitle') : t('collab.paymentCardTitle');
  const statusInfo = payment.payable
    ? collabPaymentStatusInfo('unpaid', t)
    : collabPaymentStatusInfo(payment.status, t);

  return (
    <View style={[embedded ? null : [styles.card, { backgroundColor: p.card }], style]}>
      <View style={styles.topRow}>
        <Ionicons name="shield-checkmark-outline" size={20} color={theme.colors.primary.blue} style={styles.titleIcon} />
        <Text style={[styles.title, { color: p.text }]} numberOfLines={2}>
          {title}
        </Text>
        <StatusPill label={statusInfo.label} tone={statusInfo.tone} />
      </View>

      {payment.payable ? (
        <PayableBody
          payment={payment}
          side={side}
          onPay={onPay}
          busy={busy}
          t={t}
          money={money}
          date={date}
        />
      ) : payment.status === 'void' ? (
        <VoidBody payment={payment} t={t} />
      ) : isCollabPaymentPaidLike(payment) ? (
        <PaidBody
          payment={payment}
          side={side}
          onOpenDelivery={onOpenDelivery}
          onOpenReview={onOpenReview}
          t={t}
          money={money}
          date={date}
        />
      ) : (
        <Breakdown payment={payment} t={t} money={money} />
      )}
    </View>
  );
}

function Breakdown({
  payment,
  t,
  money,
  includePaidTopups = false,
}: {
  payment: CollabPaymentInfo;
  t: RevenueT;
  money: (cents: number) => string;
  includePaidTopups?: boolean;
}) {
  const paidTopups = includePaidTopups ? payment.topups.filter((x) => isCollabPaymentPaidLike(x)) : [];
  const topupTotal = paidTopups.reduce((sum, x) => sum + x.totalCents, 0);
  return (
    <View style={styles.rows}>
      <InfoRow label={t('collab.fee')} value={money(payment.feeCents)} />
      {payment.depositCents > 0 ? (
        <InfoRow
          label={payment.nights > 0 ? `${t('collab.deposit')} · ${nightsLabel(payment.nights, t)}` : t('collab.deposit')}
          value={money(payment.depositCents)}
        />
      ) : null}
      {paidTopups.map((x, i) => (
        <InfoRow
          key={`${x.id}-${i}`}
          label={`${t('collab.topupTitle')} · ${nightsLabel(x.nights, t)}`}
          value={money(x.totalCents)}
        />
      ))}
      <InfoRow label={t('collab.total')} value={money(payment.totalCents + topupTotal)} strong />
    </View>
  );
}

function PayableBody({
  payment,
  side,
  onPay,
  busy,
  t,
  money,
  date,
}: {
  payment: CollabPaymentInfo;
  side: CollabSide | null;
  onPay?: () => void;
  busy: boolean;
  t: RevenueT;
  money: (cents: number) => string;
  date: (iso: string | null) => string;
}) {
  const p = useBookingPalette();
  const due = payment.payableDueAt;

  if (side !== 'creator') {
    return (
      <View style={styles.section}>
        <Notice icon="hourglass-outline" tone="warning">
          {due ? t('collab.hostWaiting', { due: date(due) }) : t('collab.hostWaitingNoDate')}
        </Notice>
      </View>
    );
  }

  const amount = payment.payableAmountCents;
  const topup = payment.payableIsTopup ? payment.pendingTopup : null;

  return (
    <View style={styles.section}>
      {topup ? (
        <>
          <Text style={[styles.body, { color: p.text }]}>
            {t('collab.topupBody', {
              nights: topup.nights,
              amount: money(amount),
              due: date(due),
            })}
          </Text>
          <View style={styles.rows}>
            <InfoRow label={`${t('collab.deposit')} · ${nightsLabel(topup.nights, t)}`} value={money(topup.depositCents)} />
            <InfoRow label={t('collab.total')} value={money(amount)} strong />
          </View>
          <Text style={[styles.small, { color: p.secondary }]}>{t('collab.depositReturnNote')}</Text>
        </>
      ) : (
        <>
          <Breakdown payment={payment} t={t} money={money} />
          <DepositExplainer
            feeCents={payment.feeCents}
            depositCents={payment.depositCents}
            deadlineAt={payment.deliveryDeadlineAt}
            autoConfirmDays={payment.autoConfirmDays}
          />
        </>
      )}
      {due ? (
        <View style={styles.dueRow}>
          <Ionicons name="time-outline" size={16} color={theme.colors.warning} style={styles.lineIcon} />
          <Text style={[styles.due, { color: p.text }]}>{t('collab.payBy', { due: date(due) })}</Text>
        </View>
      ) : null}
      {onPay ? (
        <CollabActionButton
          label={t('collab.payButton', { total: money(amount) })}
          icon="card-outline"
          onPress={onPay}
          loading={busy}
          disabled={busy || amount <= 0}
        />
      ) : null}
    </View>
  );
}

function PaidBody({
  payment,
  side,
  onOpenDelivery,
  onOpenReview,
  t,
  money,
  date,
}: {
  payment: CollabPaymentInfo;
  side: CollabSide | null;
  onOpenDelivery?: () => void;
  onOpenReview?: () => void;
  t: RevenueT;
  money: (cents: number) => string;
  date: (iso: string | null) => string;
}) {
  const p = useBookingPalette();
  const delivery = collabDeliveryStatusInfo(payment.deliveryStatus, t);
  const lines: Array<{ key: string; icon: keyof typeof Ionicons.glyphMap; text: string }> = [];
  if (payment.paidAt) lines.push({ key: 'paid', icon: 'checkmark-circle-outline', text: t('collab.paidOn', { date: date(payment.paidAt) }) });
  if (payment.deliveryDeadlineAt && (payment.deliveryStatus === 'awaiting' || payment.deliveryStatus === 'disputed')) {
    lines.push({
      key: 'deadline',
      icon: 'calendar-outline',
      text: t('collab.deliveryDeadline', { deadline: date(payment.deliveryDeadlineAt) }),
    });
  }
  if (payment.extensionDaysTotal > 0) {
    lines.push({ key: 'ext', icon: 'add-circle-outline', text: t('collab.extensionUsed', { days: payment.extensionDaysTotal }) });
  }
  if (payment.deliveryStatus === 'submitted' && payment.autoConfirmAt) {
    lines.push({ key: 'auto', icon: 'timer-outline', text: t('collab.autoConfirmOn', { date: date(payment.autoConfirmAt) }) });
  }
  if (payment.refundedCents > 0) {
    lines.push({ key: 'refund', icon: 'return-down-back-outline', text: t('collab.refundedAmount', { amount: money(payment.refundedCents) }) });
  }
  if (payment.depositHeldCents !== null && payment.depositHeldCents > 0 && (payment.status === 'forfeited' || payment.status === 'forfeit_pending')) {
    lines.push({ key: 'held', icon: 'lock-closed-outline', text: t('collab.depositHeld', { amount: money(payment.depositHeldCents) }) });
  }

  const canDeliver = side === 'creator' && canSubmitCollabDelivery(payment);
  const canReview = side === 'host' && canReviewCollabDelivery(payment);
  const hasItems = payment.items.length > 0 || payment.deliveryStatus !== 'awaiting';

  return (
    <View style={styles.section}>
      <View style={styles.pillRow}>
        <StatusPill label={delivery.label} tone={delivery.tone} />
      </View>
      <Breakdown payment={payment} t={t} money={money} includePaidTopups />
      {lines.map((l) => (
        <View key={l.key} style={styles.line}>
          <Ionicons name={l.icon} size={16} color={p.secondary} style={styles.lineIcon} />
          <Text style={[styles.small, { color: p.text }]}>{l.text}</Text>
        </View>
      ))}
      {payment.deliveryStatus === 'disputed' && payment.disputeReason ? (
        <Notice icon="chatbubble-ellipses-outline" tone="error">
          {t('collab.disputeReason', { reason: payment.disputeReason })}
        </Notice>
      ) : null}
      {payment.adminReviewRequired ? (
        <Notice icon="people-outline" tone="info">
          {t('collab.adminReview')}
        </Notice>
      ) : null}
      {payment.disputeOpen ? (
        <Notice icon="alert-circle-outline" tone="warning">
          {t('collab.disputeOpenNote')}
        </Notice>
      ) : null}
      {side === 'creator' && onOpenDelivery && (canDeliver || hasItems) ? (
        <CollabActionButton
          label={canDeliver ? t('collab.openDelivery') : t('collab.viewDelivery')}
          icon={canDeliver ? 'cloud-upload-outline' : 'eye-outline'}
          variant={canDeliver ? 'primary' : 'outline'}
          onPress={onOpenDelivery}
        />
      ) : null}
      {side === 'host' && onOpenReview && (canReview || hasItems) ? (
        <CollabActionButton
          label={canReview ? t('collab.reviewDelivery') : t('collab.viewDelivery')}
          icon={canReview ? 'checkmark-done-outline' : 'eye-outline'}
          variant={canReview ? 'primary' : 'outline'}
          onPress={onOpenReview}
        />
      ) : null}
    </View>
  );
}

function VoidBody({ payment, t }: { payment: CollabPaymentInfo; t: RevenueT }) {
  const p = useBookingPalette();
  let text: string | null = null;
  switch (payment.voidReason) {
    case 'collab_cancelled':
      text = t('collab.voidCancelled');
      break;
    case 'payment_expired':
      text = t('collab.voidExpired');
      break;
    case 'admin_waived':
      text = t('collab.voidWaived');
      break;
    default:
      text = null;
  }
  if (!text) return null;
  return (
    <View style={styles.section}>
      <Text style={[styles.small, { color: p.secondary }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  titleIcon: { marginRight: 2 },
  title: { ...theme.typography.headline, flex: 1 },
  section: { marginTop: theme.spacing.sm },
  rows: { marginTop: theme.spacing.xs },
  pillRow: { flexDirection: 'row', marginBottom: theme.spacing.xs },
  body: { ...theme.typography.subheadline, marginBottom: theme.spacing.xs },
  small: { ...theme.typography.footnote, flex: 1 },
  line: { flexDirection: 'row', alignItems: 'flex-start', marginTop: theme.spacing.xs },
  lineIcon: { marginRight: 6, marginTop: 1 },
  dueRow: { flexDirection: 'row', alignItems: 'center', marginTop: theme.spacing.md },
  due: { ...theme.typography.subheadline, fontWeight: '600', flex: 1 },
});

export default CollabPaymentCard;
