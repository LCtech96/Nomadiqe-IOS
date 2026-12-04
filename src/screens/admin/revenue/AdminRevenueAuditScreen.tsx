/**
 * Admin › Ricavi · Registro modifiche (P9, SPEC §9.2 Audit), rotta 'AdminRevenueAudit'.
 *
 * GET /api/admin/revenue/audit (revenue_admin_audit, dal più recente): filtro per oggetto
 * (impostazione, commissione offline, cauzione, utente), paginazione a cursore. Ogni voce
 * mostra azione, oggetto, autore, origine (web / ios / sql / system), nota e, aperta,
 * i valori prima / dopo.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { theme } from '../../../theme';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import { errorMessage, getRevenueAudit, isAbortError, type AdminAuditItem } from '../../../services/admin.service';
import {
  AdminBadge,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminScreen,
  AdminSegmented,
  useAdminPalette,
  useIsAdmin,
} from '../components/AdminUI';
import { JsonBlock, LoadMoreButton, MetaLine, revenueStyles, useRevenueAdmin } from './revenueAdminUi';

type TargetFilter = 'all' | 'setting' | 'host_commission_due' | 'collaboration_payment' | 'profile';
const TARGETS: ReadonlyArray<Exclude<TargetFilter, 'all'>> = ['setting', 'host_commission_due', 'collaboration_payment', 'profile'];
const PAGE = 50;

export default function AdminRevenueAuditScreen(_props: RevenueScreenProps<'AdminRevenueAudit'>) {
  const p = useAdminPalette();
  const isAdmin = useIsAdmin();
  const { t, label, dateTime } = useRevenueAdmin();
  const [target, setTarget] = useState<TargetFilter>('all');
  const [items, setItems] = useState<AdminAuditItem[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const requestId = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  const fetchPage = useCallback(
    async (filter: TargetFilter, after: number | null, mode: 'load' | 'refresh' = 'load') => {
      if (!isAdmin) {
        setLoading(false);
        return;
      }
      const id = ++requestId.current;
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const page = await getRevenueAudit({
          targetType: filter === 'all' ? null : filter,
          cursor: after,
          limit: PAGE,
        });
        if (id !== requestId.current) return;
        setItems((prev) => (after === null ? page.items : [...prev, ...page.items]));
        setCursor(page.nextCursor);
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
    setCursor(null);
    void fetchPage(target, null);
  }, [target, fetchPage]);

  const targetLabel = (v: string) => label('target', v);

  return (
    <AdminScreen
      title={t('admin.auditTitle')}
      subtitle={t('admin.auditSubtitle')}
      onRefresh={() => fetchPage(target, null, 'refresh')}
      refreshing={refreshing}
    >
      <AdminSegmented
        options={[{ value: 'all' as TargetFilter, label: t('admin.auditAll') }, ...TARGETS.map((v) => ({ value: v as TargetFilter, label: targetLabel(v) }))]}
        value={target}
        onChange={setTarget}
      />

      {error && items.length === 0 ? <AdminError message={error} onRetry={() => void fetchPage(target, null)} /> : null}
      {loading && items.length === 0 ? <AdminLoading /> : null}
      {!loading && !error && items.length === 0 ? <AdminEmpty text={t('admin.auditEmpty')} icon="document-text-outline" /> : null}

      {items.map((a) => {
        const open = openId === a.id;
        return (
          <View key={a.id} style={[revenueStyles.card, { backgroundColor: p.card }]}>
            <TouchableOpacity activeOpacity={0.7} onPress={() => setOpenId(open ? null : a.id)}>
              <View style={revenueStyles.cardHeader}>
                <View style={revenueStyles.flex}>
                  <Text style={[revenueStyles.small, revenueStyles.mono, { color: p.secondary }]}>{a.action}</Text>
                  <Text style={[revenueStyles.cardTitle, { color: p.text }]} numberOfLines={2}>
                    {a.targetLabel ?? a.targetId ?? '—'}
                  </Text>
                  <MetaLine>
                    {dateTime(a.at)} · {a.actorEmail ?? t('admin.system')}
                  </MetaLine>
                </View>
                <View style={styles.badgeCol}>
                  <AdminBadge label={targetLabel(a.targetType)} tone="primary" />
                  <AdminBadge label={a.source} tone="neutral" style={styles.badgeGap} />
                </View>
              </View>
              {a.note ? <Text style={[styles.note, { color: p.text }]}>“{a.note}”</Text> : null}
            </TouchableOpacity>
            {open ? (
              <View style={styles.details}>
                <Text style={[revenueStyles.small, { color: p.secondary }]}>{t('admin.auditBefore')}</Text>
                <JsonBlock value={a.before} />
                <Text style={[revenueStyles.small, styles.afterLabel, { color: p.secondary }]}>{t('admin.auditAfter')}</Text>
                <JsonBlock value={a.after} />
                {a.targetId ? (
                  <Text selectable style={[revenueStyles.small, revenueStyles.mono, styles.targetId, { color: p.tertiary }]}>
                    {a.targetId}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}

      {error && items.length > 0 ? <MetaLine tone="error">{error}</MetaLine> : null}
      {cursor !== null && items.length > 0 ? (
        <LoadMoreButton loading={loading} onPress={() => void fetchPage(target, cursor)} />
      ) : null}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  badgeCol: { alignItems: 'flex-end' },
  badgeGap: { marginTop: 4 },
  note: { ...theme.typography.footnote, marginTop: theme.spacing.xs },
  details: { marginTop: theme.spacing.sm },
  afterLabel: { marginTop: theme.spacing.sm },
  targetId: { marginTop: theme.spacing.sm },
});
