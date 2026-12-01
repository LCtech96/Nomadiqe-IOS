/**
 * Admin · Richieste Cleaner
 *
 * Porting di components/admin/cleaner-approvals-panel.tsx del sito:
 *  - GET  /api/admin/cleaner-approvals → richieste in attesa (nome, email, esperienza,
 *    assicurazione, accordo firmato, data richiesta).
 *  - POST /api/admin/cleaner-approvals { requestId, action: "approve" } → genera il
 *    Cleaner ID e abilita il cleaner ad accettare ordini.
 *  - POST /api/admin/cleaner-approvals { requestId, action: "reject", rejectionReason? }
 *    → rifiuto con motivo facoltativo (visibile al cleaner).
 */

import React, { useMemo, useState } from 'react';
import { Alert } from 'react-native';

import { adminGet, adminPost, asArray, formatAdminDateTime } from '../../services/admin.service';
import { resolveMediaUrl } from '../../services/explore.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminActionButtons,
  AdminBadge,
  AdminRow,
  AdminScreen,
  AdminSearchBar,
  AdminSection,
  openInBrowser,
  useAdminList,
  type AdminTone,
} from './components/AdminUI';
import {
  AdminListBody,
  AdminListSummary,
  AdminListToolbar,
  matchesQuery,
  openMail,
} from './approvals-users-onboarding/shared';

// ─────────────────────────────────────────────────────────────────────────────
// Tipi (risposta di /api/admin/cleaner-approvals)
// ─────────────────────────────────────────────────────────────────────────────

interface CleanerApprovalRequest {
  id: string;
  cleaner_user_id: string;
  status: string;
  requested_at: string | null;
  created_at: string | null;
  full_name: string | null;
  email: string | null;
  years_experience: number | null;
  insurance_status: string | null;
  agreement_url: string | null;
}

/** Valori di cleaner_profiles.insurance_status: insured / not_insured / pending. */
function insuranceInfo(status?: string | null): { label: string; tone: AdminTone } | null {
  const s = String(status ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'insured') return { label: 'Assicurato', tone: 'success' };
  if (s === 'not_insured') return { label: 'Non assicurato', tone: 'error' };
  if (s === 'pending') return { label: 'In attesa', tone: 'warning' };
  return { label: String(status), tone: 'neutral' };
}

function experienceLabel(years: number | null): string | null {
  if (years === null || years === undefined) return null;
  return years === 1 ? '1 anno' : `${years} anni`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Schermata
// ─────────────────────────────────────────────────────────────────────────────

export default function CleanerApprovalsScreen({ navigation }: AdminRouteProps<'AdminCleanerApprovals'>) {
  const [query, setQuery] = useState('');

  const list = useAdminList<CleanerApprovalRequest[]>(async () => {
    const res = await adminGet<{ requests?: unknown }>('/api/admin/cleaner-approvals');
    return asArray<CleanerApprovalRequest>(res?.requests);
  });

  const requests = useMemo(() => list.data ?? [], [list.data]);

  const visible = useMemo(
    () => requests.filter((r) => matchesQuery(query, [r.full_name, r.email, r.insurance_status])),
    [requests, query]
  );

  const removeRequest = (id: string) => {
    list.setData((prev) => (prev ? prev.filter((r) => r.id !== id) : prev));
  };

  const approve = async (r: CleanerApprovalRequest) => {
    const res = await adminPost<{ success?: boolean; action?: string; cleaner_id?: string | null }>(
      '/api/admin/cleaner-approvals',
      { requestId: r.id, action: 'approve' }
    );
    removeRequest(r.id);
    Alert.alert('Approvato', res?.cleaner_id ? `Cleaner approvato.\nCleaner ID: ${res.cleaner_id}` : 'Cleaner approvato.');
  };

  const reject = async (r: CleanerApprovalRequest, reason?: string) => {
    await adminPost('/api/admin/cleaner-approvals', {
      requestId: r.id,
      action: 'reject',
      rejectionReason: reason || undefined,
    });
    removeRequest(r.id);
    Alert.alert('Rifiutato', 'Richiesta rifiutata.');
  };

  const renderRequest = (r: CleanerApprovalRequest) => {
    const name = (r.full_name || '').trim() || (r.email || '').trim() || 'Cleaner';
    const insurance = insuranceInfo(r.insurance_status);
    const agreement = r.agreement_url ? resolveMediaUrl(r.agreement_url) : '';

    return (
      <AdminSection title={name} right={<AdminBadge status={r.status || 'pending'} />}>
        <AdminRow
          label="Email"
          icon="mail-outline"
          value={r.email}
          copyable
          onPress={r.email ? () => openMail(r.email) : undefined}
        />
        <AdminRow label="Esperienza" icon="ribbon-outline" value={experienceLabel(r.years_experience)} />
        <AdminRow
          label="Assicurazione"
          icon="umbrella-outline"
          value={insurance ? <AdminBadge label={insurance.label} tone={insurance.tone} /> : null}
        />
        <AdminRow
          label="Accordo firmato"
          icon="document-attach-outline"
          value={agreement ? 'Apri documento' : null}
          onPress={agreement ? () => void openInBrowser(agreement) : undefined}
        />
        <AdminRow
          label="Data richiesta"
          icon="calendar-outline"
          value={formatAdminDateTime(r.requested_at || r.created_at)}
        />
        <AdminRow
          label="Scheda utente"
          icon="person-circle-outline"
          value="Apri"
          onPress={() => navigation.navigate('AdminUserDetail', { userId: r.cleaner_user_id })}
          last
        />
        <AdminActionButtons
          approveLabel="Approva"
          rejectLabel="Rifiuta"
          approveConfirmTitle="Approvare il cleaner?"
          approveConfirmMessage={`${name} riceverà un Cleaner ID e potrà accettare ordini.`}
          onApprove={() => approve(r)}
          onReject={(reason) => reject(r, reason)}
          rejectPrompt={{
            title: 'Rifiutare richiesta Cleaner',
            message: 'Opzionale: indica un motivo del rifiuto (visibile al Cleaner).',
            placeholder: 'Es. documentazione incompleta',
            maxLength: 500,
          }}
        />
      </AdminSection>
    );
  };

  const hasData = list.data !== null;

  return (
    <AdminScreen
      title="Richieste Cleaner"
      subtitle={hasData ? `${requests.length} in attesa` : undefined}
      scroll={false}
    >
      {hasData && requests.length > 0 ? (
        <AdminListToolbar>
          <AdminSearchBar value={query} onChangeText={setQuery} placeholder="Cerca nome o email…" />
        </AdminListToolbar>
      ) : null}
      <AdminListBody
        items={visible}
        keyExtractor={(r) => r.id}
        renderItem={renderRequest}
        loading={list.loading}
        refreshing={list.refreshing}
        error={list.error}
        hasData={hasData}
        onRetry={() => {
          void list.reload();
        }}
        onRefresh={() => {
          void list.refresh();
        }}
        loadingText="Caricamento richieste Cleaner…"
        emptyText={
          requests.length === 0
            ? 'Nessuna richiesta di approvazione Cleaner in attesa.'
            : 'Nessuna richiesta corrisponde alla ricerca.'
        }
        emptyIcon="sparkles-outline"
        header={
          requests.length > 0 ? (
            <AdminListSummary>
              Approva o rifiuta le richieste. Solo i Cleaner approvati possono accettare ordini.
            </AdminListSummary>
          ) : null
        }
      />
    </AdminScreen>
  );
}
