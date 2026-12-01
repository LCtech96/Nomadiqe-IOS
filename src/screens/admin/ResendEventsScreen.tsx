/**
 * Admin · Monitoraggio email (eventi webhook Resend)
 *
 * Porting di components/admin/resend-email-events-panel.tsx del sito.
 * - GET /api/admin/resend-email-events?limit=40&offset=N&eventType=<tipo>&includeStats=1
 *   → { events: [...], total, limit, offset, stats: [{ event_type, event_count }] | null }
 *   Le statistiche coprono gli ultimi 30 giorni (funzione SQL admin_resend_event_stats).
 *
 * Come sul sito: riepilogo (inviate, consegnate, bounce/fallite, aperture/click), filtro per
 * tipo di evento, elenco paginato (40 per pagina) e dettaglio con payload JSON completo.
 * In app la paginazione è a scorrimento continuo (le pagine successive si caricano arrivando
 * in fondo, oppure con "Carica altri"); il dettaglio permette di copiare id e payload.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  adminGet,
  asArray,
  errorMessage,
  formatAdminDateTime,
  formatAdminRelative,
} from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import { theme } from '../../theme';
import {
  ADMIN_TONE_COLORS,
  AdminBadge,
  AdminButton,
  AdminListItem,
  AdminLoading,
  AdminNotice,
  AdminRow,
  AdminScreen,
  AdminSection,
  AdminSegmented,
  AdminStatGrid,
  copyToClipboard,
  useAdminList,
  useAdminPalette,
  type AdminSegmentOption,
} from './components/AdminUI';
import { GrowthList, SheetModal, formatInt, growthStyles, resendEventInfo, toNumber } from './growth-system/shared';

interface ResendEventRow {
  id: string;
  svix_id: string;
  event_type: string;
  email_id: string | null;
  recipient: string | null;
  subject: string | null;
  from_address: string | null;
  event_created_at: string | null;
  received_at: string;
  payload: Record<string, unknown> | null;
}

interface StatRow {
  event_type: string;
  event_count: number;
}

interface EventsPage {
  events: ResendEventRow[];
  total: number;
  /** null se non richieste; [] se la funzione SQL non è disponibile */
  stats: StatRow[] | null;
}

/** Stessa dimensione di pagina del sito. */
const PAGE_SIZE = 40;

type EventFilter =
  | 'all'
  | 'email.sent'
  | 'email.delivered'
  | 'email.delivery_delayed'
  | 'email.bounced'
  | 'email.complained'
  | 'email.failed'
  | 'email.opened'
  | 'email.clicked'
  | 'email.suppressed';

/** Filtri come EVENT_FILTER_OPTIONS del sito (etichette brevi per i chip). */
const FILTER_OPTIONS: ReadonlyArray<AdminSegmentOption<EventFilter>> = [
  { value: 'all', label: 'Tutti i tipi' },
  { value: 'email.sent', label: 'Inviate' },
  { value: 'email.delivered', label: 'Consegnate' },
  { value: 'email.delivery_delayed', label: 'Ritardo consegna' },
  { value: 'email.bounced', label: 'Bounce' },
  { value: 'email.complained', label: 'Spam' },
  { value: 'email.failed', label: 'Invio fallito' },
  { value: 'email.opened', label: 'Aperte' },
  { value: 'email.clicked', label: 'Click su link' },
  { value: 'email.suppressed', label: 'Soppresse' },
];

/** Descrizione estesa del filtro attivo (come le etichette del menu del sito). */
const FILTER_DESCRIPTIONS: Record<EventFilter, string> = {
  all: 'Tutti i tipi di evento',
  'email.sent': 'Inviata (API ok)',
  'email.delivered': 'Consegnata al server destinatario',
  'email.delivery_delayed': 'Ritardo consegna',
  'email.bounced': 'Bounce',
  'email.complained': 'Segnalata spam',
  'email.failed': 'Invio fallito',
  'email.opened': 'Aperta',
  'email.clicked': 'Click su link',
  'email.suppressed': 'Soppressa',
};

async function fetchEventsPage(offset: number, filter: EventFilter, includeStats: boolean): Promise<EventsPage> {
  const res = await adminGet<{ events?: unknown; total?: unknown; stats?: unknown }>(
    '/api/admin/resend-email-events',
    {
      limit: PAGE_SIZE,
      offset,
      eventType: filter === 'all' ? undefined : filter,
      includeStats: includeStats ? 1 : undefined,
    }
  );
  const events = asArray<ResendEventRow>(res?.events).filter((e) => e && e.id);
  return {
    events,
    total: toNumber(res?.total) || events.length,
    stats: Array.isArray(res?.stats)
      ? asArray<StatRow>(res?.stats).map((s) => ({ event_type: String(s.event_type ?? ''), event_count: toNumber(s.event_count) }))
      : null,
  };
}

/** Unisce le pagine evitando doppioni (nuovi eventi arrivati tra una pagina e l'altra). */
function dedupeEvents(list: ReadonlyArray<ResendEventRow>): ResendEventRow[] {
  const seen = new Set<string>();
  const out: ResendEventRow[] = [];
  for (const ev of list) {
    if (seen.has(ev.id)) continue;
    seen.add(ev.id);
    out.push(ev);
  }
  return out;
}

function stringifyPayload(payload: unknown): string {
  try {
    return JSON.stringify(payload ?? {}, null, 2);
  } catch {
    return String(payload);
  }
}

export default function ResendEventsScreen(_props: AdminRouteProps<'AdminResendEvents'>) {
  const p = useAdminPalette();
  const [filter, setFilter] = useState<EventFilter>('all');
  const [selected, setSelected] = useState<ResendEventRow | null>(null);

  // Prima pagina (+ statistiche); al cambio filtro si azzera e ricarica
  const { data, loading, refreshing, error, reload, refresh } = useAdminList<EventsPage>(
    () => fetchEventsPage(0, filter, true),
    [filter],
    { reloadOnFocus: false }
  );

  // Ultime statistiche ricevute (restano visibili mentre si cambia filtro)
  const [stats, setStats] = useState<StatRow[] | null>(null);
  useEffect(() => {
    if (data?.stats) setStats(data.stats);
  }, [data]);

  // Pagine successive (scorrimento continuo)
  const [more, setMore] = useState<ResendEventRow[]>([]);
  const [nextOffset, setNextOffset] = useState(0);
  const [moreTotal, setMoreTotal] = useState<number | null>(null);
  const [ended, setEnded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const loadingMoreRef = useRef(false);
  const generation = useRef(0);

  // Nuova prima pagina (filtro, pull-to-refresh, riprova): si ricomincia dalla pagina 2
  useEffect(() => {
    generation.current += 1;
    loadingMoreRef.current = false;
    setMore([]);
    setNextOffset(data?.events.length ?? 0);
    setMoreTotal(null);
    setEnded(false);
    setLoadingMore(false);
    setMoreError(null);
  }, [data]);

  const total = moreTotal ?? data?.total ?? 0;
  const events = useMemo(() => dedupeEvents([...(data?.events ?? []), ...more]), [data, more]);
  const hasMore = !!data && !ended && nextOffset < total;

  const loadMore = useCallback(async () => {
    if (!data || loadingMoreRef.current || ended || nextOffset >= total) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setMoreError(null);
    const gen = generation.current;
    try {
      const page = await fetchEventsPage(nextOffset, filter, false);
      if (gen !== generation.current) return;
      setMore((prev) => [...prev, ...page.events]);
      setNextOffset((o) => o + page.events.length);
      setMoreTotal(page.total);
      if (page.events.length === 0) setEnded(true);
    } catch (err) {
      if (gen !== generation.current) return;
      setMoreError(errorMessage(err, 'Impossibile caricare altri eventi.'));
    } finally {
      if (gen === generation.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [data, ended, nextOffset, total, filter]);

  // Riepilogo come sul sito (ultimi 30 giorni)
  const summary = useMemo(() => {
    const list = stats ?? [];
    const sum = (pred: (s: StatRow) => boolean) => list.filter(pred).reduce((a, s) => a + s.event_count, 0);
    return {
      sent: sum((s) => s.event_type === 'email.sent'),
      delivered: sum((s) => s.event_type === 'email.delivered'),
      bounced: sum((s) => s.event_type.includes('bounced') || s.event_type.includes('failed')),
      engaged: sum((s) => s.event_type === 'email.opened' || s.event_type === 'email.clicked'),
    };
  }, [stats]);

  const renderItem = (ev: ResendEventRow) => {
    const info = resendEventInfo(ev.event_type);
    const meta = [formatAdminRelative(ev.received_at), ev.from_address].filter(Boolean).join(' · ');
    return (
      <AdminSection padded={false} style={styles.eventCard}>
        <AdminListItem
          title={ev.recipient || 'Destinatario sconosciuto'}
          subtitle={ev.subject || 'Senza oggetto'}
          meta={meta}
          icon={info.icon}
          iconColor={ADMIN_TONE_COLORS[info.tone]}
          badge={<AdminBadge label={info.label} tone={info.tone} />}
          onPress={() => setSelected(ev)}
          last
        />
      </AdminSection>
    );
  };

  const header = (
    <View>
      {stats ? (
        <AdminStatGrid
          style={styles.statsGrid}
          items={[
            { label: 'Inviate (30g)', value: formatInt(summary.sent), icon: 'mail-outline', tone: 'info' },
            { label: 'Consegnate (30g)', value: formatInt(summary.delivered), icon: 'checkmark-done-outline', tone: 'success' },
            { label: 'Bounce / fallite (30g)', value: formatInt(summary.bounced), icon: 'warning-outline', tone: 'error' },
            { label: 'Aperture / click (30g)', value: formatInt(summary.engaged), icon: 'eye-outline', tone: 'primary' },
          ]}
        />
      ) : null}
      {stats && stats.length === 0 ? (
        <AdminNotice tone="warning" title="Statistiche non disponibili" style={styles.notice}>
          I totali richiedono la funzione SQL admin_resend_event_stats (migrazione 131_RESEND_WEBHOOK_EVENTS.sql).
        </AdminNotice>
      ) : (
        <Text style={[growthStyles.hint, styles.hintGap, { color: p.tertiary }]}>
          I totali si basano sugli ultimi 30 giorni; l'elenco mostra tutti gli eventi ricevuti, dal più recente.
        </Text>
      )}
      <AdminSegmented options={FILTER_OPTIONS} value={filter} onChange={setFilter} style={growthStyles.segmentGap} />
      {data ? (
        <Text style={[growthStyles.hint, styles.hintGap, { color: p.secondary }]}>
          {FILTER_DESCRIPTIONS[filter]} · {formatInt(total)} {total === 1 ? 'evento' : 'eventi'}
        </Text>
      ) : null}
    </View>
  );

  const footer = (
    <View>
      {loadingMore ? <AdminLoading inline text="Caricamento altri eventi…" /> : null}
      {moreError && !loadingMore ? (
        <AdminNotice tone="error" title="Caricamento non riuscito" style={styles.notice}>
          {moreError}
        </AdminNotice>
      ) : null}
      {hasMore && !loadingMore ? (
        <AdminButton
          label={moreError ? 'Riprova' : 'Carica altri'}
          icon={moreError ? 'refresh' : 'chevron-down'}
          variant="soft"
          onPress={() => {
            void loadMore();
          }}
          style={styles.moreBtn}
        />
      ) : null}
      <Text style={[growthStyles.footerText, { color: p.tertiary }]}>
        Mostrati {formatInt(events.length)} di {formatInt(total)}
      </Text>
    </View>
  );

  const payloadText = useMemo(() => (selected ? stringifyPayload(selected.payload) : ''), [selected]);
  const selectedInfo = selected ? resendEventInfo(selected.event_type) : null;

  return (
    <AdminScreen
      title="Monitoraggio email"
      subtitle={data ? `${formatInt(total)} eventi Resend` : 'Eventi webhook Resend'}
      scroll={false}
    >
      <GrowthList
        items={events}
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
        keyExtractor={(ev) => ev.id}
        renderItem={renderItem}
        header={header}
        footer={footer}
        onEndReached={
          hasMore && !moreError
            ? () => {
                void loadMore();
              }
            : undefined
        }
        loadingText="Caricamento eventi…"
        emptyText={filter === 'all' ? 'Nessun evento ancora' : 'Nessun evento di questo tipo'}
        emptyHint={
          filter === 'all'
            ? 'Configura il webhook Resend verso /api/webhooks/resend e invia un\'email di prova.'
            : 'Prova a scegliere un altro tipo di evento.'
        }
        emptyIcon="mail-unread-outline"
      />

      <SheetModal
        visible={selected !== null}
        title="Dettaglio evento"
        subtitle={selected ? formatAdminDateTime(selected.received_at) : undefined}
        onClose={() => setSelected(null)}
      >
        {selected && selectedInfo ? (
          <View>
            <View style={styles.detailBadges}>
              <AdminBadge label={selectedInfo.label} tone={selectedInfo.tone} icon={selectedInfo.icon} />
            </View>
            <AdminSection>
              <AdminRow label="Tipo" value={selected.event_type} mono />
              <AdminRow label="Svix ID" value={selected.svix_id} mono copyable stacked />
              {selected.email_id ? (
                <AdminRow label="Email ID Resend" value={selected.email_id} mono copyable stacked />
              ) : null}
              <AdminRow label="Da" value={selected.from_address} copyable />
              <AdminRow label="A" value={selected.recipient} copyable />
              <AdminRow label="Oggetto" value={selected.subject} stacked />
              <AdminRow label="Evento creato" value={formatAdminDateTime(selected.event_created_at)} />
              <AdminRow label="Ricevuto" value={formatAdminDateTime(selected.received_at)} last />
            </AdminSection>
            <AdminSection
              title="Payload"
              icon="code-slash-outline"
              right={
                <AdminButton
                  label="Copia"
                  icon="copy-outline"
                  variant="soft"
                  size="sm"
                  onPress={() => {
                    void copyToClipboard(payloadText);
                  }}
                />
              }
            >
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <Text style={[styles.payload, { color: p.text }]} selectable>
                  {payloadText}
                </Text>
              </ScrollView>
            </AdminSection>
          </View>
        ) : null}
      </SheetModal>
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  eventCard: { marginBottom: theme.spacing.sm },
  statsGrid: { marginBottom: theme.spacing.sm },
  notice: { marginBottom: theme.spacing.md },
  hintGap: { marginBottom: theme.spacing.md },
  moreBtn: { marginTop: theme.spacing.sm },
  detailBadges: { flexDirection: 'row', marginBottom: theme.spacing.md },
  payload: {
    fontFamily: theme.typography.fontFamily.monospace,
    fontSize: 11,
    lineHeight: 15,
  },
});
