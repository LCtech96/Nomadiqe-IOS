/**
 * Admin › Ricavi · Cauzioni (P9 → P5, SPEC §9.2), rotta 'AdminDeposits' ({ queue? }).
 *
 * GET /api/admin/revenue/deposits?queue= — code: da gestire (revisione richiesta, in trattenuta,
 * rimborso fallito, contestazione bancaria), consegnate, contestate, da rivedere, contestazioni
 * bancarie, in trattenuta, rimborsi falliti, da pagare, trattenute, tutte.
 * POST /api/admin/revenue/deposits/[id]/action { action, note, days?, amountCents?, includeFee? }
 * → runDepositAdminAction di P5 (la macchina a stati resta in P5; qui solo la UI).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { CommonActions } from '@react-navigation/native';

import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import {
  errorMessage,
  getDepositQueue,
  isAbortError,
  runDepositAction,
  type AdminDepositAction,
  type AdminDepositItem,
  type AdminDepositQueue,
} from '../../../services/admin.service';
import {
  AdminBadge,
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminScreen,
  AdminSegmented,
  useAdminPalette,
  useIsAdmin,
} from '../components/AdminUI';
import {
  LoadMoreButton,
  MetaLine,
  NoteActionModal,
  RevenueField,
  RevenueSwitchRow,
  parseEuroToCents,
  revenueStyles,
  useRevenueAdmin,
} from './revenueAdminUi';

const QUEUES: ReadonlyArray<AdminDepositQueue> = [
  'attention',
  'submitted',
  'disputed',
  'review',
  'chargeback',
  'forfeit_pending',
  'refund_failed',
  'unpaid',
  'held',
  'all',
];
const DESTRUCTIVE: ReadonlyArray<AdminDepositAction> = ['forfeit', 'refund', 'waive'];
const PAGE = 30;

function isQueue(v: unknown): v is AdminDepositQueue {
  return typeof v === 'string' && (QUEUES as ReadonlyArray<string>).includes(v);
}

export default function AdminDepositsScreen({ navigation, route }: RevenueScreenProps<'AdminDeposits'>) {
  const p = useAdminPalette();
  const isAdmin = useIsAdmin();
  const { t, label, eur, date, dateTime } = useRevenueAdmin();
  const paramQueue = route.params?.queue;
  const [queue, setQueue] = useState<AdminDepositQueue>(isQueue(paramQueue) ? paramQueue : 'attention');
  const [items, setItems] = useState<AdminDepositItem[]>([]);
  const [counts, setCounts] = useState<Partial<Record<AdminDepositQueue, number>>>({});
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ item: AdminDepositItem; action: AdminDepositAction } | null>(null);
  const [days, setDays] = useState('7');
  const [amount, setAmount] = useState('');
  const [includeFee, setIncludeFee] = useState(false);
  const requestId = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  const fetchPage = useCallback(
    async (q: AdminDepositQueue, offset: number, mode: 'load' | 'refresh' = 'load') => {
      if (!isAdmin) {
        setLoading(false);
        return;
      }
      const id = ++requestId.current;
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const page = await getDepositQueue(q, { offset, limit: PAGE });
        if (id !== requestId.current) return;
        setItems((prev) => (offset === 0 ? page.items : [...prev, ...page.items]));
        setCounts(page.counts);
        setNextOffset(page.nextOffset);
      } catch (err) {
        if (id !== requestId.current || isAbortError(err)) return;
        setError(errorMessage(err, tRef.current('admin.error')));
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [isAdmin]
  );

  useEffect(() => {
    setItems([]);
    setNextOffset(null);
    void fetchPage(queue, 0);
  }, [queue, fetchPage]);

  const openAction = (item: AdminDepositItem, action: AdminDepositAction) => {
    setDays('7');
    setAmount('');
    setIncludeFee(false);
    setPending({ item, action });
  };

  const confirmAction = async (note: string): Promise<string | null> => {
    if (!pending) return null;
    const body: { action: AdminDepositAction; note: string; days?: number; amountCents?: number; includeFee?: boolean } = {
      action: pending.action,
      note,
    };
    if (pending.action === 'extend') {
      const d = Number(days.trim());
      if (!Number.isInteger(d) || d < 1 || d > 365) return t('admin.depositInvalidDays');
      body.days = d;
    }
    if (pending.action === 'refund') {
      if (amount.trim() && pending.item.status !== 'refund_failed') {
        const cents = parseEuroToCents(amount);
        if (cents === null || cents < 1) return t('admin.invalidEuro');
        body.amountCents = cents;
      }
      body.includeFee = includeFee;
    }
    if (pending.action === 'retry_refund') body.includeFee = includeFee;
    try {
      await runDepositAction(pending.item.id, body);
      setPending(null);
      Alert.alert(t('admin.done'));
      void fetchPage(queue, 0);
      return null;
    } catch (err) {
      return errorMessage(err, t('admin.error'));
    }
  };

  const openCollaboration = (collaborationId: string) => {
    navigation.dispatch(CommonActions.navigate({ name: 'AdminCollaborations', params: { id: collaborationId } }));
  };

  return (
    <AdminScreen
      title={t('admin.depositsTitle')}
      subtitle={t('admin.depositsSubtitle')}
      onRefresh={() => fetchPage(queue, 0, 'refresh')}
      refreshing={refreshing}
    >
      <AdminSegmented
        options={QUEUES.map((q) => ({ value: q, label: label('dq', q), count: counts[q] }))}
        value={queue}
        onChange={setQueue}
      />

      {error && items.length === 0 ? <AdminError message={error} onRetry={() => void fetchPage(queue, 0)} /> : null}
      {loading && items.length === 0 ? <AdminLoading /> : null}
      {!loading && !error && items.length === 0 ? <AdminEmpty text={t('admin.depositsEmpty')} icon="shield-checkmark-outline" /> : null}

      {items.map((i) => (
        <View key={i.id} style={[revenueStyles.card, { backgroundColor: p.card }]}>
          <Text style={[revenueStyles.cardTitle, { color: p.text }]} numberOfLines={2}>
            {i.payer?.name ?? '—'} → {i.host?.name ?? '—'}
          </Text>
          {i.payer?.email || i.host?.email ? (
            <Text style={[revenueStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={2}>
              {[i.payer?.email, i.host?.email].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          <View style={revenueStyles.badges}>
            <AdminBadge label={label('ds', i.status)} tone="primary" />
            <AdminBadge label={label('dl', i.deliveryStatus)} tone="neutral" />
            {i.adminReviewRequired ? <AdminBadge label={t('admin.depositReview')} tone="warning" icon="eye-outline" /> : null}
            {i.disputeOpen ? <AdminBadge label={t('admin.depositChargeback')} tone="error" icon="alert-circle-outline" /> : null}
          </View>
          <View style={revenueStyles.amounts}>
            {[
              { k: t('admin.depositFee'), v: eur(i.feeCents) },
              { k: t('admin.depositDeposit'), v: eur(i.depositCents) },
              { k: t('admin.depositHeld'), v: eur(i.depositHeldCents) },
              { k: t('admin.depositRefunded'), v: eur(i.refundedCents) },
            ].map((cell) => (
              <View key={cell.k} style={revenueStyles.amountCell}>
                <Text style={[revenueStyles.amountLabel, { color: p.secondary }]}>{cell.k}</Text>
                <Text style={[revenueStyles.amountValue, { color: p.text }]}>{cell.v}</Text>
              </View>
            ))}
          </View>
          {i.stayCheckIn ? (
            <MetaLine>
              {date(i.stayCheckIn)} → {date(i.stayCheckOut)} · {t('admin.depositNights', { count: i.nights })}
            </MetaLine>
          ) : null}
          {i.deliveryDeadlineAt ? <MetaLine>{t('admin.depositDeadline', { date: dateTime(i.deliveryDeadlineAt) })}</MetaLine> : null}
          {i.deliverySubmittedAt ? <MetaLine>{t('admin.depositSubmittedAt', { date: dateTime(i.deliverySubmittedAt) })}</MetaLine> : null}
          {i.autoConfirmAt ? <MetaLine>{t('admin.depositAutoConfirm', { date: dateTime(i.autoConfirmAt) })}</MetaLine> : null}
          {i.disputeReason ? <MetaLine tone="warning">{t('admin.depositDisputeReason', { reason: i.disputeReason })}</MetaLine> : null}
          {i.adminNote ? <MetaLine>“{i.adminNote}”</MetaLine> : null}
          <View style={revenueStyles.actions}>
            {i.collaborationId ? (
              <AdminButton
                label={t('admin.depositCollab')}
                icon="briefcase-outline"
                size="sm"
                variant="soft"
                tone="neutral"
                onPress={() => openCollaboration(i.collaborationId as string)}
              />
            ) : null}
            {i.actions.map((a) => (
              <AdminButton
                key={a}
                label={label('da', a)}
                size="sm"
                variant={DESTRUCTIVE.includes(a) ? 'outline' : 'soft'}
                tone={DESTRUCTIVE.includes(a) ? 'error' : 'primary'}
                onPress={() => openAction(i, a)}
              />
            ))}
          </View>
        </View>
      ))}

      {error && items.length > 0 ? <MetaLine tone="error">{error}</MetaLine> : null}
      {nextOffset !== null && items.length > 0 ? (
        <LoadMoreButton loading={loading} onPress={() => void fetchPage(queue, nextOffset)} />
      ) : null}

      <NoteActionModal
        visible={pending !== null}
        title={pending ? label('da', pending.action) : ''}
        description={pending ? label('dad', pending.action) : null}
        destructive={pending ? DESTRUCTIVE.includes(pending.action) : false}
        onCancel={() => setPending(null)}
        onConfirm={confirmAction}
      >
        {pending?.action === 'extend' ? (
          <RevenueField label={t('admin.depositDays')} value={days} onChangeText={setDays} keyboardType="number-pad" />
        ) : null}
        {pending?.action === 'refund' && pending.item.status !== 'refund_failed' ? (
          <RevenueField
            label={t('admin.depositAmount')}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            prefix="€"
          />
        ) : null}
        {pending?.action === 'refund' || pending?.action === 'retry_refund' ? (
          <RevenueSwitchRow label={t('admin.depositIncludeFee')} value={includeFee} onValueChange={setIncludeFee} />
        ) : null}
      </NoteActionModal>
    </AdminScreen>
  );
}
