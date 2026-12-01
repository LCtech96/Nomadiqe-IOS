/**
 * Admin · Referral (inviti)
 *
 * Porting di components/admin/referral-tracking-panel.tsx del sito.
 * - GET /api/admin/referrals → { referrals: AdminReferralRow[] }: tutti gli inviti
 *   (host_referrals + creator_referrals) con referrer, invitato, stato e date, dal più recente.
 *
 * Stessi dati della tabella del sito (origine, referrer, invitato, email, ruolo, stato,
 * data invito/waitlist, completamento) in card leggibili su telefono, più:
 *  - riepilogo a imbuto (inviti → waitlist → approvati → completati);
 *  - filtro per origine (host / creator) e ricerca per nome o email;
 *  - tocco sul referrer → scheda utente admin (AdminUserDetail).
 * La sezione è in sola lettura, come sul sito.
 */

import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import {
  adminGet,
  asArray,
  formatAdminDate,
  formatAdminDateTime,
  formatAdminRelative,
} from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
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
  StepTimeline,
  growthRoleLabel,
  growthStyles,
  matchesQuery,
  referralStatusInfo,
} from './growth-system/shared';

/** Riga restituita da /api/admin/referrals (tipo AdminReferralRow del sito). */
interface AdminReferralRow {
  id: string;
  source: 'host' | 'creator';
  referrer_id: string;
  referrer_name: string | null;
  referrer_email: string | null;
  invited_email: string | null;
  invited_name: string | null;
  invited_role: string | null;
  status: string;
  invite_recorded_at: string;
  registered_at: string | null;
  approved_at: string | null;
  registration_completed_at: string | null;
}

type SourceFilter = 'all' | 'host' | 'creator';

export default function ReferralsScreen({ navigation }: AdminRouteProps<'AdminReferrals'>) {
  const p = useAdminPalette();
  const [source, setSource] = useState<SourceFilter>('all');
  const [search, setSearch] = useState('');

  const { data, loading, refreshing, error, reload, refresh } = useAdminList<AdminReferralRow[]>(async () => {
    const res = await adminGet<{ referrals?: unknown }>('/api/admin/referrals');
    return asArray<AdminReferralRow>(res?.referrals).filter((r) => r && r.id);
  });

  const rows = useMemo(() => data ?? [], [data]);

  // Conteggi per i filtri e riepilogo a imbuto (su tutti gli inviti)
  const counts = useMemo(() => {
    let host = 0;
    let creator = 0;
    let waitlist = 0;
    let approved = 0;
    let completed = 0;
    for (const r of rows) {
      if (r.source === 'host') host += 1;
      else creator += 1;
      if (r.registered_at) waitlist += 1;
      if (r.approved_at) approved += 1;
      if (r.registration_completed_at) completed += 1;
    }
    return { host, creator, waitlist, approved, completed };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (source !== 'all' && r.source !== source) return false;
      return matchesQuery(q, [
        r.referrer_name,
        r.referrer_email,
        r.invited_name,
        r.invited_email,
        r.invited_role,
        growthRoleLabel(r.invited_role),
        referralStatusInfo(r.status).label,
      ]);
    });
  }, [rows, source, search]);

  const sourceOptions = useMemo<ReadonlyArray<AdminSegmentOption<SourceFilter>>>(
    () => [
      { value: 'all', label: 'Tutti', count: rows.length },
      { value: 'host', label: 'Da host', count: counts.host },
      { value: 'creator', label: 'Da creator', count: counts.creator },
    ],
    [rows.length, counts.host, counts.creator]
  );

  const renderItem = (r: AdminReferralRow) => {
    const status = referralStatusInfo(r.status);
    const invitedTitle = r.invited_name || r.invited_email || 'Invitato senza nome';
    const invitedSub = [r.invited_name ? r.invited_email : null, growthRoleLabel(r.invited_role) || null]
      .filter((v): v is string => !!v)
      .join(' · ');
    const referrerLabel = r.referrer_name || r.referrer_email || 'Referrer sconosciuto';

    return (
      <AdminSection>
        <View style={growthStyles.cardTop}>
          <AdminBadge
            label={r.source === 'host' ? 'Da host' : 'Da creator'}
            tone={r.source === 'host' ? 'primary' : 'info'}
            icon={r.source === 'host' ? 'home-outline' : 'videocam-outline'}
          />
          <AdminBadge label={status.label} tone={status.tone} />
          <Text style={[growthStyles.cardMeta, growthStyles.cardTopRight, { color: p.tertiary }]}>
            {formatAdminRelative(r.invite_recorded_at)}
          </Text>
        </View>

        <Text style={[growthStyles.cardTitle, { color: p.text }]} numberOfLines={2} selectable>
          {invitedTitle}
        </Text>
        {invitedSub ? (
          <Text style={[growthStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={2} selectable>
            {invitedSub}
          </Text>
        ) : null}

        <IconLine
          icon="person-outline"
          style={growthStyles.gapTop}
          onPress={
            r.referrer_id ? () => navigation.navigate('AdminUserDetail', { userId: r.referrer_id }) : undefined
          }
        >
          {`Invitato da ${referrerLabel}${r.referrer_name && r.referrer_email ? ` · ${r.referrer_email}` : ''}`}
        </IconLine>

        <View style={[growthStyles.divider, { backgroundColor: p.border }]} />

        <StepTimeline
          steps={[
            { label: 'Invito', date: r.invite_recorded_at, dateText: formatAdminDate(r.invite_recorded_at) },
            { label: 'Waitlist', date: r.registered_at, dateText: formatAdminDate(r.registered_at) },
            { label: 'Approvato', date: r.approved_at, dateText: formatAdminDate(r.approved_at) },
            {
              label: 'Completato',
              date: r.registration_completed_at,
              dateText: formatAdminDate(r.registration_completed_at),
            },
          ]}
        />
        <Text style={[growthStyles.hint, growthStyles.gapTop, { color: p.tertiary }]}>
          Invito / waitlist: {formatAdminDateTime(r.invite_recorded_at)}
          {r.registration_completed_at ? ` · Completamento: ${formatAdminDateTime(r.registration_completed_at)}` : ''}
        </Text>
      </AdminSection>
    );
  };

  const header = (
    <View>
      <Text style={[growthStyles.intro, { color: p.secondary }]}>
        Tutti gli inviti referral fatti da host e creator: iscrizione in waitlist, approvazione e completamento
        della registrazione.
      </Text>
      {data ? (
        <AdminStatGrid
          style={growthStyles.statsGap}
          items={[
            { label: 'Inviti totali', value: rows.length, icon: 'gift-outline' },
            { label: 'Iscritti in waitlist', value: counts.waitlist, icon: 'people-outline', tone: 'info' },
            { label: 'Approvati', value: counts.approved, icon: 'checkmark-circle-outline', tone: 'primary' },
            { label: 'Registrazione completata', value: counts.completed, icon: 'checkmark-done-outline', tone: 'success' },
          ]}
        />
      ) : null}
      <AdminSearchBar
        value={search}
        onChangeText={setSearch}
        placeholder="Cerca referrer, invitato, email…"
        style={growthStyles.searchGap}
      />
      <AdminSegmented options={sourceOptions} value={source} onChange={setSource} style={growthStyles.segmentGap} />
    </View>
  );

  const isFiltering = source !== 'all' || search.trim().length > 0;

  return (
    <AdminScreen
      title="Referral (inviti)"
      subtitle={data ? `${filtered.length} di ${rows.length} inviti` : undefined}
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
        keyExtractor={(r) => `${r.source}-${r.id}`}
        renderItem={renderItem}
        header={header}
        loadingText="Caricamento referral…"
        emptyText={isFiltering ? 'Nessun invito corrisponde ai filtri' : 'Nessun invito referral registrato.'}
        emptyHint={isFiltering ? 'Prova a cambiare la ricerca o il filtro.' : undefined}
        emptyIcon={isFiltering ? 'search-outline' : 'gift-outline'}
      />
    </AdminScreen>
  );
}
