/**
 * Admin · Attivazione pagamenti (sblocco host)
 *
 * Porting di components/admin/payment-activation-panel.tsx del sito:
 *  - GET  /api/admin/payment-activation → tutte le richieste (pending, approved,
 *    rejected, not_interested) con nome e username dell'utente.
 *  - GET  /api/admin/payment-activation/details/{userId} → dettagli onboarding host
 *    (profilo, residenza, strutture, preferenze KOL&BED, note dello step sito web).
 *  - POST /api/payment-activation/approve { requestId } → "Sblocca host" (email all'utente).
 *  - POST /api/admin/payment-activation/revoke { userId } → revoca dello sblocco.
 * Differenza dal sito: "Sblocca" è disponibile anche per le richieste rifiutate /
 * "non interessato" (la route del sito le accetta: ri-sblocco dopo una revoca).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';

import { theme } from '../../theme';
import {
  adminGet,
  adminPost,
  asArray,
  errorMessage,
  formatAdminDate,
  formatAdminDateTime,
} from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminBadge,
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminListItem,
  AdminLoading,
  AdminRow,
  AdminScreen,
  AdminSearchBar,
  AdminSection,
  AdminSegmented,
  adminStatusInfo,
  confirmAlert,
  useAdminAction,
  useAdminList,
  useAdminPalette,
  type AdminTone,
} from './components/AdminUI';
import {
  AdminListBody,
  AdminListToolbar,
  AdminSheet,
  matchesQuery,
  openMail,
  sharedStyles,
} from './approvals-users-onboarding/shared';

// ─────────────────────────────────────────────────────────────────────────────
// Tipi (risposte delle route admin)
// ─────────────────────────────────────────────────────────────────────────────

interface PaymentActivationRequest {
  id: string;
  user_id: string;
  status: string;
  created_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  full_name: string | null;
  username: string | null;
}

interface PaymentDetailsProfile {
  id: string;
  email: string | null;
  full_name: string | null;
  username: string | null;
  role: string | null;
  onboarding_completed: boolean | null;
  onboarding_step: number | null;
  residence_address: string | null;
  residence_city: string | null;
  residence_country: string | null;
  booking_type: string | null;
  created_at: string | null;
}

interface PaymentDetailsProperty {
  id: string;
  name: string | null;
  city: string | null;
  country: string | null;
  max_guests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  created_at: string | null;
  is_active: boolean | null;
}

interface PaymentDetailsPreferences {
  kolbed_tier?: unknown;
  structure_type?: unknown;
  preferred_niches?: unknown;
  preferred_platforms?: unknown;
  paid_collaboration?: unknown;
  required_videos?: unknown;
  required_posts?: unknown;
  required_stories?: unknown;
  updated_at?: string | null;
}

interface PaymentDetails {
  profile: PaymentDetailsProfile | null;
  properties: PaymentDetailsProperty[];
  preferences: PaymentDetailsPreferences | null;
  website_offer_request: { notes: string | null; status: string | null; updated_at: string | null } | null;
}

type PaymentFilter = 'pending' | 'approved' | 'other' | 'all';

/** Stati che la route /api/payment-activation/approve accetta. */
const APPROVABLE = new Set(['pending', 'not_interested', 'rejected']);

function paymentStatusInfo(status?: string | null): { label: string; tone: AdminTone } {
  const s = String(status ?? '').toLowerCase();
  if (s === 'not_interested') return { label: 'Non interessato', tone: 'neutral' };
  if (s === 'rejected') return { label: 'Rifiutata / revocata', tone: 'error' };
  return adminStatusInfo(status);
}

function requestName(r: PaymentActivationRequest): string {
  return (r.full_name || '').trim() || (r.username ? `@${r.username}` : '') || r.user_id;
}

/** Valore leggibile per le preferenze (array → elenco, booleani → Sì/No). */
function prefValue(v: unknown): string | boolean | null {
  if (v === null || v === undefined || v === '') return null;
  if (Array.isArray(v)) {
    const parts = v.map((x) => String(x)).filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  }
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
}

// ─────────────────────────────────────────────────────────────────────────────
// Schermata
// ─────────────────────────────────────────────────────────────────────────────

export default function PaymentActivationScreen({ navigation }: AdminRouteProps<'AdminPaymentActivation'>) {
  const p = useAdminPalette();
  const action = useAdminAction();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PaymentFilter>('pending');

  // Dettagli host (foglio modale). detailId resta valorizzato durante la chiusura animata.
  const [detailId, setDetailId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [details, setDetails] = useState<PaymentDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const detailsReq = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const list = useAdminList<PaymentActivationRequest[]>(async () => {
    const res = await adminGet<{ requests?: unknown }>('/api/admin/payment-activation');
    return asArray<PaymentActivationRequest>(res?.requests);
  });

  const requests = useMemo(() => list.data ?? [], [list.data]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let other = 0;
    for (const r of requests) {
      if (r.status === 'pending') pending += 1;
      else if (r.status === 'approved') approved += 1;
      else other += 1;
    }
    return { pending, approved, other };
  }, [requests]);

  const visible = useMemo(
    () =>
      requests.filter((r) => {
        if (filter === 'pending' && r.status !== 'pending') return false;
        if (filter === 'approved' && r.status !== 'approved') return false;
        if (filter === 'other' && (r.status === 'pending' || r.status === 'approved')) return false;
        return matchesQuery(query, [r.full_name, r.username, r.user_id]);
      }),
    [requests, filter, query]
  );

  const detailRequest = detailId ? requests.find((r) => r.id === detailId) ?? null : null;

  const loadDetails = async (userId: string) => {
    const id = ++detailsReq.current;
    setDetails(null);
    setDetailsError(null);
    setDetailsLoading(true);
    try {
      const res = await adminGet<Partial<PaymentDetails> | null>(
        `/api/admin/payment-activation/details/${encodeURIComponent(userId)}`
      );
      if (!mounted.current || id !== detailsReq.current) return;
      setDetails({
        profile: res?.profile ?? null,
        properties: asArray<PaymentDetailsProperty>(res?.properties),
        preferences: res?.preferences ?? null,
        website_offer_request: res?.website_offer_request ?? null,
      });
    } catch (err) {
      if (!mounted.current || id !== detailsReq.current) return;
      setDetailsError(errorMessage(err, 'Impossibile caricare i dettagli.'));
    } finally {
      if (mounted.current && id === detailsReq.current) setDetailsLoading(false);
    }
  };

  const openDetails = (r: PaymentActivationRequest) => {
    setDetailId(r.id);
    setSheetOpen(true);
    void loadDetails(r.user_id);
  };

  const closeDetails = () => {
    setSheetOpen(false);
  };

  const approve = (r: PaymentActivationRequest) => {
    confirmAlert(
      'Sbloccare questo host?',
      `${requestName(r)} potrà accedere alle funzioni della piattaforma e configurare i pagamenti. Riceverà un'email di conferma.`,
      () => {
        void action.run(`approve:${r.id}`, async () => {
          const res = await adminPost<{ success?: boolean; emailSent?: boolean }>(
            '/api/payment-activation/approve',
            { requestId: r.id }
          );
          const now = new Date().toISOString();
          list.setData((prev) =>
            prev ? prev.map((x) => (x.id === r.id ? { ...x, status: 'approved', reviewed_at: now } : x)) : prev
          );
          Alert.alert(
            'Host sbloccato',
            res?.emailSent === false
              ? 'L\'host è stato sbloccato, ma l\'email non è stata inviata (indirizzo mancante o errore di invio).'
              : 'L\'host è stato sbloccato e ora può accedere alle funzioni della piattaforma.'
          );
          void list.reload();
          return res;
        });
      },
      { confirmLabel: 'Sblocca' }
    );
  };

  const revoke = (r: PaymentActivationRequest) => {
    confirmAlert(
      'Revocare lo sblocco?',
      `${requestName(r)} non potrà più accedere a Configura Pagamenti né alla dashboard finché non richiederà di nuovo l'attivazione.`,
      () => {
        void action.run(`revoke:${r.id}`, async () => {
          await adminPost('/api/admin/payment-activation/revoke', { userId: r.user_id });
          Alert.alert(
            'Approvazione revocata',
            'L\'utente non potrà più accedere a Configura Pagamenti finché non richiederà di nuovo l\'attivazione.'
          );
          await list.reload();
        });
      },
      { confirmLabel: 'Revoca', destructive: true }
    );
  };

  /** Pulsante principale in base allo stato: Sblocca (pending/rifiutata/non interessato) o Revoca (approvata). */
  const primaryAction = (r: PaymentActivationRequest) => {
    if (r.status === 'approved') {
      const busy = action.isBusy(`revoke:${r.id}`);
      return (
        <AdminButton
          label="Revoca"
          icon="close-circle-outline"
          tone="error"
          variant="outline"
          size="sm"
          loading={busy}
          disabled={action.anyBusy && !busy}
          onPress={() => revoke(r)}
          style={sharedStyles.grow}
        />
      );
    }
    if (APPROVABLE.has(r.status)) {
      const busy = action.isBusy(`approve:${r.id}`);
      return (
        <AdminButton
          label="Sblocca host"
          icon="lock-open-outline"
          tone="success"
          size="sm"
          loading={busy}
          disabled={action.anyBusy && !busy}
          onPress={() => approve(r)}
          style={sharedStyles.grow}
        />
      );
    }
    return null;
  };

  const renderRequest = (r: PaymentActivationRequest) => {
    const info = paymentStatusInfo(r.status);
    const showUsername = !!(r.username && (r.full_name || '').trim());
    return (
      <AdminSection
        title={requestName(r)}
        subtitle={showUsername ? `@${r.username}` : undefined}
        right={<AdminBadge label={info.label} tone={info.tone} />}
      >
        <AdminRow label="Data richiesta" icon="calendar-outline" value={formatAdminDateTime(r.created_at)} />
        <AdminRow
          label="Revisione"
          icon="time-outline"
          value={r.reviewed_at ? formatAdminDateTime(r.reviewed_at) : null}
          last
        />
        <View style={sharedStyles.actions}>
          <AdminButton
            label="Dettagli host"
            icon="information-circle-outline"
            variant="soft"
            tone="primary"
            size="sm"
            onPress={() => openDetails(r)}
            style={sharedStyles.grow}
          />
          {primaryAction(r)}
        </View>
      </AdminSection>
    );
  };

  const hasData = list.data !== null;
  const emptyByFilter: Record<PaymentFilter, string> = {
    pending: 'Nessun host in attesa di sblocco.',
    approved: 'Nessuna richiesta approvata.',
    other: 'Nessuna richiesta rifiutata o "non interessato".',
    all: 'Nessuna richiesta di attivazione pagamenti.',
  };

  // ── Contenuto del foglio dettagli ──────────────────────────────────────────
  const renderDetails = () => {
    if (detailsLoading && !details) return <AdminLoading text="Caricamento dettagli…" />;
    if (detailsError && !details) {
      return (
        <AdminError
          message={detailsError}
          onRetry={() => {
            if (detailRequest) void loadDetails(detailRequest.user_id);
          }}
        />
      );
    }
    if (!details) return null;
    const prof = details.profile;
    const prefs = details.preferences;
    const offer = details.website_offer_request;
    const properties = details.properties;
    const residence = [prof?.residence_address, prof?.residence_city, prof?.residence_country]
      .filter((x) => !!x && String(x).trim())
      .join(', ');
    const onboarding = prof
      ? prof.onboarding_completed
        ? 'Completato'
        : `In corso${prof.onboarding_step ? ` (step ${prof.onboarding_step})` : ''}`
      : null;

    return (
      <>
        <AdminSection title="Profilo" icon="person-outline">
          <AdminRow label="Nome" value={prof?.full_name} />
          <AdminRow label="Username" value={prof?.username ? `@${prof.username}` : null} />
          <AdminRow
            label="Email"
            value={prof?.email}
            copyable
            onPress={prof?.email ? () => openMail(prof?.email) : undefined}
          />
          <AdminRow label="Ruolo" value={prof?.role} />
          <AdminRow label="Residenza" value={residence || null} />
          <AdminRow label="Tipo prenotazione" value={prof?.booking_type} />
          <AdminRow label="Onboarding" value={onboarding} />
          <AdminRow label="Registrato il" value={formatAdminDate(prof?.created_at)} last />
        </AdminSection>

        <AdminSection
          title="Strutture"
          icon="business-outline"
          padded={false}
          right={<AdminBadge label={String(properties.length)} tone="neutral" />}
        >
          {properties.length === 0 ? (
            <Text style={[styles.emptyInline, { color: p.secondary }]}>Nessuna struttura trovata.</Text>
          ) : (
            properties.map((prop, i) => {
              const place = [prop.city, prop.country].filter(Boolean).join(', ');
              const specs = [
                `${prop.max_guests ?? 0} ospiti`,
                prop.bedrooms != null ? `${prop.bedrooms} camere` : null,
                prop.bathrooms != null ? `${prop.bathrooms} bagni` : null,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <AdminListItem
                  key={prop.id}
                  icon="home-outline"
                  title={(prop.name || '').trim() || 'Struttura'}
                  subtitle={place || null}
                  meta={specs}
                  badge={
                    prop.is_active === false ? <AdminBadge label="Non attiva" tone="neutral" /> : undefined
                  }
                  last={i === properties.length - 1}
                />
              );
            })
          )}
        </AdminSection>

        <AdminSection title="Preferenze KOL&BED" icon="bed-outline">
          {prefs ? (
            <>
              <AdminRow label="Tier" value={prefValue(prefs.kolbed_tier)} />
              <AdminRow label="Tipo struttura" value={prefValue(prefs.structure_type)} />
              <AdminRow label="Nicchie" value={prefValue(prefs.preferred_niches)} />
              <AdminRow label="Piattaforme" value={prefValue(prefs.preferred_platforms)} />
              <AdminRow label="Collaborazione a pagamento" value={prefValue(prefs.paid_collaboration)} />
              <AdminRow label="Video richiesti" value={prefValue(prefs.required_videos)} />
              <AdminRow label="Post richiesti" value={prefValue(prefs.required_posts)} />
              <AdminRow label="Storie richieste" value={prefValue(prefs.required_stories)} />
              <AdminRow label="Aggiornate il" value={formatAdminDateTime(prefs.updated_at)} last />
            </>
          ) : (
            <Text style={[styles.emptyText, { color: p.secondary }]}>Nessuna preferenza salvata.</Text>
          )}
        </AdminSection>

        <AdminSection
          title="Dati step sito web"
          icon="globe-outline"
          right={offer?.status ? <AdminBadge status={offer.status} /> : undefined}
        >
          <Text style={[styles.notes, { color: offer?.notes ? p.text : p.secondary }]} selectable>
            {offer?.notes || 'Nessuna nota disponibile'}
          </Text>
          {offer?.updated_at ? (
            <Text style={[styles.notesMeta, { color: p.tertiary }]}>
              Aggiornato il {formatAdminDateTime(offer.updated_at)}
            </Text>
          ) : null}
        </AdminSection>
      </>
    );
  };

  return (
    <AdminScreen
      title="Attivazione pagamenti"
      subtitle={hasData ? `${counts.pending} in attesa · ${counts.approved} approvate` : undefined}
      scroll={false}
    >
      {hasData ? (
        <AdminListToolbar>
          <AdminSearchBar value={query} onChangeText={setQuery} placeholder="Cerca nome o username…" />
          <AdminSegmented
            options={[
              { value: 'pending', label: 'In attesa', count: counts.pending },
              { value: 'approved', label: 'Approvate', count: counts.approved },
              { value: 'other', label: 'Rifiutate / altro', count: counts.other },
              { value: 'all', label: 'Tutte', count: requests.length },
            ]}
            value={filter}
            onChange={setFilter}
          />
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
        loadingText="Caricamento richieste…"
        emptyText={query.trim() ? 'Nessuna richiesta corrisponde alla ricerca.' : emptyByFilter[filter]}
        emptyHint={
          filter === 'pending' && !query.trim()
            ? 'Gli host che completano l\'onboarding compariranno qui: potrai vedere le loro info e sbloccarli.'
            : undefined
        }
        emptyIcon="card-outline"
        extraData={action.busyKey}
      />

      <AdminSheet
        visible={sheetOpen}
        title="Dettagli host onboarding"
        subtitle={detailRequest ? requestName(detailRequest) : undefined}
        onClose={closeDetails}
        footer={
          detailRequest ? (
            <View style={sharedStyles.actions}>
              <AdminButton
                label="Scheda utente"
                icon="person-circle-outline"
                variant="soft"
                tone="neutral"
                size="sm"
                onPress={() => {
                  const userId = detailRequest.user_id;
                  closeDetails();
                  // Attende la chiusura del foglio prima di aprire la scheda utente
                  setTimeout(() => navigation.navigate('AdminUserDetail', { userId }), 350);
                }}
                style={sharedStyles.grow}
              />
              {primaryAction(detailRequest)}
            </View>
          ) : undefined
        }
      >
        {detailRequest ? (
          <View style={styles.sheetStatus}>
            <AdminBadge
              label={paymentStatusInfo(detailRequest.status).label}
              tone={paymentStatusInfo(detailRequest.status).tone}
            />
            <Text style={[styles.sheetStatusText, { color: p.secondary }]}>
              Richiesta del {formatAdminDateTime(detailRequest.created_at)}
            </Text>
          </View>
        ) : null}
        {detailId !== null && !detailRequest && !detailsLoading ? (
          <AdminEmpty text="Richiesta non più disponibile" icon="alert-circle-outline" />
        ) : (
          renderDetails()
        )}
      </AdminSheet>
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  emptyInline: {
    ...theme.typography.footnote,
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  emptyText: { ...theme.typography.footnote },
  notes: { ...theme.typography.subheadline },
  notesMeta: { ...theme.typography.caption1, marginTop: 6 },
  sheetStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  sheetStatusText: { ...theme.typography.footnote },
});
