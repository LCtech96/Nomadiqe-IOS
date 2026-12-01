/**
 * Admin · Host in attesa di sblocco
 *
 * Porting di components/admin/host-pending-approval-panel.tsx del sito:
 *  - GET  /api/admin/hosts-pending-approval → tutti gli host non ancora sbloccati
 *    (a qualsiasi step dell'onboarding) con chi li ha invitati (referral host o creator).
 *  - POST /api/payment-activation/approve { userId } → sblocco: profilo approvato,
 *    onboarding completato (step 6), dashboard abilitata ed email all'utente.
 * Come sul sito non esiste un "rifiuta". In più rispetto al sito: ricerca, filtri per
 * stato, chiamata / email con un tocco e accesso diretto alla scheda utente.
 */

import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';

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
  confirmAlert,
  useAdminAction,
  useAdminList,
  useAdminPalette,
  type AdminTone,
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
// Tipi (risposta di /api/admin/hosts-pending-approval)
// ─────────────────────────────────────────────────────────────────────────────

interface HostReferrer {
  type: 'host' | 'creator';
  id: string;
  fullName: string | null;
  username: string | null;
  email: string | null;
}

interface PendingHost {
  id: string;
  email: string | null;
  phone_number: string | null;
  full_name: string | null;
  username: string | null;
  onboarding_completed: boolean | null;
  onboarding_step: number | null;
  payment_activation_approved?: boolean | null;
  updated_at: string | null;
  created_at: string | null;
  referrer?: HostReferrer | null;
}

/** Fase dell'onboarding: completato senza sblocco, in revisione (step 6), in corso. */
type HostStage = 'completed' | 'review' | 'progress';
type HostFilter = 'all' | 'ready' | 'progress';

function hostStage(h: PendingHost): HostStage {
  if (h.onboarding_completed) return 'completed';
  if ((h.onboarding_step ?? 0) >= 6) return 'review';
  return 'progress';
}

const STAGE_BADGE: Record<HostStage, { label: string; tone: AdminTone }> = {
  completed: { label: 'Completato', tone: 'warning' },
  review: { label: 'In revisione', tone: 'info' },
  progress: { label: 'In corso', tone: 'neutral' },
};

/** Stesse etichette del sito (admin.hostPending.badge*). */
function stageDescription(h: PendingHost): string {
  const stage = hostStage(h);
  if (stage === 'completed') return 'Onboarding segnato completo — sblocco admin mancante';
  if (stage === 'review') return 'Step 6 / In revisione Nomadiqe — in attesa sblocco';
  const step = h.onboarding_step ?? 0;
  return `Registrato — onboarding in corso${step > 0 ? ` (step ${step})` : ''}`;
}

function hostName(h: PendingHost): string {
  return (h.full_name || '').trim() || (h.username || '').trim() || (h.email || '').trim() || 'Host';
}

function referrerName(r: HostReferrer): string {
  return (r.fullName || '').trim() || (r.username ? `@${r.username}` : '') || r.email || '—';
}

// ─────────────────────────────────────────────────────────────────────────────
// Schermata
// ─────────────────────────────────────────────────────────────────────────────

export default function HostPendingScreen({ navigation }: AdminRouteProps<'AdminHostPending'>) {
  const p = useAdminPalette();
  const action = useAdminAction();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<HostFilter>('all');

  const list = useAdminList<PendingHost[]>(async () => {
    const res = await adminGet<{ hosts?: unknown }>('/api/admin/hosts-pending-approval');
    return asArray<PendingHost>(res?.hosts);
  });

  const hosts = useMemo(() => list.data ?? [], [list.data]);

  const counts = useMemo(() => {
    let ready = 0;
    let progress = 0;
    for (const h of hosts) {
      if (hostStage(h) === 'progress') progress += 1;
      else ready += 1;
    }
    return { ready, progress };
  }, [hosts]);

  const visible = useMemo(
    () =>
      hosts.filter((h) => {
        const stage = hostStage(h);
        if (filter === 'ready' && stage === 'progress') return false;
        if (filter === 'progress' && stage !== 'progress') return false;
        return matchesQuery(query, [
          h.full_name,
          h.username,
          h.email,
          h.phone_number,
          h.referrer?.fullName,
          h.referrer?.username,
          h.referrer?.email,
        ]);
      }),
    [hosts, filter, query]
  );

  const unlock = (h: PendingHost) => {
    const name = hostName(h);
    confirmAlert(
      'Sbloccare questo host?',
      `${name} verrà approvato: potrà usare la dashboard host, KOL&BED e le funzioni della piattaforma e riceverà un'email di conferma.`,
      () => {
        void action.run(`unlock:${h.id}`, async () => {
          const res = await adminPost<{ success?: boolean; emailSent?: boolean }>(
            '/api/payment-activation/approve',
            { userId: h.id }
          );
          // Tolto dalla lista: non è più "in attesa di sblocco"
          list.setData((prev) => (prev ? prev.filter((x) => x.id !== h.id) : prev));
          Alert.alert(
            'Host sbloccato',
            res?.emailSent === false
              ? 'Il profilo è stato approvato, ma l\'email all\'utente non è stata inviata (indirizzo mancante o errore di invio).'
              : 'Il profilo è stato approvato; l\'utente riceverà un\'email e potrà usare la dashboard host.'
          );
          return res;
        });
      },
      { confirmLabel: 'Sblocca' }
    );
  };

  const renderHost = (h: PendingHost) => {
    const stage = hostStage(h);
    const badge = STAGE_BADGE[stage];
    const busy = action.isBusy(`unlock:${h.id}`);
    const ref = h.referrer;
    const phone = (h.phone_number || '').trim();
    const showUsername = !!(h.username && (h.full_name || '').trim());

    return (
      <AdminSection
        title={hostName(h)}
        subtitle={showUsername ? `@${h.username}` : undefined}
        right={<AdminBadge label={badge.label} tone={badge.tone} />}
      >
        <AdminRow
          label="Email"
          icon="mail-outline"
          value={h.email}
          copyable
          onPress={h.email ? () => openMail(h.email) : undefined}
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
          label="Invitato da"
          icon="person-add-outline"
          value={
            ref ? (
              <View style={sharedStyles.valueColumn}>
                <Text style={[sharedStyles.inlineTextBold, { color: p.text }]} numberOfLines={1}>
                  {referrerName(ref)}
                </Text>
                {ref.email ? (
                  <Text style={[sharedStyles.inlineText, { color: p.secondary }]} numberOfLines={1}>
                    {ref.email}
                  </Text>
                ) : null}
                <AdminBadge
                  label={ref.type === 'creator' ? 'via creator' : 'via host'}
                  tone={ref.type === 'creator' ? 'primary' : 'info'}
                  style={styles.badgeEnd}
                />
              </View>
            ) : null
          }
        />
        <AdminRow label="Stato onboarding" icon="hourglass-outline" value={stageDescription(h)} />
        <AdminRow label="Ultimo aggiornamento" icon="time-outline" value={formatAdminDateTime(h.updated_at)} />
        <AdminRow label="Registrato il" icon="calendar-outline" value={formatAdminDate(h.created_at)} last />
        <View style={sharedStyles.actions}>
          <AdminButton
            label="Scheda utente"
            icon="person-circle-outline"
            variant="soft"
            tone="neutral"
            size="sm"
            onPress={() => navigation.navigate('AdminUserDetail', { userId: h.id })}
            style={sharedStyles.grow}
          />
          <AdminButton
            label="Sblocca / approva"
            icon="lock-open-outline"
            tone="success"
            size="sm"
            loading={busy}
            disabled={action.anyBusy && !busy}
            onPress={() => unlock(h)}
            style={sharedStyles.grow}
          />
        </View>
      </AdminSection>
    );
  };

  const hasData = list.data !== null;

  return (
    <AdminScreen
      title="Host in attesa di sblocco"
      subtitle={hasData ? `${hosts.length} da sbloccare` : undefined}
      scroll={false}
    >
      {hasData ? (
        <AdminListToolbar>
          <AdminSearchBar value={query} onChangeText={setQuery} placeholder="Cerca nome, email, telefono, referrer…" />
          <AdminSegmented
            options={[
              { value: 'all', label: 'Tutti', count: hosts.length },
              { value: 'ready', label: 'Pronti allo sblocco', count: counts.ready },
              { value: 'progress', label: 'Onboarding in corso', count: counts.progress },
            ]}
            value={filter}
            onChange={setFilter}
          />
        </AdminListToolbar>
      ) : null}
      <AdminListBody
        items={visible}
        keyExtractor={(h) => h.id}
        renderItem={renderHost}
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
        loadingText="Caricamento host…"
        emptyText={hosts.length === 0 ? 'Nessun host in attesa di sblocco al momento.' : 'Nessun host corrisponde alla ricerca.'}
        emptyHint={hosts.length === 0 ? 'Gli host registrati e non ancora sbloccati compariranno qui.' : undefined}
        emptyIcon="home-outline"
        extraData={action.busyKey}
        header={
          <AdminListSummary>
            {'Host registrati senza accesso completo. «Sblocca» approva il profilo e abilita dashboard host, KOL&BED e funzioni della piattaforma.'}
          </AdminListSummary>
        }
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  badgeEnd: { alignSelf: 'flex-end', marginTop: 2 },
});
