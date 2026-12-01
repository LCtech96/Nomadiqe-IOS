/**
 * Admin · Host iscritti tramite invito
 *
 * Porting di components/admin/hosts-by-referral-panel.tsx del sito.
 * - GET /api/admin/hosts-by-referral → { items: [...] }: tutti gli host invitati (da altri host
 *   o da creator) con stato del referral, avanzamento %, onboarding, sblocco admin e referrer.
 *
 * Come sul sito: card con nome/email dell'host, stato, data, barra di avanzamento con nota
 * "Sbloccato dall'admin" / "Onboarding completato — in attesa di sblocco" e "Invitato da"
 * (via host / via creator). In più:
 *  - riepilogo (invitati, completati, da sbloccare, senza profilo) e filtri rapidi;
 *  - ricerca per host o referrer;
 *  - tocco sull'host o sul referrer → scheda utente admin (dove si può sbloccare l'host).
 * La sezione è in sola lettura, come sul sito.
 */

import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { adminGet, asArray, formatAdminDateTime } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import { theme } from '../../theme';
import {
  AdminBadge,
  AdminScreen,
  AdminSearchBar,
  AdminSection,
  AdminSegmented,
  AdminStatGrid,
  useAdminList,
  useAdminPalette,
  type AdminSegmentOption,
} from './components/AdminUI';
import {
  GrowthList,
  IconLine,
  ProgressBar,
  growthRoleLabel,
  growthStyles,
  matchesQuery,
  referralStatusInfo,
  toNumber,
} from './growth-system/shared';

/** Riga restituita da /api/admin/hosts-by-referral. */
interface HostReferralRow {
  source: 'host' | 'creator';
  referralId: string;
  status: string | null;
  createdAt: string | null;
  invitedEmail: string | null;
  hostId: string | null;
  hostFullName: string | null;
  hostUsername: string | null;
  hostEmail: string | null;
  hostOnboardingCompleted: boolean | null;
  hostOnboardingStep: number | null;
  hostPaymentApproved: boolean | null;
  referrer: {
    id: string | null;
    role: string | null;
    fullName: string | null;
    username: string | null;
    email: string | null;
  };
  progressPercent: number;
}

type StateFilter = 'all' | 'in_progress' | 'to_unlock' | 'completed';

const isCompleted = (r: HostReferralRow) => r.progressPercent >= 100;
/** Onboarding finito ma piattaforma non ancora sbloccata dall'admin. */
const isToUnlock = (r: HostReferralRow) => r.hostOnboardingCompleted === true && r.hostPaymentApproved !== true;

function normalizeRow(raw: Partial<HostReferralRow> | null | undefined): HostReferralRow | null {
  if (!raw || !raw.referralId) return null;
  const ref = raw.referrer ?? { id: null, role: null, fullName: null, username: null, email: null };
  return {
    source: raw.source === 'creator' ? 'creator' : 'host',
    referralId: String(raw.referralId),
    status: raw.status ?? null,
    createdAt: raw.createdAt ?? null,
    invitedEmail: raw.invitedEmail ?? null,
    hostId: raw.hostId ?? null,
    hostFullName: raw.hostFullName ?? null,
    hostUsername: raw.hostUsername ?? null,
    hostEmail: raw.hostEmail ?? null,
    hostOnboardingCompleted: raw.hostOnboardingCompleted ?? null,
    hostOnboardingStep: raw.hostOnboardingStep ?? null,
    hostPaymentApproved: raw.hostPaymentApproved ?? null,
    referrer: {
      id: ref.id ?? null,
      role: ref.role ?? null,
      fullName: ref.fullName ?? null,
      username: ref.username ?? null,
      email: ref.email ?? null,
    },
    progressPercent: Math.min(Math.max(Math.round(toNumber(raw.progressPercent)), 0), 100),
  };
}

export default function HostsByReferralScreen({ navigation }: AdminRouteProps<'AdminHostsByReferral'>) {
  const p = useAdminPalette();
  const [filter, setFilter] = useState<StateFilter>('all');
  const [search, setSearch] = useState('');

  const { data, loading, refreshing, error, reload, refresh } = useAdminList<HostReferralRow[]>(async () => {
    const res = await adminGet<{ items?: unknown }>('/api/admin/hosts-by-referral');
    return asArray<Partial<HostReferralRow>>(res?.items)
      .map(normalizeRow)
      .filter((r): r is HostReferralRow => r !== null);
  });

  const rows = useMemo(() => data ?? [], [data]);

  const counts = useMemo(() => {
    let completed = 0;
    let toUnlock = 0;
    let noProfile = 0;
    for (const r of rows) {
      if (isCompleted(r)) completed += 1;
      if (isToUnlock(r)) toUnlock += 1;
      if (!r.hostId) noProfile += 1;
    }
    return { completed, toUnlock, noProfile, inProgress: rows.length - completed };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'completed' && !isCompleted(r)) return false;
      if (filter === 'in_progress' && isCompleted(r)) return false;
      if (filter === 'to_unlock' && !isToUnlock(r)) return false;
      return matchesQuery(q, [
        r.hostFullName,
        r.hostUsername,
        r.hostEmail,
        r.invitedEmail,
        r.referrer.fullName,
        r.referrer.username,
        r.referrer.email,
      ]);
    });
  }, [rows, filter, search]);

  const filterOptions = useMemo<ReadonlyArray<AdminSegmentOption<StateFilter>>>(
    () => [
      { value: 'all', label: 'Tutti', count: rows.length },
      { value: 'in_progress', label: 'In corso', count: counts.inProgress },
      { value: 'to_unlock', label: 'Da sbloccare', count: counts.toUnlock },
      { value: 'completed', label: 'Completati', count: counts.completed },
    ],
    [rows.length, counts.inProgress, counts.toUnlock, counts.completed]
  );

  const renderItem = (r: HostReferralRow) => {
    const completed = isCompleted(r);
    const status = referralStatusInfo(r.status);
    const hostDisplay =
      r.hostFullName || (r.hostUsername ? `@${r.hostUsername}` : '') || r.hostEmail || r.invitedEmail || '—';
    const hostEmail = r.hostEmail || r.invitedEmail || null;
    const refDisplay =
      r.referrer.fullName || (r.referrer.username ? `@${r.referrer.username}` : '') || r.referrer.email || '—';
    const hostId = r.hostId;
    const referrerId = r.referrer.id;
    const note = r.hostPaymentApproved
      ? 'Sbloccato dall\'admin'
      : r.hostOnboardingCompleted
        ? 'Onboarding completato — in attesa di sblocco'
        : '';
    const referrerRole = growthRoleLabel(r.referrer.role);

    return (
      <AdminSection>
        <View style={growthStyles.cardTop}>
          <AdminBadge label={status.label} tone={completed ? 'success' : 'warning'} />
          {!r.hostId ? <AdminBadge label="Senza profilo" tone="neutral" icon="person-outline" /> : null}
          <Text style={[growthStyles.cardMeta, growthStyles.cardTopRight, { color: p.tertiary }]}>
            {formatAdminDateTime(r.createdAt)}
          </Text>
        </View>

        <Text
          style={[growthStyles.cardTitle, { color: hostId ? p.accent : p.text }]}
          numberOfLines={1}
          onPress={hostId ? () => navigation.navigate('AdminUserDetail', { userId: hostId }) : undefined}
        >
          {hostDisplay}
        </Text>
        <Text style={[growthStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1} selectable>
          {hostEmail || '—'}
        </Text>

        <View style={growthStyles.gapTopLg}>
          <View style={styles.progressLabels}>
            <Text style={[growthStyles.hint, { color: p.secondary }]}>Avanzamento {r.progressPercent}%</Text>
            {note ? (
              <Text
                style={[
                  growthStyles.hint,
                  styles.progressNote,
                  { color: r.hostPaymentApproved ? theme.colors.success : theme.colors.warning },
                ]}
                numberOfLines={1}
              >
                {note}
              </Text>
            ) : null}
          </View>
          <ProgressBar percent={r.progressPercent} color={completed ? theme.colors.success : undefined} />
          {r.hostOnboardingStep !== null && !r.hostPaymentApproved ? (
            <Text style={[growthStyles.hint, growthStyles.gapTop, { color: p.tertiary }]}>
              Step onboarding: {r.hostOnboardingStep}
              {r.hostOnboardingCompleted ? ' · onboarding completato' : ''}
            </Text>
          ) : null}
        </View>

        <View style={[growthStyles.divider, { backgroundColor: p.border }]} />

        <View style={growthStyles.cardTop}>
          <AdminBadge
            label={r.source === 'creator' ? 'via creator' : 'via host'}
            tone={r.source === 'creator' ? 'info' : 'primary'}
          />
          {referrerRole && referrerRole.toLowerCase() !== r.source ? (
            <AdminBadge label={referrerRole} tone="neutral" />
          ) : null}
        </View>
        <IconLine
          icon="person-outline"
          style={growthStyles.gapTop}
          onPress={referrerId ? () => navigation.navigate('AdminUserDetail', { userId: referrerId }) : undefined}
        >
          {`Invitato da ${refDisplay}${r.referrer.email && refDisplay !== r.referrer.email ? ` (${r.referrer.email})` : ''}`}
        </IconLine>
      </AdminSection>
    );
  };

  const header = (
    <View>
      <Text style={[growthStyles.intro, { color: p.secondary }]}>
        Lista live, con barra di completamento, di tutti gli host arrivati via invito (da altri host o da creator).
      </Text>
      {data ? (
        <AdminStatGrid
          style={growthStyles.statsGap}
          items={[
            { label: 'Host invitati', value: rows.length, icon: 'person-add-outline' },
            { label: 'Completati', value: counts.completed, icon: 'checkmark-done-outline', tone: 'success' },
            { label: 'Da sbloccare', value: counts.toUnlock, icon: 'lock-open-outline', tone: 'warning' },
            { label: 'Senza profilo', value: counts.noProfile, icon: 'hourglass-outline', tone: 'neutral' },
          ]}
        />
      ) : null}
      <AdminSearchBar
        value={search}
        onChangeText={setSearch}
        placeholder="Cerca host o referrer…"
        style={growthStyles.searchGap}
      />
      <AdminSegmented options={filterOptions} value={filter} onChange={setFilter} style={growthStyles.segmentGap} />
    </View>
  );

  const isFiltering = filter !== 'all' || search.trim().length > 0;

  return (
    <AdminScreen
      title="Host iscritti tramite invito"
      subtitle={data ? `${filtered.length} di ${rows.length} host` : undefined}
      scroll={false}
    >
      <GrowthList
        items={filtered}
        loaded={data !== null}
        loading={loading}
        refreshing={refreshing}
        error={error}
        onRefresh={() => {
          void refresh();
        }}
        onRetry={() => {
          void reload();
        }}
        keyExtractor={(r) => `${r.source}-${r.referralId}`}
        renderItem={renderItem}
        header={header}
        loadingText="Caricamento host…"
        emptyText={isFiltering ? 'Nessun host corrisponde ai filtri' : 'Nessun host iscritto via referral al momento.'}
        emptyHint={isFiltering ? 'Prova a cambiare la ricerca o il filtro.' : undefined}
        emptyIcon={isFiltering ? 'search-outline' : 'person-add-outline'}
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  progressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: theme.spacing.sm,
  },
  progressNote: { flexShrink: 1, textAlign: 'right' },
});
