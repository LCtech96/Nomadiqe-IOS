/**
 * Admin › Ricavi · Commissioni da incassare (P9 → P3, SPEC §9.2), rotta 'AdminDues'.
 *
 * GET /api/admin/revenue/dues?queue= (aperte, scadute, bonifico dichiarato, contestazioni,
 * pagate, condonate, annullate, tutte) con riepilogo e giorni di tolleranza.
 * POST /api/admin/revenue/dues/[id]/action { action, note?, reference?, channel? } →
 * runDueAdminAction di P3 (nota obbligatoria per condona, annulla e contestazioni).
 * Host sospesi dagli incassi offline: GET /dues/suspended, "Riattiva" → POST /dues/reactivate.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import {
  errorMessage,
  getDueQueue,
  getSuspendedHosts,
  isAbortError,
  reactivateHost,
  runDueAction,
  type AdminDueAction,
  type AdminDueActionBody,
  type AdminDueItem,
  type AdminDueQueue,
  type AdminDueSummary,
  type AdminSuspendedHost,
} from '../../../services/admin.service';
import {
  AdminBadge,
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminGroupTitle,
  AdminListItem,
  AdminLoading,
  AdminScreen,
  AdminSection,
  AdminSegmented,
  AdminStatGrid,
  useAdminPalette,
  useIsAdmin,
} from '../components/AdminUI';
import {
  LoadMoreButton,
  MetaLine,
  NoteActionModal,
  RevenueField,
  formatPercentValue,
  revenueStyles,
  useRevenueAdmin,
} from './revenueAdminUi';

const QUEUES: ReadonlyArray<AdminDueQueue> = ['open', 'overdue', 'declared', 'claims', 'paid', 'waived', 'void', 'all'];
const NOTE_REQUIRED: ReadonlyArray<AdminDueAction> = ['waive', 'void', 'approve_cancel_claim', 'reject_cancel_claim'];
const DESTRUCTIVE: ReadonlyArray<AdminDueAction> = ['waive', 'void'];
const PAGE = 30;

type PaidChannel = 'bank_transfer' | 'manual';

function queueCount(q: AdminDueQueue, s: AdminDueSummary | null): number | undefined {
  if (!s) return undefined;
  if (q === 'open') return s.openCount;
  if (q === 'overdue') return s.overdueCount;
  if (q === 'declared') return s.declaredCount;
  if (q === 'claims') return s.claimsCount;
  return undefined;
}

export default function AdminDuesScreen(_props: RevenueScreenProps<'AdminDues'>) {
  const p = useAdminPalette();
  const isAdmin = useIsAdmin();
  const { t, locale, label, eur, date, dateTime } = useRevenueAdmin();
  const [queue, setQueue] = useState<AdminDueQueue>('open');
  const [items, setItems] = useState<AdminDueItem[]>([]);
  const [summary, setSummary] = useState<AdminDueSummary | null>(null);
  const [graceDays, setGraceDays] = useState<number | null>(null);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ item: AdminDueItem; action: AdminDueAction } | null>(null);
  const [reference, setReference] = useState('');
  const [channel, setChannel] = useState<PaidChannel>('bank_transfer');
  const [suspended, setSuspended] = useState<AdminSuspendedHost[] | null>(null);
  const [suspendedLoading, setSuspendedLoading] = useState(false);
  const [suspendedError, setSuspendedError] = useState<string | null>(null);
  const [reactivate, setReactivate] = useState<AdminSuspendedHost | null>(null);
  const requestId = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  const fetchPage = useCallback(
    async (q: AdminDueQueue, offset: number, mode: 'load' | 'refresh' = 'load') => {
      if (!isAdmin) {
        setLoading(false);
        return;
      }
      const id = ++requestId.current;
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const page = await getDueQueue(q, { offset, limit: PAGE });
        if (id !== requestId.current) return;
        setItems((prev) => (offset === 0 ? page.items : [...prev, ...page.items]));
        setSummary(page.summary);
        setGraceDays(page.graceDays);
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

  const loadSuspended = useCallback(async () => {
    if (!isAdmin) return;
    setSuspendedLoading(true);
    setSuspendedError(null);
    try {
      const res = await getSuspendedHosts();
      setSuspended(res.items);
    } catch (err) {
      if (!isAbortError(err)) setSuspendedError(errorMessage(err, tRef.current('admin.error')));
    } finally {
      setSuspendedLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    setItems([]);
    setNextOffset(null);
    void fetchPage(queue, 0);
  }, [queue, fetchPage]);

  useEffect(() => {
    void loadSuspended();
  }, [loadSuspended]);

  const openAction = (item: AdminDueItem, action: AdminDueAction) => {
    setReference(item.declaredReference ?? '');
    setChannel('bank_transfer');
    setPending({ item, action });
  };

  const confirmAction = async (note: string): Promise<string | null> => {
    if (!pending) return null;
    const body: AdminDueActionBody = { action: pending.action, note: note || null };
    if (pending.action === 'mark_paid') {
      body.reference = reference.trim().slice(0, 140) || null;
      body.channel = channel;
    }
    try {
      await runDueAction(pending.item.id, body);
      setPending(null);
      Alert.alert(t('admin.done'));
      void fetchPage(queue, 0);
      return null;
    } catch (err) {
      return errorMessage(err, t('admin.error'));
    }
  };

  const confirmReactivate = async (note: string): Promise<string | null> => {
    if (!reactivate) return null;
    try {
      await reactivateHost(reactivate.hostId, note);
      setReactivate(null);
      Alert.alert(t('admin.duesReactivated'));
      void loadSuspended();
      return null;
    } catch (err) {
      return errorMessage(err, t('admin.error'));
    }
  };

  const onRefresh = async () => {
    await Promise.all([fetchPage(queue, 0, 'refresh'), loadSuspended()]);
  };

  return (
    <AdminScreen title={t('admin.duesTitle')} subtitle={t('admin.duesSubtitle')} onRefresh={onRefresh} refreshing={refreshing}>
      {summary ? (
        <AdminStatGrid
          items={[
            { label: t('admin.duesSummaryOpen'), value: `${summary.openCount} · ${eur(summary.openCents)}`, icon: 'receipt-outline' },
            {
              label: t('admin.duesSummaryOverdue'),
              value: `${summary.overdueCount} · ${eur(summary.overdueCents)}`,
              tone: summary.overdueCount > 0 ? 'error' : undefined,
              icon: 'time-outline',
            },
            { label: t('admin.duesSummaryDeclared'), value: summary.declaredCount, icon: 'swap-horizontal-outline' },
            {
              label: t('admin.duesSummaryClaims'),
              value: summary.claimsCount,
              tone: summary.claimsCount > 0 ? 'warning' : undefined,
              icon: 'help-circle-outline',
            },
          ]}
        />
      ) : null}
      {graceDays !== null ? <MetaLine>{t('admin.duesGraceHint', { days: graceDays })}</MetaLine> : null}

      <AdminSegmented
        options={QUEUES.map((q) => ({ value: q, label: label('uq', q), count: queueCount(q, summary) }))}
        value={queue}
        onChange={setQueue}
      />

      {error && items.length === 0 ? <AdminError message={error} onRetry={() => void fetchPage(queue, 0)} /> : null}
      {loading && items.length === 0 ? <AdminLoading /> : null}
      {!loading && !error && items.length === 0 ? <AdminEmpty text={t('admin.duesEmpty')} icon="receipt-outline" /> : null}

      {items.map((d) => (
        <View key={d.id} style={[revenueStyles.card, { backgroundColor: p.card }]}>
          <Text style={[revenueStyles.cardTitle, { color: p.text }]} numberOfLines={2}>
            {d.host?.name ?? '—'}
          </Text>
          <Text style={[revenueStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={3}>
            {[d.host?.email, d.propertyName, d.checkIn ? `${date(d.checkIn)} → ${date(d.checkOut)}` : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <View style={revenueStyles.badges}>
            <AdminBadge label={label('us', d.status)} tone={d.status === 'paid' ? 'success' : d.status === 'due' ? 'warning' : 'neutral'} />
            {d.overdue ? <AdminBadge label={t('admin.duesOverdue')} tone="error" /> : null}
            {d.declarationActive ? <AdminBadge label={label('uq', 'declared')} tone="info" /> : null}
          </View>
          <View style={revenueStyles.amounts}>
            <View style={revenueStyles.amountCell}>
              <Text style={[revenueStyles.amountLabel, { color: p.secondary }]}>{t('admin.duesAmount')}</Text>
              <Text style={[revenueStyles.amountValue, { color: p.text }]}>{eur(d.amountCents)}</Text>
            </View>
            <View style={revenueStyles.amountCell}>
              <Text style={[revenueStyles.amountLabel, { color: p.secondary }]}>{t('admin.duesBase')}</Text>
              <Text style={[revenueStyles.amountValue, { color: p.text }]}>
                {eur(d.baseCents)} · {formatPercentValue(d.percent, locale)}
              </Text>
            </View>
          </View>
          <MetaLine tone={d.overdue ? 'error' : undefined}>{t('admin.duesDueAt', { date: dateTime(d.dueAt) })}</MetaLine>
          {d.declaredAt ? (
            <MetaLine>{t('admin.duesDeclaredLine', { date: dateTime(d.declaredAt), ref: d.declaredReference || '—' })}</MetaLine>
          ) : null}
          {d.paidAt ? (
            <MetaLine>
              {t('admin.duesPaidLine', { date: dateTime(d.paidAt), channel: d.paidChannel ? label('channel', d.paidChannel) : '—' })}
              {d.paidReference ? ` · ${d.paidReference}` : ''}
            </MetaLine>
          ) : null}
          {d.cancelClaimStatus === 'pending' ? <MetaLine tone="warning">{t('admin.claimPending')}</MetaLine> : null}
          {d.cancelClaimStatus === 'rejected' ? <MetaLine>{t('admin.claimRejected')}</MetaLine> : null}
          {d.cancelClaimStatus === 'approved' ? <MetaLine>{t('admin.claimApproved')}</MetaLine> : null}
          {d.guestStayAnswer ? (
            <MetaLine>{t('admin.guestAnswer', { answer: label('answer', d.guestStayAnswer) })}</MetaLine>
          ) : null}
          {d.reminderCount > 0 ? <MetaLine>{t('admin.duesReminders', { count: d.reminderCount })}</MetaLine> : null}
          {d.note ? <MetaLine>“{d.note}”</MetaLine> : null}
          {d.actions.length > 0 ? (
            <View style={revenueStyles.actions}>
              {d.actions.map((a) => (
                <AdminButton
                  key={a}
                  label={label('ua', a)}
                  size="sm"
                  variant={DESTRUCTIVE.includes(a) ? 'outline' : 'soft'}
                  tone={DESTRUCTIVE.includes(a) ? 'error' : 'primary'}
                  onPress={() => openAction(d, a)}
                />
              ))}
            </View>
          ) : null}
        </View>
      ))}

      {error && items.length > 0 ? <MetaLine tone="error">{error}</MetaLine> : null}
      {nextOffset !== null && items.length > 0 ? (
        <LoadMoreButton loading={loading} onPress={() => void fetchPage(queue, nextOffset)} />
      ) : null}

      <AdminGroupTitle>{t('admin.duesSuspended')}</AdminGroupTitle>
      <AdminSection padded={false}>
        {suspendedLoading && suspended === null ? <AdminLoading inline /> : null}
        {suspendedError ? <AdminError message={suspendedError} onRetry={() => void loadSuspended()} /> : null}
        {suspended !== null && suspended.length === 0 ? (
          <AdminListItem title={t('admin.duesSuspendedEmpty')} icon="checkmark-circle-outline" last />
        ) : null}
        {(suspended ?? []).map((h, idx, arr) => (
          <AdminListItem
            key={h.hostId}
            icon="person-outline"
            title={h.host?.name ?? h.hostId}
            subtitle={h.host?.email ?? null}
            badge={<AdminBadge label={label('reason', h.reason)} tone="warning" />}
            right={
              <AdminButton label={t('admin.duesReactivate')} size="sm" variant="soft" onPress={() => setReactivate(h)} />
            }
            last={idx === arr.length - 1}
          />
        ))}
      </AdminSection>

      <NoteActionModal
        visible={pending !== null}
        title={pending ? label('ua', pending.action) : ''}
        description={pending ? label('uad', pending.action) : null}
        destructive={pending ? DESTRUCTIVE.includes(pending.action) : false}
        noteRequired={pending ? NOTE_REQUIRED.includes(pending.action) : true}
        onCancel={() => setPending(null)}
        onConfirm={confirmAction}
      >
        {pending?.action === 'mark_paid' ? (
          <>
            <RevenueField label={t('admin.duesReference')} value={reference} onChangeText={(v) => setReference(v.slice(0, 140))} />
            <Text style={[revenueStyles.small, { color: p.secondary, marginTop: 12 }]}>{t('admin.duesChannel')}</Text>
            <AdminSegmented<PaidChannel>
              options={[
                { value: 'bank_transfer', label: t('admin.channelBank') },
                { value: 'manual', label: t('admin.channelManual') },
              ]}
              value={channel}
              onChange={setChannel}
            />
          </>
        ) : null}
      </NoteActionModal>

      <NoteActionModal
        visible={reactivate !== null}
        title={t('admin.duesReactivateTitle', { name: reactivate?.host?.name ?? reactivate?.hostId ?? '' })}
        description={reactivate ? label('reason', reactivate.reason) : null}
        confirmLabel={t('admin.duesReactivate')}
        onCancel={() => setReactivate(null)}
        onConfirm={confirmReactivate}
      />
    </AdminScreen>
  );
}
