/**
 * Admin · Link nella bio
 *
 * Porting di components/admin/bio-link-approval-panel.tsx del sito.
 * - GET  /api/admin/bio-links?status=pending|approved|rejected → { items: [...] } con profilo.
 * - POST /api/admin/bio-links/{id} { action: 'approve' | 'reject' } → { success, status }.
 *   L'utente riceve una notifica; approvato, il link diventa cliccabile nella sua bio.
 *
 * I link (https://, http://, www.) inseriti nella bio non sono cliccabili finché non vengono
 * approvati. Come sul sito la coda predefinita è "In attesa"; in più si possono consultare i
 * link già decisi e cambiare la decisione. Pulsanti: apri il link, copialo, apri il profilo.
 */

import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import {
  adminGet,
  adminPost,
  asArray,
  formatAdminDateTime,
  type AdminProfileLite,
} from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminActionButtons,
  AdminBadge,
  AdminButton,
  AdminScreen,
  AdminSection,
  AdminSegmented,
  copyToClipboard,
  openInBrowser,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  ApprovalList,
  CardHeader,
  PersonLine,
  normalizeExternalUrl,
  notifySuccess,
  sharedStyles,
  withoutId,
} from './approvals-content/shared';

type BioLinkStatus = 'pending' | 'approved' | 'rejected';

const STATUS_OPTIONS: ReadonlyArray<{ value: BioLinkStatus; label: string }> = [
  { value: 'pending', label: 'In attesa' },
  { value: 'approved', label: 'Approvati' },
  { value: 'rejected', label: 'Rifiutati' },
];

interface BioLinkItem {
  id: string;
  user_id?: string | null;
  link_url?: string | null;
  status?: string | null;
  bio_snippet?: string | null;
  created_at?: string | null;
  decided_at?: string | null;
  profile?: AdminProfileLite | null;
}

function countLabel(n: number, status: BioLinkStatus): string {
  if (status === 'pending') return n === 1 ? '1 link in attesa' : `${n} link in attesa`;
  if (status === 'approved') return n === 1 ? '1 link approvato' : `${n} link approvati`;
  return n === 1 ? '1 link rifiutato' : `${n} link rifiutati`;
}

export default function BioLinksScreen({ navigation }: AdminRouteProps<'AdminBioLinks'>) {
  const p = useAdminPalette();
  const [status, setStatus] = useState<BioLinkStatus>('pending');

  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList<BioLinkItem[]>(
    async () => {
      const res = await adminGet<{ items?: unknown }>('/api/admin/bio-links', { status });
      return asArray<BioLinkItem>(res?.items);
    },
    [status]
  );

  const handleAction = useCallback(
    async (itemId: string, action: 'approve' | 'reject') => {
      await adminPost(`/api/admin/bio-links/${encodeURIComponent(itemId)}`, { action });
      notifySuccess();
      // Il link cambia stato: esce dalla lista corrente
      setData((prev) => withoutId(prev, itemId));
      void reload();
    },
    [setData, reload]
  );

  const renderItem = (item: BioLinkItem) => {
    const userId = item.user_id || item.profile?.id || null;
    const rawUrl = (item.link_url || '').trim();
    const openUrl = normalizeExternalUrl(rawUrl);
    const itemStatus = item.status || status;
    const metaParts = [
      item.created_at ? `Inviato il ${formatAdminDateTime(item.created_at)}` : null,
      item.decided_at ? `deciso il ${formatAdminDateTime(item.decided_at)}` : null,
    ].filter((v): v is string => !!v);

    return (
      <AdminSection>
        <CardHeader
          title={rawUrl || 'Link non indicato'}
          accentTitle
          meta={metaParts.join(' · ') || null}
          right={<AdminBadge status={itemStatus} />}
        />

        <PersonLine
          profile={item.profile}
          fallback={userId ?? undefined}
          onPress={userId ? () => navigation.navigate('AdminUserDetail', { userId }) : undefined}
        />

        {item.bio_snippet ? (
          <View style={[sharedStyles.quote, sharedStyles.gapTop, { borderLeftColor: p.border }]}>
            <Text style={[sharedStyles.hint, { color: p.secondary }]} numberOfLines={4}>
              “{item.bio_snippet}”
            </Text>
          </View>
        ) : null}

        <View style={sharedStyles.buttonsRow}>
          {openUrl ? (
            <AdminButton
              label="Apri link"
              icon="open-outline"
              variant="soft"
              size="sm"
              onPress={() => {
                void openInBrowser(openUrl);
              }}
            />
          ) : null}
          {rawUrl ? (
            <AdminButton
              label="Copia"
              icon="copy-outline"
              variant="soft"
              tone="neutral"
              size="sm"
              onPress={() => {
                void copyToClipboard(rawUrl);
              }}
            />
          ) : null}
          {userId ? (
            <AdminButton
              label="Profilo"
              icon="person-outline"
              variant="soft"
              tone="neutral"
              size="sm"
              onPress={() => navigation.navigate('ViewUserProfile', { userId })}
            />
          ) : null}
        </View>

        {itemStatus === 'pending' ? (
          <AdminActionButtons
            approveConfirmTitle="Approvare il link?"
            approveConfirmMessage="Il link diventerà cliccabile nella bio e l'utente riceverà una notifica."
            rejectConfirmTitle="Rifiutare il link?"
            rejectConfirmMessage="Il link resterà visibile come testo ma non sarà cliccabile. L'utente riceverà una notifica."
            onApprove={() => handleAction(item.id, 'approve')}
            onReject={() => handleAction(item.id, 'reject')}
          />
        ) : itemStatus === 'approved' ? (
          <AdminActionButtons
            hideApprove
            rejectLabel="Revoca approvazione"
            rejectConfirmTitle="Revocare l'approvazione?"
            rejectConfirmMessage="Il link non sarà più cliccabile nella bio. L'utente riceverà una notifica."
            onApprove={() => undefined}
            onReject={() => handleAction(item.id, 'reject')}
          />
        ) : (
          <AdminActionButtons
            hideReject
            approveConfirmTitle="Approvare il link?"
            approveConfirmMessage="Il link diventerà cliccabile nella bio e l'utente riceverà una notifica."
            onApprove={() => handleAction(item.id, 'approve')}
            onReject={() => undefined}
          />
        )}
      </AdminSection>
    );
  };

  return (
    <AdminScreen
      title="Link nella bio"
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
        loadingText="Caricamento link…"
        emptyText={
          status === 'pending'
            ? 'Nessun link in attesa di approvazione'
            : status === 'approved'
              ? 'Nessun link approvato'
              : 'Nessun link rifiutato'
        }
        emptyIcon={status === 'pending' ? 'checkmark-done-outline' : 'link-outline'}
        header={
          <View>
            <Text style={[sharedStyles.hint, sharedStyles.intro, { color: p.secondary }]}>
              {'I link (https://, http://, www.) inseriti nella bio non sono cliccabili finché non vengono approvati.'}
            </Text>
            <AdminSegmented options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          </View>
        }
      />
    </AdminScreen>
  );
}
