/**
 * Admin · Richieste link social (host → creator)
 *
 * Porting di components/admin/social-link-requests-panel.tsx del sito.
 * - GET  /api/admin/social-link-requests?status=pending|approved|rejected|all → { items: [...] }
 *   con host richiedente e creator; display_url è l'etichetta ripulita, display_href il link
 *   cliccabile (o null).
 * - POST /api/admin/social-link-requests/{id}/approve  (senza body) → { success }
 * - POST /api/admin/social-link-requests/{id}/reject   (senza body) → { success }
 *   In entrambi i casi l'host riceve email e notifica in app. Solo le richieste "pending"
 *   si possono decidere (altrimenti 404 "Richiesta non trovata o già elaborata").
 *
 * L'host chiede di aprire un URL social del creator: approvando si autorizza il redirect dal
 * profilo. Come sul sito la coda predefinita è "In attesa"; in più si consultano le richieste
 * già decise (sola lettura).
 */

import React, { useCallback, useState } from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import {
  adminDisplayName,
  adminGet,
  adminPost,
  asArray,
  formatAdminDateTime,
  type AdminProfileLite,
} from '../../services/admin.service';
import { theme } from '../../theme';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminActionButtons,
  AdminBadge,
  AdminRow,
  AdminScreen,
  AdminSection,
  AdminSegmented,
  openInBrowser,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  ApprovalList,
  BlockTitle,
  CardHeader,
  ageFromBirthDate,
  notifySuccess,
  platformLabel,
  roleLabel,
  sharedStyles,
  withoutId,
} from './approvals-content/shared';

type RequestStatus = 'pending' | 'approved' | 'rejected' | 'all';

const STATUS_OPTIONS: ReadonlyArray<{ value: RequestStatus; label: string }> = [
  { value: 'pending', label: 'In attesa' },
  { value: 'approved', label: 'Approvate' },
  { value: 'rejected', label: 'Rifiutate' },
  { value: 'all', label: 'Tutte' },
];

interface SocialPerson extends AdminProfileLite {
  phone_number?: string | null;
  birth_date?: string | null;
  nationality_country_code?: string | null;
}

interface SocialLinkRequest {
  id: string;
  host_id?: string | null;
  creator_id?: string | null;
  platform?: string | null;
  display_url?: string | null;
  display_href?: string | null;
  status?: string | null;
  created_at?: string | null;
  host?: SocialPerson | null;
  creator?: SocialPerson | null;
}

function countLabel(n: number, status: RequestStatus): string {
  const word = n === 1 ? 'richiesta' : 'richieste';
  switch (status) {
    case 'pending':
      return `${n} ${word} in attesa`;
    case 'approved':
      return `${n} ${word} ${n === 1 ? 'approvata' : 'approvate'}`;
    case 'rejected':
      return `${n} ${word} ${n === 1 ? 'rifiutata' : 'rifiutate'}`;
    default:
      return `${n} ${word}`;
  }
}

/** Link da aprire: display_href, altrimenti display_url se è già un URL http(s). */
function requestHref(item: SocialLinkRequest): string | null {
  if (item.display_href) return item.display_href;
  const url = (item.display_url || '').trim();
  return /^https?:\/\//i.test(url) ? url : null;
}

export default function SocialLinkRequestsScreen({ navigation }: AdminRouteProps<'AdminSocialLinkRequests'>) {
  const p = useAdminPalette();
  const [status, setStatus] = useState<RequestStatus>('pending');

  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList<SocialLinkRequest[]>(
    async () => {
      const res = await adminGet<{ items?: unknown }>('/api/admin/social-link-requests', { status });
      return asArray<SocialLinkRequest>(res?.items);
    },
    [status]
  );

  const handleAction = useCallback(
    async (id: string, action: 'approve' | 'reject') => {
      try {
        await adminPost(`/api/admin/social-link-requests/${encodeURIComponent(id)}/${action}`);
      } catch (err) {
        // Es. 404 "già elaborata": si riallinea la lista e si mostra l'errore (AdminActionButtons)
        void reload();
        throw err;
      }
      notifySuccess();
      if (status === 'all') {
        // Nella vista "Tutte" la richiesta resta, con il nuovo stato
        const nextStatus = action === 'approve' ? 'approved' : 'rejected';
        setData((prev) => (prev ? prev.map((r) => (r.id === id ? { ...r, status: nextStatus } : r)) : prev));
      } else {
        setData((prev) => withoutId(prev, id));
      }
      void reload();
    },
    [status, setData, reload]
  );

  const openUser = (userId?: string | null) =>
    userId ? () => navigation.navigate('AdminUserDetail', { userId }) : undefined;

  const renderPerson = (person: SocialPerson | null | undefined, userId: string | null, kind: 'host' | 'creator') => {
    const username = (person?.username || '').trim();
    const rows: Array<{ label: string; value: string | null; copy?: boolean }> = [
      { label: 'Username', value: username ? `@${username}` : null },
      { label: 'Email', value: person?.email || null, copy: true },
      { label: 'Cellulare', value: person?.phone_number || null, copy: true },
    ];
    if (kind === 'host') {
      rows.push({ label: 'Ruolo', value: roleLabel(person?.role || 'host') });
    } else {
      const age = ageFromBirthDate(person?.birth_date);
      rows.push({ label: 'Età', value: age !== null ? String(age) : null });
      rows.push({
        label: 'Nazionalità',
        value: person?.nationality_country_code ? person.nationality_country_code.toUpperCase() : null,
      });
    }
    const name = person?.full_name || person?.username ? adminDisplayName(person) : null;
    return (
      <View>
        <AdminRow label="Nome" value={name} onPress={openUser(userId)} />
        {rows.map((r, i) => (
          <AdminRow key={r.label} label={r.label} value={r.value} copyable={r.copy && !!r.value} last={i === rows.length - 1} />
        ))}
      </View>
    );
  };

  const renderItem = (item: SocialLinkRequest) => {
    const href = requestHref(item);
    const label = (item.display_url || '').trim() || href || 'Link non indicato';
    const itemStatus = item.status || 'pending';
    const hostId = item.host_id || item.host?.id || null;
    const creatorId = item.creator_id || item.creator?.id || null;

    return (
      <AdminSection>
        <CardHeader
          title={platformLabel(item.platform)}
          meta={item.created_at ? `Richiesta il ${formatAdminDateTime(item.created_at)}` : null}
          right={<AdminBadge status={itemStatus} />}
        />

        {href ? (
          <TouchableOpacity
            onPress={() => {
              void openInBrowser(href);
            }}
            activeOpacity={0.6}
            style={styles.linkRow}
            accessibilityRole="link"
          >
            <Text style={[styles.linkText, { color: p.accent }]}>{label}</Text>
            <Ionicons name="open-outline" size={15} color={p.accent} style={styles.linkIcon} />
          </TouchableOpacity>
        ) : (
          <Text style={[styles.linkText, sharedStyles.gapTop, { color: p.text }]} selectable>
            {label}
          </Text>
        )}

        <BlockTitle>Host richiedente</BlockTitle>
        {renderPerson(item.host, hostId, 'host')}

        <BlockTitle>Creator</BlockTitle>
        {renderPerson(item.creator, creatorId, 'creator')}

        {itemStatus === 'pending' ? (
          <AdminActionButtons
            approveConfirmTitle="Approvare la richiesta?"
            approveConfirmMessage="L'host potrà aprire il link social dal profilo del creator e riceverà email e notifica in app."
            rejectConfirmTitle="Rifiutare la richiesta?"
            rejectConfirmMessage="L'host sarà informato via email e notifica in app."
            onApprove={() => handleAction(item.id, 'approve')}
            onReject={() => handleAction(item.id, 'reject')}
          />
        ) : null}
      </AdminSection>
    );
  };

  return (
    <AdminScreen
      title="Richieste link social"
      subtitle={data ? countLabel(data.length, status) : undefined}
      scroll={false}
    >
      <ApprovalList
        data={data}
        loading={loading}
        refreshing={refreshing}
        error={error}
        onRefresh={() => {
          void refresh();
        }}
        onRetry={() => {
          void reload();
        }}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        loadingText="Caricamento richieste link social…"
        emptyText={status === 'pending' ? 'Nessuna richiesta in attesa' : 'Nessuna richiesta'}
        emptyIcon={status === 'pending' ? 'checkmark-done-outline' : 'share-social-outline'}
        header={
          <View>
            <Text style={[sharedStyles.hint, sharedStyles.intro, { color: p.secondary }]}>
              {'L\'host chiede di aprire un URL social del creator. Approva per autorizzare il redirect dal profilo.'}
            </Text>
            <AdminSegmented options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          </View>
        }
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  linkRow: { flexDirection: 'row', alignItems: 'center', marginTop: theme.spacing.md },
  linkText: { ...theme.typography.subheadline, fontWeight: '600', flexShrink: 1 },
  linkIcon: { marginLeft: 6 },
});
