/**
 * Admin · Waitlist
 *
 * Porting di components/admin/waitlist-admin-panel.tsx del sito:
 *  - GET  /api/admin/waitlist/pending → richieste in attesa (gli host sono esclusi: completano
 *    subito l'onboarding e si sbloccano dalla scheda utente con i toggle).
 *  - POST /api/admin/waitlist/approve { id } → approvazione + email con il link per completare
 *    la registrazione (risposta con l'ID Resend).
 *  - POST /api/admin/waitlist/send-email { email, subject, body } → email personalizzata.
 *  - POST /api/admin/waitlist/standby { id } → "Sei in standby" (stato standby + email): la
 *    route esiste sul sito anche se il pannello web non la mostra più.
 * In più: ricerca e filtro per ruolo.
 */

import React, { useMemo, useState } from 'react';
import { View, Alert } from 'react-native';

import { adminGet, adminPost, asArray, formatAdminDate } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminButton,
  AdminRow,
  AdminScreen,
  AdminSearchBar,
  AdminSection,
  AdminSegmented,
  confirmAlert,
  useAdminAction,
  useAdminList,
} from './components/AdminUI';
import {
  EmailComposeModal,
  RoleBadge,
  UsersListBody,
  UsersSummary,
  UsersToolbar,
  matchesQuery,
  normRole,
  openMail,
  openTel,
  usersStyles,
} from './users/UsersShared';

interface WaitlistRequest {
  id: string;
  full_name: string | null;
  email: string | null;
  username: string | null;
  phone_number: string | null;
  role: string | null;
  created_at: string | null;
}

type RoleFilter = 'all' | 'creator' | 'jolly' | 'traveler' | 'other';

const DEFAULT_SUBJECT = 'Nomadiqe — Aggiornamento sulla tua richiesta';
const DEFAULT_BODY =
  'Ciao,\n\nTi scriviamo per aggiornarti sulla tua richiesta di accesso alla waitlist Nomadiqe.\n\nA presto,\nIl Team Nomadiqe';

function requestName(r: WaitlistRequest): string {
  return (r.full_name || '').trim() || (r.username || '').trim() || (r.email || '').trim() || 'Richiesta';
}

export default function WaitlistScreen(_props: AdminRouteProps<'AdminWaitlist'>) {
  const action = useAdminAction();
  const { run, busyKey } = action;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RoleFilter>('all');
  const [emailTarget, setEmailTarget] = useState<WaitlistRequest | null>(null);
  const [sendingEmail, setSendingEmail] = useState(false);

  const list = useAdminList<WaitlistRequest[]>(async () => {
    const res = await adminGet<{ requests?: unknown }>('/api/admin/waitlist/pending');
    // Gli host non si gestiscono più da qui (l'API li esclude già: difesa per righe storiche)
    return asArray<WaitlistRequest>(res?.requests).filter((r) => normRole(r.role) !== 'host');
  });

  const requests = useMemo(() => list.data ?? [], [list.data]);

  const counts = useMemo(() => {
    const c = { creator: 0, jolly: 0, traveler: 0, other: 0 };
    for (const r of requests) {
      const role = normRole(r.role);
      if (role === 'creator' || role === 'jolly' || role === 'traveler') c[role] += 1;
      else c.other += 1;
    }
    return c;
  }, [requests]);

  const visible = useMemo(
    () =>
      requests.filter((r) => {
        const role = normRole(r.role);
        if (filter === 'other' && (role === 'creator' || role === 'jolly' || role === 'traveler')) return false;
        if (filter !== 'all' && filter !== 'other' && role !== filter) return false;
        return matchesQuery(query, [r.full_name, r.email, r.username, r.phone_number, r.role]);
      }),
    [requests, filter, query]
  );

  const removeRequest = (id: string) => {
    list.setData((prev) => (prev ? prev.filter((x) => x.id !== id) : prev));
  };

  const approve = (r: WaitlistRequest) => {
    confirmAlert(
      'Approvare la richiesta?',
      `${requestName(r)} riceverà l'email di conferma con il link per completare la registrazione.`,
      () => {
        void run(`approve:${r.id}`, async () => {
          const res = await adminPost<{ messageId?: string }>('/api/admin/waitlist/approve', { id: r.id });
          removeRequest(r.id);
          const mid = typeof res?.messageId === 'string' ? res.messageId : undefined;
          Alert.alert(
            'Approvato',
            mid
              ? `Email di conferma inviata con link per completare la registrazione. ID Resend: ${mid}`
              : 'Email di conferma inviata con link per completare la registrazione.'
          );
        });
      },
      { confirmLabel: 'Approva' }
    );
  };

  const standby = (r: WaitlistRequest) => {
    confirmAlert(
      'Mettere in standby?',
      `${requestName(r)} riceverà l'email "Sei in standby" e la richiesta uscirà dalla lista delle richieste in attesa.`,
      () => {
        void run(`standby:${r.id}`, async () => {
          await adminPost('/api/admin/waitlist/standby', { id: r.id });
          removeRequest(r.id);
          Alert.alert('In standby', 'Richiesta messa in standby ed email inviata.');
        });
      },
      { confirmLabel: 'Standby' }
    );
  };

  const sendEmail = async (subject: string, body: string) => {
    if (!emailTarget?.email) return;
    const target = emailTarget;
    setSendingEmail(true);
    try {
      const res = await run(
        `email:${target.id}`,
        () => adminPost<{ success?: boolean }>('/api/admin/waitlist/send-email', { email: target.email, subject, body }),
        { errorFallback: 'Errore durante l\'invio.' }
      );
      if (res !== undefined) {
        setEmailTarget(null);
        Alert.alert('Email inviata', `Inviata a ${target.email}`);
      }
    } finally {
      setSendingEmail(false);
    }
  };

  const renderRequest = (r: WaitlistRequest) => {
    const approving = busyKey === `approve:${r.id}`;
    const standingBy = busyKey === `standby:${r.id}`;
    const otherBusy = busyKey !== null && !approving && !standingBy;
    const phone = (r.phone_number || '').trim();
    return (
      <AdminSection
        title={requestName(r)}
        subtitle={r.username && (r.full_name || '').trim() ? `@${r.username}` : undefined}
        right={<RoleBadge role={r.role} />}
      >
        <AdminRow
          label="Email"
          icon="mail-outline"
          value={r.email}
          copyable
          onPress={r.email ? () => openMail(r.email) : undefined}
        />
        <AdminRow
          label="Telefono"
          icon="call-outline"
          value={phone || null}
          mono
          copyable
          onPress={phone ? () => openTel(phone) : undefined}
        />
        <AdminRow label="Username" icon="at-outline" value={r.username ? `@${r.username}` : null} />
        <AdminRow label="Data richiesta" icon="calendar-outline" value={formatAdminDate(r.created_at)} last />
        <View style={usersStyles.actions}>
          <AdminButton
            label="Email personalizzata"
            icon="mail-outline"
            variant="soft"
            tone="primary"
            size="sm"
            disabled={!r.email || otherBusy || approving || standingBy}
            onPress={() => setEmailTarget(r)}
            style={usersStyles.grow}
          />
          <AdminButton
            label="Standby"
            icon="pause-circle-outline"
            variant="soft"
            tone="neutral"
            size="sm"
            loading={standingBy}
            disabled={otherBusy || approving}
            onPress={() => standby(r)}
            style={usersStyles.grow}
          />
          <AdminButton
            label="Approva"
            icon="checkmark-circle-outline"
            tone="success"
            size="sm"
            loading={approving}
            disabled={otherBusy || standingBy}
            onPress={() => approve(r)}
            style={usersStyles.grow}
          />
        </View>
      </AdminSection>
    );
  };

  const hasData = list.data !== null;

  return (
    <AdminScreen title="Waitlist" subtitle={hasData ? `${requests.length} richieste in attesa` : undefined} scroll={false}>
      {hasData ? (
        <UsersToolbar>
          <AdminSearchBar value={query} onChangeText={setQuery} placeholder="Cerca nome, email, username, telefono…" />
          <AdminSegmented<RoleFilter>
            options={[
              { value: 'all', label: 'Tutte', count: requests.length },
              { value: 'creator', label: 'Creator', count: counts.creator },
              { value: 'jolly', label: 'Jolly', count: counts.jolly },
              { value: 'traveler', label: 'Traveler', count: counts.traveler },
              { value: 'other', label: 'Altri', count: counts.other },
            ]}
            value={filter}
            onChange={setFilter}
          />
        </UsersToolbar>
      ) : null}
      <UsersListBody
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
        loadingText="Caricamento richieste…"
        emptyText={requests.length === 0 ? 'Nessuna richiesta in attesa.' : 'Nessuna richiesta corrisponde alla ricerca.'}
        emptyHint={
          requests.length === 0
            ? 'Gli host non passano più da qui: completano direttamente l\'onboarding e si gestiscono dalla scheda utente (toggle QL Embed / Dashboard).'
            : undefined
        }
        emptyIcon="hourglass-outline"
        extraData={busyKey}
        header={
          requests.length > 0 ? (
            <UsersSummary>
              Nota: gli host non compaiono più qui. Vanno direttamente all&apos;onboarding e si sbloccano dalla scheda
              utente con i toggle QL Embed / Dashboard.
              {query.trim() || filter !== 'all' ? ` Mostrate ${visible.length} di ${requests.length}.` : ''}
            </UsersSummary>
          ) : null
        }
      />

      <EmailComposeModal
        visible={!!emailTarget}
        title="Email personalizzata"
        recipient={emailTarget?.email ?? null}
        description="Scrivi un'email personalizzata. Il testo verrà formattato (a capo = nuova riga)."
        initialSubject={DEFAULT_SUBJECT}
        initialBody={DEFAULT_BODY}
        bodyLabel="Corpo"
        sending={sendingEmail}
        onCancel={() => setEmailTarget(null)}
        onSend={(subject, body) => {
          void sendEmail(subject, body);
        }}
      />
    </AdminScreen>
  );
}
