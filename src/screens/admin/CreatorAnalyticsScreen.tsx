/**
 * Admin · Richieste analytics creator
 *
 * Porting di components/admin/creator-analytics-requests-panel.tsx del sito.
 * - GET  /api/admin/analytics-update-requests?status=pending|approved|rejected
 *   → { items: [...], migrationMissing?: true } con il creator (nome, email, avatar).
 * - POST /api/admin/analytics-update-requests { id, action: 'approve' | 'reject', reviewNotes? }
 *   → { ok: true }. Approvando, i nuovi follower / following diventano visibili sul profilo
 *   pubblico del creator. 409 se la richiesta non è più "pending".
 *
 * I creator chiedono di aggiornare il conteggio pubblico di follower / following: si verificano
 * i profili social indicati (si aprono nel browser), poi si approva o si rifiuta (con nota
 * facoltativa, salvata come review_notes). Come sul sito la coda predefinita è "In attesa"; in
 * più si consultano le richieste già decise (sola lettura).
 */

import React, { useCallback, useState } from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';

import { Avatar } from '../../components/ui';
import {
  adminGet,
  adminPost,
  asArray,
  formatAdminDateTime,
} from '../../services/admin.service';
import { theme } from '../../theme';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminActionButtons,
  AdminBadge,
  AdminNotice,
  AdminScreen,
  AdminSection,
  AdminSegmented,
  AdminStatGrid,
  openInBrowser,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  ApprovalList,
  BlockTitle,
  CardHeader,
  formatCount,
  normalizeExternalUrl,
  notifySuccess,
  platformLabel,
  sharedStyles,
  withoutId,
} from './approvals-content/shared';

type RequestStatus = 'pending' | 'approved' | 'rejected';

const STATUS_OPTIONS: ReadonlyArray<{ value: RequestStatus; label: string }> = [
  { value: 'pending', label: 'In attesa' },
  { value: 'approved', label: 'Approvate' },
  { value: 'rejected', label: 'Rifiutate' },
];

interface AnalyticsRequest {
  id: string;
  creator_id?: string | null;
  requested_total_followers?: number | null;
  requested_total_following?: number | null;
  social_links?: Array<{ platform?: string | null; url?: string | null }> | null;
  notes?: string | null;
  status?: string | null;
  created_at?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  creator?: {
    full_name?: string | null;
    username?: string | null;
    email?: string | null;
    avatar_url?: string | null;
  } | null;
}

interface AnalyticsData {
  items: AnalyticsRequest[];
  migrationMissing: boolean;
}

function countLabel(n: number, status: RequestStatus): string {
  const word = n === 1 ? 'richiesta' : 'richieste';
  if (status === 'pending') return `${n} ${word} in attesa`;
  if (status === 'approved') return `${n} ${word} ${n === 1 ? 'approvata' : 'approvate'}`;
  return `${n} ${word} ${n === 1 ? 'rifiutata' : 'rifiutate'}`;
}

export default function CreatorAnalyticsScreen({ navigation }: AdminRouteProps<'AdminCreatorAnalytics'>) {
  const p = useAdminPalette();
  const [status, setStatus] = useState<RequestStatus>('pending');

  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList<AnalyticsData>(
    async () => {
      const res = await adminGet<{ items?: unknown; migrationMissing?: boolean }>(
        '/api/admin/analytics-update-requests',
        { status }
      );
      return { items: asArray<AnalyticsRequest>(res?.items), migrationMissing: !!res?.migrationMissing };
    },
    [status]
  );

  const handleAction = useCallback(
    async (id: string, action: 'approve' | 'reject', reviewNotes?: string) => {
      const body: { id: string; action: 'approve' | 'reject'; reviewNotes?: string } = { id, action };
      if (reviewNotes && reviewNotes.trim()) body.reviewNotes = reviewNotes.trim().slice(0, 500);
      try {
        await adminPost('/api/admin/analytics-update-requests', body);
      } catch (err) {
        // Es. 409 "non più pending": si riallinea la lista e si mostra l'errore (AdminActionButtons)
        void reload();
        throw err;
      }
      notifySuccess();
      setData((prev) => (prev ? { ...prev, items: withoutId(prev.items, id) ?? [] } : prev));
      void reload();
    },
    [setData, reload]
  );

  const renderItem = (r: AnalyticsRequest) => {
    const name = (r.creator?.full_name || '').trim() || (r.creator?.username ? `@${r.creator.username}` : '') || 'Creator';
    const creatorId = r.creator_id || null;
    const itemStatus = r.status || status;
    const links = asArray<{ platform?: string | null; url?: string | null }>(r.social_links).filter(
      (s) => !!(s && (s.url || '').trim())
    );

    return (
      <AdminSection>
        <View style={styles.headerRow}>
          <Avatar uri={r.creator?.avatar_url} size={40} />
          <View style={styles.flex}>
            <CardHeader
              title={name}
              subtitle={r.creator?.email || '—'}
              meta={formatAdminDateTime(r.created_at)}
              right={<AdminBadge status={itemStatus} />}
              titleLines={1}
              onPressTitle={creatorId ? () => navigation.navigate('AdminUserDetail', { userId: creatorId }) : undefined}
            />
          </View>
        </View>

        <AdminStatGrid
          style={sharedStyles.gapTop}
          items={[
            {
              label: 'Follower richiesti',
              value: formatCount(r.requested_total_followers),
              tone: 'success',
              icon: 'people-outline',
            },
            {
              label: 'Following richiesti',
              value: formatCount(r.requested_total_following),
              tone: 'info',
              icon: 'person-add-outline',
            },
          ]}
        />

        {r.notes ? (
          <>
            <BlockTitle>Note del creator</BlockTitle>
            <Text style={[sharedStyles.hint, { color: p.text }]}>{r.notes}</Text>
          </>
        ) : null}

        <BlockTitle>Profili social per verifica</BlockTitle>
        {links.length > 0 ? (
          links.map((s, i) => {
            const url = (s.url || '').trim();
            const href = normalizeExternalUrl(url);
            return (
              <TouchableOpacity
                key={`${url}-${i}`}
                disabled={!href}
                onPress={() => {
                  if (href) void openInBrowser(href);
                }}
                activeOpacity={0.6}
                style={styles.socialRow}
              >
                <Text style={[styles.socialPlatform, { color: p.secondary }]}>{platformLabel(s.platform)}:</Text>
                <Text style={[styles.socialUrl, { color: href ? p.accent : p.text }]} numberOfLines={2}>
                  {url}
                </Text>
              </TouchableOpacity>
            );
          })
        ) : (
          <Text style={[sharedStyles.hint, styles.italic, { color: p.tertiary }]}>Nessun profilo social associato.</Text>
        )}

        {itemStatus !== 'pending' && (r.reviewed_at || r.review_notes) ? (
          <>
            <BlockTitle>Revisione</BlockTitle>
            {r.reviewed_at ? (
              <Text style={[sharedStyles.hint, { color: p.secondary }]}>Decisa il {formatAdminDateTime(r.reviewed_at)}</Text>
            ) : null}
            {r.review_notes ? <Text style={[sharedStyles.hint, { color: p.text }]}>{r.review_notes}</Text> : null}
          </>
        ) : null}

        {itemStatus === 'pending' ? (
          <AdminActionButtons
            approveConfirmTitle="Approvare la richiesta?"
            approveConfirmMessage="I nuovi numeri saranno visibili sul profilo pubblico del creator."
            rejectPrompt={{
              title: 'Rifiutare la richiesta?',
              message: 'Puoi aggiungere una nota interna sul motivo (facoltativa).',
              placeholder: 'Nota (facoltativa)',
              maxLength: 500,
            }}
            onApprove={() => handleAction(r.id, 'approve')}
            onReject={(reason) => handleAction(r.id, 'reject', reason)}
          />
        ) : null}
      </AdminSection>
    );
  };

  const items = data ? data.items : null;

  return (
    <AdminScreen
      title="Richieste analytics creator"
      subtitle={items && !data?.migrationMissing ? countLabel(items.length, status) : undefined}
      scroll={false}
    >
      <ApprovalList
        data={items}
        loading={loading}
        refreshing={refreshing}
        error={error}
        onRefresh={() => {
          void refresh();
        }}
        onRetry={() => {
          void reload();
        }}
        keyExtractor={(r) => r.id}
        renderItem={renderItem}
        loadingText="Caricamento richieste analytics…"
        emptyText={
          data?.migrationMissing
            ? 'Sezione non ancora attiva'
            : status === 'pending'
              ? 'Nessuna richiesta in attesa'
              : 'Nessuna richiesta'
        }
        emptyIcon={data?.migrationMissing ? 'construct-outline' : status === 'pending' ? 'checkmark-done-outline' : 'stats-chart-outline'}
        header={
          <View>
            <Text style={[sharedStyles.hint, sharedStyles.intro, { color: p.secondary }]}>
              I creator chiedono di aggiornare il conteggio pubblico di follower / following. Verifica i loro
              profili social, poi approva o rifiuta.
            </Text>
            {data?.migrationMissing ? (
              <AdminNotice tone="warning" title="Migration 152 non ancora applicata">
                {'Esegui supabase/152_CREATOR_ANALYTICS_UPDATE_REQUESTS.sql nel SQL Editor di Supabase per abilitare questa sezione.'}
              </AdminNotice>
            ) : null}
            <AdminSegmented options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          </View>
        }
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
  socialRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 4, gap: 6 },
  socialPlatform: { ...theme.typography.footnote, fontWeight: '600' },
  socialUrl: { ...theme.typography.footnote, flex: 1 },
  italic: { fontStyle: 'italic' },
});
