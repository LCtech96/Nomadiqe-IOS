/**
 * Admin › Ricavi · Movimenti (P9, SPEC §9.2), rotta 'AdminLedger' ({ stream? }).
 *
 * GET /api/admin/revenue/ledger: filtri flusso, canale, modalità (reali / test / tutti),
 * periodo (giorni di Roma, `to` incluso) e utente (e-mail o id); paginazione a offset.
 * Esporta CSV: POST /api/admin/revenue/ledger/export → link firmato valido 10 minuti,
 * aperto nel browser (il CSV non passa dall'app).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { theme } from '../../../theme';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import {
  createLedgerExportLink,
  errorMessage,
  getRevenueLedger,
  isAbortError,
  type AdminLedgerFilters,
  type AdminLedgerItem,
} from '../../../services/admin.service';
import {
  AdminBadge,
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminGroupTitle,
  AdminLoading,
  AdminScreen,
  AdminSection,
  AdminSegmented,
  openInBrowser,
  useAdminAction,
  useAdminPalette,
  useIsAdmin,
} from '../components/AdminUI';
import {
  LoadMoreButton,
  MetaLine,
  RevenueField,
  formatPercentValue,
  isoDayFromInput,
  revenueStyles,
  romeMonthRange,
  romeYearRange,
  useRevenueAdmin,
} from './revenueAdminUi';

const STREAMS = [
  'stay_commission',
  'stay_guest_fee',
  'stay_offline_commission',
  'jolly_commission',
  'collab_fee',
  'collab_deposit',
  'paid_collab_commission',
  'referral_fee',
  'referral_payout',
  'plan_pro',
  'plan_annual',
  'featured_property',
  'featured_service',
  'manual',
  'legacy',
] as const;
const CHANNELS = ['stripe_connect', 'stripe_platform', 'apple', 'bank_transfer', 'manual'] as const;
type Period = 'month' | 'prev' | 'year' | 'all' | 'custom';
type LiveMode = 'true' | 'false' | 'all';
const PAGE = 50;

interface Applied {
  stream: string;
  channel: string;
  livemode: LiveMode;
  from: string | null;
  to: string | null;
  user: string;
}

function periodRange(period: Exclude<Period, 'custom'>): { from: string | null; to: string | null } {
  if (period === 'month') return romeMonthRange(0);
  if (period === 'prev') return romeMonthRange(-1);
  if (period === 'year') return romeYearRange();
  return { from: null, to: null };
}

function toApiFilters(a: Applied): AdminLedgerFilters {
  return {
    stream: a.stream || null,
    channel: a.channel || null,
    livemode: a.livemode,
    from: a.from,
    to: a.to,
    user: a.user.trim() || null,
  };
}

export default function AdminLedgerScreen({ route }: RevenueScreenProps<'AdminLedger'>) {
  const p = useAdminPalette();
  const isAdmin = useIsAdmin();
  const { t, locale, label, eur, dateTime } = useRevenueAdmin();
  const { run, isBusy } = useAdminAction();

  const paramStream = route.params?.stream;
  const initialStream = paramStream && (STREAMS as readonly string[]).includes(paramStream) ? paramStream : '';
  // Dalla panoramica (ricavi per flusso del mese) si arriva con il flusso e il mese in corso
  const [period, setPeriod] = useState<Period>(initialStream ? 'month' : 'all');
  const [applied, setApplied] = useState<Applied>(() => ({
    stream: initialStream,
    channel: '',
    livemode: 'true',
    user: '',
    ...periodRange(initialStream ? 'month' : 'all'),
  }));
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [userText, setUserText] = useState('');
  const [dateError, setDateError] = useState<string | null>(null);

  const [items, setItems] = useState<AdminLedgerItem[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  const fetchPage = useCallback(
    async (filters: Applied, offset: number, mode: 'load' | 'refresh' = 'load') => {
      if (!isAdmin) {
        setLoading(false);
        return;
      }
      const id = ++requestId.current;
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const page = await getRevenueLedger(toApiFilters(filters), { offset, limit: PAGE });
        if (id !== requestId.current) return;
        setItems((prev) => (offset === 0 ? page.items : [...prev, ...page.items]));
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
    void fetchPage(applied, 0);
  }, [applied, fetchPage]);

  const choosePeriod = (next: Period) => {
    setPeriod(next);
    setDateError(null);
    if (next !== 'custom') setApplied((prev) => ({ ...prev, ...periodRange(next) }));
  };

  const applyTextFilters = () => {
    let range: { from: string | null; to: string | null } | null = null;
    if (period === 'custom') {
      const from = fromText.trim() ? isoDayFromInput(fromText) : null;
      const to = toText.trim() ? isoDayFromInput(toText) : null;
      if ((fromText.trim() && !from) || (toText.trim() && !to)) {
        setDateError(t('admin.invalidDate'));
        return;
      }
      range = { from, to };
    }
    setDateError(null);
    setApplied((prev) => ({ ...prev, ...(range ?? {}), user: userText }));
  };

  const resetFilters = () => {
    setPeriod('all');
    setFromText('');
    setToText('');
    setUserText('');
    setDateError(null);
    setApplied({ stream: '', channel: '', livemode: 'true', from: null, to: null, user: '' });
  };

  const exportCsv = () => {
    void run('export', async () => {
      const link = await createLedgerExportLink(toApiFilters(applied));
      await openInBrowser(link.url);
    });
  };

  const totals = useMemo(
    () => items.reduce((acc, i) => ({ revenue: acc.revenue + i.revenueCents, cash: acc.cash + i.cashCents }), { revenue: 0, cash: 0 }),
    [items]
  );

  const allOption = { value: '', label: t('admin.all') };

  return (
    <AdminScreen
      title={t('admin.ledgerTitle')}
      subtitle={t('admin.ledgerSubtitle')}
      onRefresh={() => fetchPage(applied, 0, 'refresh')}
      refreshing={refreshing}
      rightAction={{ icon: 'download-outline', label: t('admin.ledgerExport'), onPress: exportCsv, loading: isBusy('export') }}
    >
      <AdminGroupTitle>{t('admin.ledgerStream')}</AdminGroupTitle>
      <AdminSegmented
        options={[allOption, ...STREAMS.map((s) => ({ value: s as string, label: label('stream', s) }))]}
        value={applied.stream}
        onChange={(v) => setApplied((prev) => ({ ...prev, stream: v }))}
      />
      <AdminSegmented
        options={[allOption, ...CHANNELS.map((c) => ({ value: c as string, label: label('channel', c) }))]}
        value={applied.channel}
        onChange={(v) => setApplied((prev) => ({ ...prev, channel: v }))}
      />
      <AdminGroupTitle>{t('admin.ledgerMode')}</AdminGroupTitle>
      <AdminSegmented<LiveMode>
        options={[
          { value: 'true', label: t('admin.ledgerLive') },
          { value: 'false', label: t('admin.ledgerTest') },
          { value: 'all', label: t('admin.all') },
        ]}
        value={applied.livemode}
        onChange={(v) => setApplied((prev) => ({ ...prev, livemode: v }))}
      />
      <AdminGroupTitle>{t('admin.ledgerPeriod')}</AdminGroupTitle>
      <AdminSegmented<Period>
        options={[
          { value: 'all', label: t('admin.periodAll') },
          { value: 'month', label: t('admin.periodMonth') },
          { value: 'prev', label: t('admin.periodPrevMonth') },
          { value: 'year', label: t('admin.periodYear') },
          { value: 'custom', label: t('admin.periodCustom') },
        ]}
        value={period}
        onChange={choosePeriod}
      />

      <AdminSection>
        {period === 'custom' ? (
          <View style={revenueStyles.row}>
            <RevenueField
              label={t('admin.from')}
              value={fromText}
              onChangeText={setFromText}
              placeholder={t('admin.dateHint')}
              keyboardType="numbers-and-punctuation"
              style={revenueStyles.flex}
            />
            <RevenueField
              label={t('admin.to')}
              value={toText}
              onChangeText={setToText}
              placeholder={t('admin.dateHint')}
              keyboardType="numbers-and-punctuation"
              style={revenueStyles.flex}
            />
          </View>
        ) : null}
        <RevenueField
          label={t('admin.ledgerUser')}
          value={userText}
          onChangeText={setUserText}
          keyboardType="email-address"
          error={dateError}
          style={styles.firstField}
        />
        <View style={[revenueStyles.row, styles.filterButtons]}>
          <AdminButton label={t('admin.ledgerApply')} icon="funnel-outline" size="sm" onPress={applyTextFilters} style={revenueStyles.flex} />
          <AdminButton label={t('admin.ledgerReset')} size="sm" variant="soft" tone="neutral" onPress={resetFilters} style={revenueStyles.flex} />
        </View>
        <AdminButton
          label={t('admin.ledgerExport')}
          icon="download-outline"
          size="sm"
          variant="outline"
          onPress={exportCsv}
          loading={isBusy('export')}
          style={styles.exportBtn}
        />
        <MetaLine>{t('admin.ledgerExportHint')}</MetaLine>
      </AdminSection>

      {error && items.length === 0 ? <AdminError message={error} onRetry={() => void fetchPage(applied, 0)} /> : null}
      {loading && items.length === 0 ? <AdminLoading /> : null}
      {!loading && !error && items.length === 0 ? <AdminEmpty text={t('admin.ledgerEmpty')} icon="list-outline" /> : null}

      {items.length > 0 ? (
        <Text style={[styles.totals, { color: p.secondary }]}>
          {t('admin.ledgerShownTotals', { revenue: eur(totals.revenue), cash: eur(totals.cash) })}
        </Text>
      ) : null}

      {items.map((i) => (
        <View key={i.id} style={[revenueStyles.card, { backgroundColor: p.card }]}>
          <View style={revenueStyles.cardHeader}>
            <View style={revenueStyles.flex}>
              <Text style={[revenueStyles.cardTitle, { color: p.text }]} numberOfLines={2}>
                {label('stream', i.stream)}
              </Text>
              <Text style={[revenueStyles.cardSubtitle, { color: p.secondary }]}>
                {label('entry', i.entryType)}
                {i.status !== 'succeeded' ? ` (${label('lstatus', i.status)})` : ''} · {label('channel', i.channel)}
              </Text>
            </View>
            <View style={styles.amountCol}>
              <Text style={[revenueStyles.amountValue, { color: p.text }]}>{eur(i.amountCents)}</Text>
              {i.percentApplied !== null ? (
                <Text style={[revenueStyles.small, { color: p.tertiary }]}>{formatPercentValue(i.percentApplied, locale)}</Text>
              ) : null}
            </View>
          </View>
          <View style={revenueStyles.badges}>
            {!i.livemode ? <AdminBadge label={t('admin.testBadge')} tone="warning" /> : null}
            <AdminBadge label={t('admin.ledgerRevenue', { amount: eur(i.revenueCents) })} tone={i.revenueCents < 0 ? 'error' : 'success'} />
            <AdminBadge label={t('admin.ledgerCash', { amount: eur(i.cashCents) })} tone="neutral" />
          </View>
          <MetaLine>{dateTime(i.occurredAt)}</MetaLine>
          {i.user ? (
            <MetaLine>
              {i.user.name}
              {i.user.email ? ` · ${i.user.email}` : ''}
            </MetaLine>
          ) : null}
          <MetaLine>
            {label('source', i.sourceType)}
            {i.sourceId ? ` · ${i.sourceId}` : ''}
          </MetaLine>
          {i.note ? <MetaLine>“{i.note}”</MetaLine> : null}
        </View>
      ))}

      {error && items.length > 0 ? <MetaLine tone="error">{error}</MetaLine> : null}
      {nextOffset !== null && items.length > 0 ? (
        <LoadMoreButton loading={loading} onPress={() => void fetchPage(applied, nextOffset)} />
      ) : null}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  firstField: { marginTop: 0 },
  filterButtons: { marginTop: theme.spacing.md },
  exportBtn: { marginTop: theme.spacing.sm },
  totals: { ...theme.typography.footnote, marginTop: theme.spacing.sm, marginBottom: theme.spacing.sm },
  amountCol: { alignItems: 'flex-end' },
});
