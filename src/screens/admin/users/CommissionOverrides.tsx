/**
 * Override commissioni per utente (porting di components/admin/user-commission-overrides-panel.tsx).
 *
 *  - GET   /api/admin/users/{id}/commission-overrides → piano pagamenti (abbonamento annuale
 *    o gratis 5%), scadenza, override admin, % Nomadiqe effettiva con la sua fonte, minimo %
 *    creator sui link referral e link referral attivi.
 *  - PATCH /api/admin/users/{id}/commission-overrides
 *      { commissionOverridesEnabled, nomadiqeCommissionOverridePercent, creatorReferralCommissionOverridePercent }
 *      oppure { reset: true } → torna alle regole del piano. Risponde con la panoramica aggiornata.
 * Solo host, creator e jolly (le altre richieste vengono rifiutate dall'API con 400).
 *
 * Usato dalla schermata Commissioni e dalla scheda utente (foglio CommissionOverridesSheet).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';

import { theme } from '../../../theme';
import { adminGet, adminPatch, errorMessage, formatAdminDate } from '../../../services/admin.service';
import {
  AdminBadge,
  AdminButton,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminRow,
  AdminSection,
  AdminStatGrid,
  confirmAlert,
  useAdminPalette,
  useIsAdmin,
} from '../components/AdminUI';
import { RoleBadge, SwitchRow, UsersSheet, UsersTextField, userDisplayName } from './UsersShared';

// ─────────────────────────────────────────────────────────────────────────────
// Tipi (risposta dell'API)
// ─────────────────────────────────────────────────────────────────────────────

export interface CommissionLink {
  id: string;
  slug: string;
  kind: string;
  commission_percent: number | null;
  label: string | null;
  creator_id?: string | null;
  source: 'host' | 'jolly';
}

export interface CommissionOverview {
  user: {
    id: string;
    email: string | null;
    full_name: string | null;
    username: string | null;
    role: string | null;
    points: number | null;
    host_payment_model: string | null;
    avatar_url: string | null;
  };
  plan: {
    payment_plan: string | null;
    payment_subscription_status: string | null;
    payment_subscription_expires_at: string | null;
    payment_subscription_stripe_id?: string | null;
    payment_plan_role_price_cents: number | null;
    subscriptionActive: boolean;
  };
  overrides: {
    commission_overrides_enabled: boolean;
    nomadiqe_commission_override_percent: number | null;
    creator_referral_commission_override_percent: number | null;
  };
  effective: {
    nomadiqe_commission_percent: number;
    source: string;
    min_creator_referral_percent: number;
    default_min_creator_referral_percent: number;
  };
  links: CommissionLink[];
  migrationMissing: boolean;
}

/** Ruoli per cui esistono gli override. */
export const COMMISSION_ROLES: ReadonlyArray<string> = ['host', 'creator', 'jolly'];

const SOURCE_LABELS: Record<string, string> = {
  admin_override: 'Override admin attivo',
  subscription: 'Abbonamento attivo (0%)',
  legacy_host_model: 'Modello host legacy (299/5% + punti)',
  plan_default: 'Piano gratis (default 5%)',
  legacy_default: 'Default legacy',
};

function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

/** undefined = non valido, null = campo vuoto (usa la regola del piano). */
function parsePctInput(raw: string): number | null | undefined {
  const s = raw.trim();
  if (!s) return null;
  const n = Number(s.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) return undefined;
  return Math.round(n * 100) / 100;
}

function pctToInput(value: number | null | undefined): string {
  return value !== null && value !== undefined ? String(value) : '';
}

function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  return `${Number.isInteger(n) ? n : n.toFixed(2).replace(/\.?0+$/, '')}%`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pannello
// ─────────────────────────────────────────────────────────────────────────────

/** Contenuto della scheda commissioni di un utente (carica i dati da sé). */
export function CommissionOverridesPanel({ userId }: { userId: string }) {
  const p = useAdminPalette();
  const isAdmin = useIsAdmin();
  const [overview, setOverview] = useState<CommissionOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form (stringhe per consentire il campo vuoto = regola del piano)
  const [enabled, setEnabled] = useState(false);
  const [nomadiqePct, setNomadiqePct] = useState('');
  const [creatorPct, setCreatorPct] = useState('');
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  const mounted = useRef(true);
  const reqId = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const applyToForm = useCallback((data: CommissionOverview) => {
    setEnabled(!!data.overrides?.commission_overrides_enabled);
    setNomadiqePct(pctToInput(data.overrides?.nomadiqe_commission_override_percent));
    setCreatorPct(pctToInput(data.overrides?.creator_referral_commission_override_percent));
  }, []);

  const load = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const data = await adminGet<CommissionOverview>(`/api/admin/users/${encodeURIComponent(userId)}/commission-overrides`);
      if (!mounted.current || id !== reqId.current) return;
      setOverview(data);
      applyToForm(data);
    } catch (err) {
      if (!mounted.current || id !== reqId.current) return;
      setError(errorMessage(err, 'Impossibile caricare le commissioni.'));
    } finally {
      if (mounted.current && id === reqId.current) setLoading(false);
    }
  }, [userId, isAdmin, applyToForm]);

  useEffect(() => {
    setOverview(null);
    void load();
  }, [load]);

  const handleSave = async () => {
    const nomadiqe = parsePctInput(nomadiqePct);
    const creator = parsePctInput(creatorPct);
    if (nomadiqe === undefined || creator === undefined) {
      Alert.alert('Percentuale non valida', 'Usa un valore tra 0 e 100 (campo vuoto = regola del piano).');
      return;
    }
    setSaving(true);
    try {
      const data = await adminPatch<CommissionOverview>(
        `/api/admin/users/${encodeURIComponent(userId)}/commission-overrides`,
        {
          commissionOverridesEnabled: enabled,
          nomadiqeCommissionOverridePercent: nomadiqe,
          creatorReferralCommissionOverridePercent: creator,
        }
      );
      if (!mounted.current) return;
      if (data?.effective) {
        setOverview(data);
        applyToForm(data);
      }
      Alert.alert('Salvato', 'Override commissioni salvati.');
    } catch (err) {
      Alert.alert('Errore', errorMessage(err, 'Salvataggio non riuscito.'));
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const handleReset = () => {
    confirmAlert(
      'Tornare alle regole del piano?',
      'Gli override vengono azzerati e disattivati: valgono di nuovo le regole automatiche (abbonamento / gratis).',
      () => {
        setResetting(true);
        adminPatch<CommissionOverview>(`/api/admin/users/${encodeURIComponent(userId)}/commission-overrides`, {
          reset: true,
        })
          .then((data) => {
            if (!mounted.current) return;
            if (data?.effective) {
              setOverview(data);
              applyToForm(data);
            }
            Alert.alert('Fatto', 'Override azzerati: valgono le regole del piano.');
          })
          .catch((err) => Alert.alert('Errore', errorMessage(err, 'Reset non riuscito.')))
          .finally(() => {
            if (mounted.current) setResetting(false);
          });
      },
      { confirmLabel: 'Reset', destructive: true }
    );
  };

  if (loading && !overview) return <AdminLoading text="Caricamento commissioni…" />;
  if (error && !overview) {
    return (
      <AdminError
        message={error}
        onRetry={() => {
          void load();
        }}
      />
    );
  }
  if (!overview) return null;

  const plan = overview.plan;
  const isSubscription = plan?.payment_plan === 'subscription';
  const grandfathered = plan?.payment_subscription_status === 'grandfathered';
  const expires = grandfathered ? 'Nessuna scadenza (attivazione legacy)' : formatAdminDate(plan?.payment_subscription_expires_at);
  const busy = saving || resetting;

  const creatorNumber = Number(creatorPct.replace(',', '.'));
  const belowMin =
    enabled &&
    creatorPct.trim() !== '' &&
    Number.isFinite(creatorNumber) &&
    creatorNumber < (overview.effective?.default_min_creator_referral_percent ?? 10);

  return (
    <View>
      <View style={styles.userHeader}>
        <View style={styles.flex}>
          <Text style={[styles.userName, { color: p.text }]} numberOfLines={1}>
            {userDisplayName(overview.user)}
          </Text>
          {overview.user.email ? (
            <Text style={[styles.userEmail, { color: p.secondary }]} numberOfLines={1}>
              {overview.user.email}
            </Text>
          ) : null}
        </View>
        <RoleBadge role={overview.user.role} />
      </View>

      {overview.migrationMissing ? (
        <AdminNotice tone="warning" title="Migration mancante">
          Migration 162 non applicata: esegui supabase/162_PAYMENT_PLANS_AND_ADMIN_COMMISSION_OVERRIDES.sql nel SQL
          editor di Supabase.
        </AdminNotice>
      ) : null}

      <AdminStatGrid
        items={[
          {
            label: 'Commissione Nomadiqe effettiva',
            value: formatPct(overview.effective?.nomadiqe_commission_percent),
            tone: 'primary',
            icon: 'pie-chart-outline',
          },
          {
            label: 'Minimo % creator referral',
            value: formatPct(overview.effective?.min_creator_referral_percent),
            icon: 'people-outline',
          },
        ]}
      />

      <AdminSection title="Piano attuale" icon="card-outline">
        <AdminRow
          label="Piano"
          value={
            <View style={styles.badgeRow}>
              <Text style={[styles.planText, { color: p.text }]}>
                {isSubscription ? 'Abbonamento annuale' : 'Gratis (commissione 5%)'}
              </Text>
              {plan?.subscriptionActive ? <AdminBadge label="ON" tone="success" /> : null}
              {grandfathered ? <AdminBadge label="Grandfather (299€ legacy)" tone="neutral" /> : null}
            </View>
          }
        />
        {isSubscription ? <AdminRow label="Scadenza" value={expires} /> : null}
        {isSubscription && plan?.payment_subscription_status && !grandfathered ? (
          <AdminRow label="Stato abbonamento" value={plan.payment_subscription_status} />
        ) : null}
        <AdminRow label="Fonte % effettiva" value={sourceLabel(overview.effective?.source ?? '')} />
        {overview.user.host_payment_model ? (
          <AdminRow label="Modello pagamento host" value={overview.user.host_payment_model} mono />
        ) : null}
        <AdminRow label="Punti" value={overview.user.points ?? null} last />
      </AdminSection>

      <AdminSection title="Override admin" icon="options-outline">
        <SwitchRow
          title="Override admin attivi"
          description="Se attivo, le percentuali qui sotto scavalcano le regole automatiche del piano (abbonamento/gratis)."
          value={enabled}
          onValueChange={setEnabled}
          disabled={busy}
          showState
          last
        />
        <UsersTextField
          label="% Nomadiqe piattaforma (override)"
          value={nomadiqePct}
          onChangeText={setNomadiqePct}
          placeholder="—"
          keyboardType="decimal-pad"
          editable={!busy}
        />
        <UsersTextField
          label="% minima creator referral (override)"
          value={creatorPct}
          onChangeText={setCreatorPct}
          placeholder="—"
          keyboardType="decimal-pad"
          editable={!busy}
          hint="Campo vuoto = usa la regola del piano (0% con abbonamento, 5% gratis; minimo creator 10%)."
        />
        {belowMin ? (
          <AdminNotice tone="warning">
            Attenzione: valore sotto il minimo standard del 10% — consentito solo come override admin esplicito.
          </AdminNotice>
        ) : null}
        <View style={styles.actions}>
          <AdminButton
            label="Reset a default piano"
            icon="refresh"
            variant="outline"
            tone="neutral"
            size="sm"
            loading={resetting}
            disabled={busy}
            onPress={handleReset}
            style={styles.flex}
          />
          <AdminButton
            label="Salva override"
            icon="save-outline"
            size="sm"
            loading={saving}
            disabled={busy}
            onPress={() => {
              void handleSave();
            }}
            style={styles.flex}
          />
        </View>
      </AdminSection>

      <AdminSection title="Link referral attivi" icon="link-outline" subtitle={`${overview.links?.length ?? 0} link`}>
        {!overview.links || overview.links.length === 0 ? (
          <Text style={[styles.empty, { color: p.secondary }]}>Nessun link attivo</Text>
        ) : (
          overview.links.map((l, i) => (
            <AdminRow
              key={`${l.source}-${l.id}`}
              label={`${l.source === 'jolly' ? '/j/' : '/r/'}${l.slug}`}
              mono
              copyable
              copyValue={l.slug}
              value={
                <View style={styles.linkValue}>
                  {l.label ? (
                    <Text style={[styles.linkLabel, { color: p.secondary }]} numberOfLines={1}>
                      {l.label}
                    </Text>
                  ) : null}
                  <View style={styles.badgeRow}>
                    <AdminBadge label={l.kind} tone="neutral" />
                    {l.commission_percent !== null && l.commission_percent !== undefined ? (
                      <Text style={styles.linkPct}>{Number(l.commission_percent).toFixed(1)}%</Text>
                    ) : null}
                  </View>
                </View>
              }
              last={i === overview.links.length - 1}
            />
          ))
        )}
      </AdminSection>
    </View>
  );
}

/** Foglio (pageSheet) con la scheda commissioni di un utente. */
export function CommissionOverridesSheet({
  visible,
  userId,
  title,
  onClose,
  onOpenUser,
}: {
  visible: boolean;
  userId: string | null;
  title?: string;
  onClose: () => void;
  /** Se presente mostra "Apri scheda utente" in fondo al foglio */
  onOpenUser?: (userId: string) => void;
}) {
  return (
    <UsersSheet visible={visible} title={title || 'Commissioni'} subtitle="Piano, % effettiva e override" onClose={onClose}>
      {visible && userId ? (
        <>
          <CommissionOverridesPanel userId={userId} />
          {onOpenUser ? (
            <AdminButton
              label="Apri scheda utente"
              icon="person-circle-outline"
              variant="soft"
              tone="neutral"
              onPress={() => onOpenUser(userId)}
            />
          ) : null}
        </>
      ) : null}
    </UsersSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  userHeader: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, marginBottom: theme.spacing.md },
  userName: { ...theme.typography.headline },
  userEmail: { ...theme.typography.footnote, marginTop: 2 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
  planText: { ...theme.typography.subheadline, fontWeight: '500' },
  actions: { flexDirection: 'row', gap: theme.spacing.sm, marginTop: theme.spacing.xs },
  empty: { ...theme.typography.footnote },
  linkValue: { alignItems: 'flex-end', gap: 4 },
  linkLabel: { ...theme.typography.caption1 },
  linkPct: { ...theme.typography.footnote, fontWeight: '700', color: theme.colors.success },
});
