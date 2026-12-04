/**
 * Admin › Ricavi · Panoramica (P9, SPEC §9.2), rotta 'AdminRevenue' dello stack Profilo.
 *
 * GET /api/admin/revenue/summary (mese in corso, ora italiana): ricavi / cassa / GMV /
 * rimborsi da revenue_summary (solo livemode), cauzioni trattenute e da gestire, commissioni
 * aperte e scadute, webhook falliti negli ultimi 7 giorni, modifiche programmate.
 * Sotto: le sezioni Impostazioni, Cauzioni, Commissioni, Movimenti, Registro.
 */

import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { theme } from '../../../theme';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import { getRevenueSummary, type AdminRevenueSummary } from '../../../services/admin.service';
import {
  AdminError,
  AdminGroupTitle,
  AdminListItem,
  AdminLoading,
  AdminRow,
  AdminScreen,
  AdminSection,
  AdminStatGrid,
  useAdminList,
  useAdminPalette,
} from '../components/AdminUI';
import { useRevenueAdmin } from './revenueAdminUi';

interface StreamTotal {
  stream: string;
  revenueCents: number;
  entries: number;
}

function totalsByStream(summary: AdminRevenueSummary): StreamTotal[] {
  const map = new Map<string, StreamTotal>();
  for (const r of summary.rows) {
    const cur = map.get(r.stream) ?? { stream: r.stream, revenueCents: 0, entries: 0 };
    cur.revenueCents += r.revenueCents;
    cur.entries += r.entries;
    map.set(r.stream, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.revenueCents - a.revenueCents);
}

export default function AdminRevenueScreen({ navigation }: RevenueScreenProps<'AdminRevenue'>) {
  const p = useAdminPalette();
  const { t, label, eur, date } = useRevenueAdmin();
  const { data, loading, refreshing, error, refresh, reload } = useAdminList(() => getRevenueSummary());

  const streams = useMemo(() => (data ? totalsByStream(data) : []), [data]);

  return (
    <AdminScreen title={t('admin.revenueTitle')} subtitle={t('admin.revenueSubtitle')} onRefresh={refresh} refreshing={refreshing}>
      {loading && !data ? <AdminLoading /> : null}
      {error && !data ? <AdminError message={error} onRetry={() => void reload()} /> : null}

      {data ? (
        <>
          <Text style={[styles.period, { color: p.secondary }]}>
            {t('admin.hubPeriod', { from: date(data.from), to: date(data.to) })}
          </Text>
          <AdminStatGrid
            items={[
              { label: t('admin.statRevenue'), value: eur(data.totals.revenueCents), tone: 'success', icon: 'trending-up-outline' },
              { label: t('admin.statCash'), value: eur(data.totals.cashCents), icon: 'wallet-outline' },
              { label: t('admin.statGmv'), value: eur(data.totals.gmvCents), icon: 'swap-horizontal-outline' },
              { label: t('admin.statRefunded'), value: eur(data.totals.refundedCents), icon: 'return-down-back-outline' },
              {
                label: t('admin.statDepositsHeld'),
                value: `${eur(data.deposits.heldCents)} · ${data.deposits.heldCount}`,
                icon: 'lock-closed-outline',
              },
              {
                label: t('admin.statDepositsAttention'),
                value: data.deposits.attentionCount,
                tone: data.deposits.attentionCount > 0 ? 'warning' : undefined,
                icon: 'alert-circle-outline',
              },
              {
                label: t('admin.statDuesOpen'),
                value: `${data.dues.openCount} · ${eur(data.dues.openCents)}`,
                icon: 'receipt-outline',
              },
              {
                label: t('admin.statDuesOverdue'),
                value: `${data.dues.overdueCount} · ${eur(data.dues.overdueCents)}`,
                tone: data.dues.overdueCount > 0 ? 'error' : undefined,
                icon: 'time-outline',
              },
              {
                label: t('admin.statWebhookFailures'),
                value: data.webhookFailures7d,
                tone: data.webhookFailures7d > 0 ? 'error' : undefined,
                icon: 'pulse-outline',
              },
              {
                label: t('admin.statScheduled'),
                value: data.scheduledCount,
                tone: data.scheduledCount > 0 ? 'info' : undefined,
                icon: 'calendar-outline',
              },
            ]}
          />

          <AdminGroupTitle>{t('admin.byStream')}</AdminGroupTitle>
          <AdminSection>
            {streams.length === 0 ? (
              <Text style={[styles.empty, { color: p.secondary }]}>{t('admin.noRevenue')}</Text>
            ) : (
              streams.map((s, i) => (
                <AdminRow
                  key={s.stream}
                  label={`${label('stream', s.stream)} · ${t('admin.entries', { count: s.entries })}`}
                  value={eur(s.revenueCents)}
                  onPress={() => navigation.navigate('AdminLedger', { stream: s.stream })}
                  last={i === streams.length - 1}
                />
              ))
            )}
          </AdminSection>
        </>
      ) : null}

      <AdminGroupTitle>{t('admin.sections')}</AdminGroupTitle>
      <AdminSection padded={false}>
        <AdminListItem
          icon="options-outline"
          iconColor={theme.colors.primary.blue}
          title={t('admin.settingsTitle')}
          subtitle={t('admin.settingsSubtitle')}
          meta={data ? t('admin.settingsVersionLine', { version: data.settingsVersion }) : null}
          count={data?.scheduledCount}
          onPress={() => navigation.navigate('AdminRevenueSettings')}
        />
        <AdminListItem
          icon="shield-checkmark-outline"
          iconColor={theme.colors.primary.pink}
          title={t('admin.depositsTitle')}
          subtitle={t('admin.depositsSubtitle')}
          count={data?.deposits.attentionCount}
          onPress={() => navigation.navigate('AdminDeposits', { queue: 'attention' })}
        />
        <AdminListItem
          icon="receipt-outline"
          iconColor={theme.colors.warning}
          title={t('admin.duesTitle')}
          subtitle={t('admin.duesSubtitle')}
          count={data?.dues.overdueCount}
          onPress={() => navigation.navigate('AdminDues')}
        />
        <AdminListItem
          icon="list-outline"
          iconColor={theme.colors.success}
          title={t('admin.ledgerTitle')}
          subtitle={t('admin.ledgerSubtitle')}
          onPress={() => navigation.navigate('AdminLedger', {})}
        />
        <AdminListItem
          icon="document-text-outline"
          iconColor="#8E8E93"
          title={t('admin.auditTitle')}
          subtitle={t('admin.auditSubtitle')}
          onPress={() => navigation.navigate('AdminRevenueAudit')}
          last
        />
      </AdminSection>
      <View style={styles.bottom} />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  period: { ...theme.typography.footnote, marginBottom: theme.spacing.sm },
  empty: { ...theme.typography.footnote, paddingVertical: theme.spacing.sm },
  bottom: { height: theme.spacing.xl },
});
