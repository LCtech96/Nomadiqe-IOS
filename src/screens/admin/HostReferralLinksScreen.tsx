/**
 * Admin · Link prenotazione host
 *
 * Porting di components/admin/host-referral-links-panel.tsx del sito.
 * - GET /api/admin/host-referral-links → { links: [...] } (max 500, dal più recente): tutti i
 *   link tracciabili creati dagli host verso un creator (con commissione) o verso ospiti
 *   diretti, con click, prenotazioni attribuite, totale lordo e dovuto al creator.
 *
 * Come sul sito: filtro per tipo (tutti / creator / guest diretti), ricerca su host, creator,
 * slug, etichetta e struttura, stato ON/OFF e link /r/<slug>. In più:
 *  - riepilogo dei totali sui link filtrati (click, prenotazioni, conversione, importi);
 *  - tocco su host o creator → scheda utente admin;
 *  - "Copia link" e "Apri link" (aprire il link registra un click, come sul sito).
 * La sezione è in sola lettura (nessuna API admin per modificare i link).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import {
  adminDisplayName,
  adminGet,
  adminWebUrl,
  asArray,
  formatAdminDate,
  formatAdminEuro,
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
  AdminStatGrid,
  confirmAlert,
  copyToClipboard,
  openInBrowser,
  useAdminList,
  useAdminPalette,
  type AdminSegmentOption,
} from './components/AdminUI';
import {
  GrowthList,
  MiniStatRow,
  formatInt,
  formatPercent,
  growthStyles,
  matchesQuery,
  pickOne,
  toNumber,
} from './growth-system/shared';

interface LinkPerson {
  id?: string | null;
  full_name?: string | null;
  username?: string | null;
  email?: string | null;
  avatar_url?: string | null;
}

interface LinkProperty {
  id?: string | null;
  name?: string | null;
  title?: string | null;
  city?: string | null;
  country?: string | null;
}

type LinkKind = 'creator' | 'direct_guest';

/** Riga della vista host_booking_referral_links_with_stats (relazioni già normalizzate). */
interface AdminLinkRow {
  id: string;
  slug: string;
  kind: LinkKind;
  commission_percent: number;
  property_id: string | null;
  creator_id: string | null;
  creator_email: string | null;
  creator_name: string | null;
  label: string | null;
  is_active: boolean;
  click_count: number;
  attribution_count: number;
  total_amount_cents: number;
  total_commission_cents: number;
  created_at: string | null;
  host: LinkPerson | null;
  creator: LinkPerson | null;
  property: LinkProperty | null;
}

/** Riga grezza dell'API: le relazioni possono essere oggetti o array e i numeri stringhe. */
type RawLinkRow = Omit<
  Partial<AdminLinkRow>,
  'host' | 'creator' | 'property' | 'commission_percent' | 'click_count' | 'attribution_count' | 'total_amount_cents' | 'total_commission_cents'
> & {
  host?: LinkPerson | LinkPerson[] | null;
  creator?: LinkPerson | LinkPerson[] | null;
  property?: LinkProperty | LinkProperty[] | null;
  commission_percent?: number | string | null;
  click_count?: number | string | null;
  attribution_count?: number | string | null;
  total_amount_cents?: number | string | null;
  total_commission_cents?: number | string | null;
};

function normalizeLink(r: RawLinkRow): AdminLinkRow | null {
  if (!r || !r.id) return null;
  return {
    id: String(r.id),
    slug: String(r.slug ?? ''),
    kind: r.kind === 'direct_guest' ? 'direct_guest' : 'creator',
    commission_percent: toNumber(r.commission_percent),
    property_id: r.property_id ?? null,
    creator_id: r.creator_id ?? null,
    creator_email: r.creator_email ?? null,
    creator_name: r.creator_name ?? null,
    label: r.label ?? null,
    is_active: r.is_active !== false,
    click_count: toNumber(r.click_count),
    attribution_count: toNumber(r.attribution_count),
    total_amount_cents: toNumber(r.total_amount_cents),
    total_commission_cents: toNumber(r.total_commission_cents),
    created_at: r.created_at ?? null,
    host: pickOne(r.host),
    creator: pickOne(r.creator),
    property: pickOne(r.property),
  };
}

type KindFilter = 'all' | LinkKind;

/** URL pubblico del link tracciabile (/r/<slug> sul sito). */
function linkUrl(slug: string): string {
  return adminWebUrl(`/r/${encodeURIComponent(slug)}`);
}

function propertyLabel(prop: LinkProperty | null): string | null {
  if (!prop) return null;
  const name = prop.name || prop.title || '';
  const place = [prop.city, prop.country].filter(Boolean).join(', ');
  if (name && place) return `${name} · ${place}`;
  return name || place || null;
}

function creatorLabel(r: AdminLinkRow): string {
  if (r.kind === 'direct_guest') return '—';
  return (
    r.creator?.full_name ||
    (r.creator?.username ? `@${r.creator.username}` : '') ||
    r.creator?.email ||
    r.creator_name ||
    r.creator_email ||
    'Creator non indicato'
  );
}

export default function HostReferralLinksScreen({ navigation }: AdminRouteProps<'AdminHostReferralLinks'>) {
  const p = useAdminPalette();
  const [kind, setKind] = useState<KindFilter>('all');
  const [search, setSearch] = useState('');

  const { data, loading, refreshing, error, reload, refresh } = useAdminList<AdminLinkRow[]>(async () => {
    const res = await adminGet<{ links?: unknown }>('/api/admin/host-referral-links');
    return asArray<RawLinkRow>(res?.links)
      .map(normalizeLink)
      .filter((r): r is AdminLinkRow => r !== null);
  });

  const rows = useMemo(() => data ?? [], [data]);

  const kindCounts = useMemo(() => {
    let creator = 0;
    let guest = 0;
    for (const r of rows) {
      if (r.kind === 'creator') creator += 1;
      else guest += 1;
    }
    return { creator, guest };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (kind !== 'all' && r.kind !== kind) return false;
      return matchesQuery(q, [
        r.slug,
        r.label,
        r.creator?.full_name,
        r.creator?.username,
        r.creator?.email,
        r.creator_email,
        r.creator_name,
        r.host?.full_name,
        r.host?.username,
        r.host?.email,
        r.property?.name,
        r.property?.title,
        r.property?.city,
      ]);
    });
  }, [rows, kind, search]);

  // Totali sui link filtrati
  const totals = useMemo(() => {
    let active = 0;
    let clicks = 0;
    let bookings = 0;
    let gross = 0;
    let due = 0;
    for (const r of filtered) {
      if (r.is_active) active += 1;
      clicks += r.click_count;
      bookings += r.attribution_count;
      gross += r.total_amount_cents;
      due += r.total_commission_cents;
    }
    return { active, clicks, bookings, gross, due };
  }, [filtered]);

  const kindOptions = useMemo<ReadonlyArray<AdminSegmentOption<KindFilter>>>(
    () => [
      { value: 'all', label: 'Tutti', count: rows.length },
      { value: 'creator', label: 'Solo creator', count: kindCounts.creator },
      { value: 'direct_guest', label: 'Solo diretti guest', count: kindCounts.guest },
    ],
    [rows.length, kindCounts.creator, kindCounts.guest]
  );

  // Conferma visiva "Copiato" sul pulsante per un paio di secondi
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    []
  );

  const copyLink = (row: AdminLinkRow) => {
    void copyToClipboard(linkUrl(row.slug)).then(() => {
      setCopiedId(row.id);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopiedId(null), 1800);
    });
  };

  const openLink = (slug: string) => {
    confirmAlert(
      'Aprire il link?',
      'Il link viene aperto nel browser come lo vedrebbe un ospite: la visita viene conteggiata come click nelle statistiche.',
      () => {
        void openInBrowser(linkUrl(slug));
      },
      { confirmLabel: 'Apri' }
    );
  };

  const renderItem = (r: AdminLinkRow) => {
    const hostId = r.host?.id || null;
    const creatorId = r.creator?.id || r.creator_id || null;
    const hostName = adminDisplayName(r.host, '?');
    const prop = propertyLabel(r.property);
    const conversion = r.click_count > 0 ? formatPercent((r.attribution_count / r.click_count) * 100) : null;

    return (
      <AdminSection>
        <View style={growthStyles.cardTop}>
          <AdminBadge
            label={r.kind === 'creator' ? 'Creator' : 'Guest'}
            tone={r.kind === 'creator' ? 'info' : 'primary'}
            icon={r.kind === 'creator' ? 'videocam-outline' : 'people-outline'}
          />
          <AdminBadge label={r.is_active ? 'ON' : 'OFF'} tone={r.is_active ? 'success' : 'neutral'} />
          {r.created_at ? (
            <Text style={[growthStyles.cardMeta, growthStyles.cardTopRight, { color: p.tertiary }]}>
              {formatAdminDate(r.created_at)}
            </Text>
          ) : null}
        </View>

        <Text
          style={[growthStyles.cardTitle, { color: hostId ? p.accent : p.text }]}
          numberOfLines={1}
          onPress={hostId ? () => navigation.navigate('AdminUserDetail', { userId: hostId }) : undefined}
        >
          {hostName}
        </Text>
        {r.host?.email ? (
          <Text style={[growthStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1} selectable>
            Host · {r.host.email}
          </Text>
        ) : (
          <Text style={[growthStyles.cardSubtitle, { color: p.secondary }]}>Host</Text>
        )}

        <View style={growthStyles.gapTop}>
          <AdminRow
            label="Creator / destinatario"
            value={r.kind === 'direct_guest' ? 'Ospiti diretti' : creatorLabel(r)}
            onPress={
              r.kind === 'creator' && creatorId
                ? () => navigation.navigate('AdminUserDetail', { userId: creatorId })
                : undefined
            }
          />
          {r.kind === 'creator' && r.creator?.email ? (
            <AdminRow label="Email creator" value={r.creator.email} copyable />
          ) : null}
          <AdminRow label="Struttura" value={prop ?? 'Qualsiasi struttura'} valueColor={prop ? undefined : p.tertiary} />
          <AdminRow
            label="Commissione creator"
            value={r.kind === 'creator' ? formatPercent(r.commission_percent) : '—'}
          />
          {r.label ? <AdminRow label="Etichetta" value={r.label} /> : null}
          <AdminRow label="Slug" value={r.slug || '—'} mono copyable copyValue={r.slug ? linkUrl(r.slug) : undefined} last />
        </View>

        <MiniStatRow
          style={growthStyles.gapTop}
          items={[
            { label: 'Click', value: formatInt(r.click_count) },
            { label: 'Prenotazioni', value: formatInt(r.attribution_count), tone: r.attribution_count > 0 ? 'success' : undefined },
            { label: 'Totale lordo', value: formatAdminEuro(r.total_amount_cents / 100) },
            { label: 'Dovuto creator', value: formatAdminEuro(r.total_commission_cents / 100) },
          ]}
        />
        {conversion ? (
          <Text style={[growthStyles.hint, growthStyles.gapTop, { color: p.tertiary }]}>
            Conversione click → prenotazione: {conversion}
          </Text>
        ) : null}

        {r.slug ? (
          <View style={growthStyles.buttonsRow}>
            <AdminButton
              label={copiedId === r.id ? 'Copiato' : 'Copia link'}
              icon={copiedId === r.id ? 'checkmark' : 'copy-outline'}
              tone={copiedId === r.id ? 'success' : 'primary'}
              variant="soft"
              size="sm"
              onPress={() => copyLink(r)}
              style={growthStyles.flex}
            />
            <AdminButton
              label="Apri link"
              icon="open-outline"
              variant="outline"
              size="sm"
              onPress={() => openLink(r.slug)}
              style={growthStyles.flex}
            />
          </View>
        ) : null}
      </AdminSection>
    );
  };

  const header = (
    <View>
      <Text style={[growthStyles.intro, { color: p.secondary }]}>
        Link tracciabili creati dagli host: verso un creator (con commissione sulle prenotazioni) o verso ospiti
        diretti. Click, prenotazioni e importi sono aggiornati in tempo reale.
      </Text>
      {data ? (
        <AdminStatGrid
          style={growthStyles.statsGap}
          items={[
            { label: 'Link attivi', value: `${formatInt(totals.active)} / ${formatInt(filtered.length)}`, icon: 'link-outline' },
            { label: 'Click', value: formatInt(totals.clicks), icon: 'hand-left-outline', tone: 'info' },
            { label: 'Prenotazioni', value: formatInt(totals.bookings), icon: 'calendar-outline', tone: 'success' },
            {
              label: 'Conversione',
              value: totals.clicks > 0 ? formatPercent((totals.bookings / totals.clicks) * 100) : '—',
              icon: 'trending-up-outline',
              tone: 'primary',
            },
            { label: 'Totale lordo', value: formatAdminEuro(totals.gross / 100), icon: 'cash-outline' },
            { label: 'Dovuto ai creator', value: formatAdminEuro(totals.due / 100), icon: 'wallet-outline', tone: 'warning' },
          ]}
        />
      ) : null}
      <AdminSearchBar
        value={search}
        onChangeText={setSearch}
        placeholder="Cerca host, creator, slug, proprietà…"
        style={growthStyles.searchGap}
      />
      <AdminSegmented options={kindOptions} value={kind} onChange={setKind} style={growthStyles.segmentGap} />
    </View>
  );

  const isFiltering = kind !== 'all' || search.trim().length > 0;

  return (
    <AdminScreen
      title="Link prenotazione host"
      subtitle={data ? `${filtered.length} di ${rows.length} link` : undefined}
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
        keyExtractor={(r) => r.id}
        renderItem={renderItem}
        header={header}
        footer={
          rows.length >= 500 ? (
            <Text style={[growthStyles.footerText, { color: p.tertiary }]}>
              Vengono mostrati gli ultimi 500 link creati.
            </Text>
          ) : undefined
        }
        loadingText="Caricamento link…"
        emptyText={isFiltering ? 'Nessun link corrisponde ai filtri' : 'Nessun link da mostrare.'}
        emptyHint={isFiltering ? 'Prova a cambiare la ricerca o il filtro.' : undefined}
        emptyIcon={isFiltering ? 'search-outline' : 'pricetags-outline'}
      />
    </AdminScreen>
  );
}
