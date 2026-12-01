/**
 * Admin · Jolly in attesa di approvazione
 *
 * Porting di components/admin/jolly-pending-approval-panel.tsx del sito:
 *  - GET  /api/admin/jolly-pending-approval → jolly registrati non ancora approvati
 *    (jolly_approval_status nullo o "pending", a qualsiasi punto dell'onboarding).
 *  - POST /api/admin/jolly-pending-approval/approve { userId } → approvazione: il jolly
 *    riceve un'email e può usare la dashboard.
 * Come sul sito non esiste un "rifiuta". In più: ricerca, filtri per stato,
 * chiamata / email con un tocco e accesso alla scheda utente.
 */

import React, { useMemo, useState } from 'react';
import { View, Alert } from 'react-native';

import {
  adminGet,
  adminPost,
  asArray,
  formatAdminDate,
  formatAdminDateTime,
} from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminBadge,
  AdminButton,
  AdminRow,
  AdminScreen,
  AdminSearchBar,
  AdminSection,
  AdminSegmented,
  adminStatusInfo,
  confirmAlert,
  useAdminAction,
  useAdminList,
} from './components/AdminUI';
import {
  AdminListBody,
  AdminListSummary,
  AdminListToolbar,
  matchesQuery,
  openMail,
  openTel,
  sharedStyles,
} from './approvals-users-onboarding/shared';

// ─────────────────────────────────────────────────────────────────────────────
// Tipi (risposta di /api/admin/jolly-pending-approval)
// ─────────────────────────────────────────────────────────────────────────────

interface PendingJolly {
  id: string;
  email: string | null;
  phone_number: string | null;
  full_name: string | null;
  username: string | null;
  onboarding_completed: boolean | null;
  jolly_approval_status: string | null;
  updated_at: string | null;
  created_at: string | null;
}

type JollyFilter = 'all' | 'ready' | 'progress';

function jollyName(j: PendingJolly): string {
  return (j.full_name || '').trim() || (j.username || '').trim() || (j.email || '').trim() || 'Jolly';
}

// ─────────────────────────────────────────────────────────────────────────────
// Schermata
// ─────────────────────────────────────────────────────────────────────────────

export default function JollyPendingScreen({ navigation }: AdminRouteProps<'AdminJollyPending'>) {
  const action = useAdminAction();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<JollyFilter>('all');

  const list = useAdminList<PendingJolly[]>(async () => {
    const res = await adminGet<{ jollies?: unknown }>('/api/admin/jolly-pending-approval');
    return asArray<PendingJolly>(res?.jollies);
  });

  const jollies = useMemo(() => list.data ?? [], [list.data]);

  const readyCount = useMemo(() => jollies.filter((j) => !!j.onboarding_completed).length, [jollies]);

  const visible = useMemo(
    () =>
      jollies.filter((j) => {
        if (filter === 'ready' && !j.onboarding_completed) return false;
        if (filter === 'progress' && j.onboarding_completed) return false;
        return matchesQuery(query, [j.full_name, j.username, j.email, j.phone_number]);
      }),
    [jollies, filter, query]
  );

  const approve = (j: PendingJolly) => {
    const name = jollyName(j);
    confirmAlert(
      'Approvare questo jolly?',
      `${name} riceverà un'email e potrà usare la dashboard jolly.`,
      () => {
        void action.run(`approve:${j.id}`, async () => {
          const res = await adminPost<{ success?: boolean }>('/api/admin/jolly-pending-approval/approve', {
            userId: j.id,
          });
          list.setData((prev) => (prev ? prev.filter((x) => x.id !== j.id) : prev));
          Alert.alert(
            'Jolly approvato',
            'Il profilo è stato approvato; il jolly riceverà un\'email e potrà usare la dashboard.'
          );
          return res;
        });
      },
      { confirmLabel: 'Approva' }
    );
  };

  const renderJolly = (j: PendingJolly) => {
    const busy = action.isBusy(`approve:${j.id}`);
    const phone = (j.phone_number || '').trim();
    const showUsername = !!(j.username && (j.full_name || '').trim());
    const approval = adminStatusInfo(j.jolly_approval_status || 'pending');

    return (
      <AdminSection
        title={jollyName(j)}
        subtitle={showUsername ? `@${j.username}` : undefined}
        right={
          <AdminBadge
            label={j.onboarding_completed ? 'Completato' : 'In corso'}
            tone={j.onboarding_completed ? 'warning' : 'neutral'}
          />
        }
      >
        <AdminRow
          label="Email"
          icon="mail-outline"
          value={j.email}
          copyable
          onPress={j.email ? () => openMail(j.email) : undefined}
        />
        <AdminRow
          label="Cellulare"
          icon="call-outline"
          value={phone || null}
          mono
          copyable
          onPress={phone ? () => openTel(phone) : undefined}
        />
        <AdminRow
          label="Stato"
          icon="hourglass-outline"
          value={
            j.onboarding_completed
              ? 'Onboarding completato — in attesa di approvazione'
              : 'Registrato — onboarding in corso'
          }
        />
        <AdminRow
          label="Approvazione"
          icon="shield-checkmark-outline"
          value={<AdminBadge label={approval.label} tone={approval.tone} />}
        />
        <AdminRow label="Ultimo aggiornamento" icon="time-outline" value={formatAdminDateTime(j.updated_at)} />
        <AdminRow label="Registrato il" icon="calendar-outline" value={formatAdminDate(j.created_at)} last />
        <View style={sharedStyles.actions}>
          <AdminButton
            label="Scheda utente"
            icon="person-circle-outline"
            variant="soft"
            tone="neutral"
            size="sm"
            onPress={() => navigation.navigate('AdminUserDetail', { userId: j.id })}
            style={sharedStyles.grow}
          />
          <AdminButton
            label="Approva"
            icon="checkmark-circle-outline"
            tone="success"
            size="sm"
            loading={busy}
            disabled={action.anyBusy && !busy}
            onPress={() => approve(j)}
            style={sharedStyles.grow}
          />
        </View>
      </AdminSection>
    );
  };

  const hasData = list.data !== null;

  return (
    <AdminScreen
      title="Jolly in attesa di approvazione"
      subtitle={hasData ? `${jollies.length} da approvare` : undefined}
      scroll={false}
    >
      {hasData ? (
        <AdminListToolbar>
          <AdminSearchBar value={query} onChangeText={setQuery} placeholder="Cerca nome, email, telefono…" />
          <AdminSegmented
            options={[
              { value: 'all', label: 'Tutti', count: jollies.length },
              { value: 'ready', label: 'Onboarding completato', count: readyCount },
              { value: 'progress', label: 'Onboarding in corso', count: jollies.length - readyCount },
            ]}
            value={filter}
            onChange={setFilter}
          />
        </AdminListToolbar>
      ) : null}
      <AdminListBody
        items={visible}
        keyExtractor={(j) => j.id}
        renderItem={renderJolly}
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
        loadingText="Caricamento jolly…"
        emptyText={
          jollies.length === 0 ? 'Nessun jolly in attesa di approvazione al momento.' : 'Nessun jolly corrisponde alla ricerca.'
        }
        emptyIcon="construct-outline"
        extraData={action.busyKey}
        header={
          <AdminListSummary>
            Jolly che attendono lo sblocco dal team Nomadiqe per accedere alla dashboard.
          </AdminListSummary>
        }
      />
    </AdminScreen>
  );
}
