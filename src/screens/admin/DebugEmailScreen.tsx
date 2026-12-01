/**
 * Admin · Debug email
 *
 * Porting di app/admin-panel/debug/email (components/admin/admin-email-debug-client.tsx),
 * così l'admin non deve più aprire il sito:
 *  - GET  /api/admin/debug-email → configurazione di invio (Resend): chiave presente,
 *    mittente, email di notifica admin, elenco admin e presenza delle variabili d'ambiente.
 *    Nessuna email viene inviata.
 *  - POST /api/admin/debug-email → stessa diagnostica + email di test a tutti gli indirizzi
 *    admin; per ogni destinatario: ok + id Resend, oppure stato HTTP + errore riportato da Resend.
 * Entrambe le route usano requireAdminApi e accettano il Bearer token dell'app.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { adminGet, adminPost, asArray } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  ADMIN_TONE_COLORS,
  AdminButton,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminRow,
  AdminScreen,
  AdminSection,
  confirmAlert,
  useAdminAction,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';

// ─────────────────────────────────────────────────────────────────────────────
// Tipi e normalizzazione della risposta
// ─────────────────────────────────────────────────────────────────────────────

interface DebugEmailEnv {
  hasResendKey: boolean;
  from: string;
  adminNotifyEmail: string;
  adminEmails: string[];
  rawEnv: Record<string, boolean>;
}

interface DebugEmailTestResult {
  to: string;
  ok: boolean;
  id?: string;
  status?: number;
  error?: string;
}

interface DebugEmailPostResponse {
  env?: unknown;
  test?: unknown;
  warning?: unknown;
}

/** Variabili d'ambiente di cui la route riporta solo la presenza (mai il valore). */
const RAW_ENV_LABELS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'EMAIL_FROM_present', label: 'EMAIL_FROM' },
  { key: 'RESEND_FROM_EMAIL_present', label: 'RESEND_FROM_EMAIL' },
  { key: 'ADMIN_NOTIFY_EMAIL_present', label: 'ADMIN_NOTIFY_EMAIL' },
  { key: 'NOMADIQE_ADMIN_EMAIL_present', label: 'NOMADIQE_ADMIN_EMAIL' },
];

const TEST_KEY = 'debug-email-test';

function normalizeEnv(raw: unknown): DebugEmailEnv | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const rawEnvSource = r.rawEnv && typeof r.rawEnv === 'object' ? (r.rawEnv as Record<string, unknown>) : {};
  const rawEnv: Record<string, boolean> = {};
  Object.keys(rawEnvSource).forEach((k) => {
    rawEnv[k] = rawEnvSource[k] === true;
  });
  return {
    hasResendKey: r.hasResendKey === true,
    from: typeof r.from === 'string' ? r.from : '',
    adminNotifyEmail: typeof r.adminNotifyEmail === 'string' ? r.adminNotifyEmail : '',
    adminEmails: asArray<unknown>(r.adminEmails).filter((e): e is string => typeof e === 'string'),
    rawEnv,
  };
}

function normalizeResults(raw: unknown): DebugEmailTestResult[] {
  return asArray<unknown>(raw)
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({
      to: typeof x.to === 'string' ? x.to : '—',
      ok: x.ok === true,
      id: typeof x.id === 'string' ? x.id : undefined,
      status: typeof x.status === 'number' ? x.status : undefined,
      error: typeof x.error === 'string' ? x.error : undefined,
    }));
}

/** Destinatari del test: admin fissi ∪ email di notifica, deduplicati (come la route). */
function recipientCount(env: DebugEmailEnv | null): number {
  if (!env) return 0;
  const set = new Set(
    [...env.adminEmails, env.adminNotifyEmail]
      .filter((e) => !!e && e.trim().length > 0)
      .map((e) => e.trim().toLowerCase())
  );
  return set.size;
}

// ─────────────────────────────────────────────────────────────────────────────
// Schermata
// ─────────────────────────────────────────────────────────────────────────────

export default function DebugEmailScreen(_props: AdminRouteProps<'AdminDebugEmail'>) {
  const p = useAdminPalette();
  const action = useAdminAction();
  const [results, setResults] = useState<DebugEmailTestResult[] | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const list = useAdminList<DebugEmailEnv | null>(
    async () => {
      const res = await adminGet<{ env?: unknown }>('/api/admin/debug-email');
      return normalizeEnv(res?.env);
    },
    [],
    { reloadOnFocus: false }
  );
  const { setData } = list;

  const env = list.data;
  const hasData = env !== null;
  const sending = action.isBusy(TEST_KEY);
  const recipients = recipientCount(env);

  const runTest = () => {
    if (sending) return;
    confirmAlert(
      'Inviare l\'email di test?',
      recipients > 0
        ? `Verrà inviata un'email di prova a tutti gli indirizzi admin (${recipients}).`
        : 'Verrà inviata un\'email di prova a tutti gli indirizzi admin configurati.',
      () => {
        setResults(null);
        setWarning(null);
        void action
          .run(
            TEST_KEY,
            () => adminPost<DebugEmailPostResponse>('/api/admin/debug-email', undefined, { timeoutMs: 90_000 }),
            { errorTitle: 'Invio di prova non riuscito', errorFallback: 'Impossibile inviare l\'email di test.' }
          )
          .then((res) => {
            if (!res) return;
            const nextEnv = normalizeEnv(res.env);
            if (nextEnv) setData(nextEnv);
            setResults(normalizeResults(res.test));
            setWarning(typeof res.warning === 'string' && res.warning ? res.warning : null);
          });
      },
      { confirmLabel: 'Invia' }
    );
  };

  // ── Configurazione corrente ────────────────────────────────────────────────
  let configContent: React.ReactNode;
  if (list.loading && !hasData) {
    configContent = <AdminLoading inline text="Caricamento configurazione…" />;
  } else if (list.error && !hasData) {
    configContent = (
      <AdminError
        message={list.error}
        onRetry={() => {
          void list.reload();
        }}
        style={styles.compact}
      />
    );
  } else if (env) {
    configContent = (
      <>
        <AdminRow
          label="RESEND_API_KEY"
          icon="key-outline"
          value={env.hasResendKey ? 'Presente' : 'MANCANTE'}
          valueColor={env.hasResendKey ? ADMIN_TONE_COLORS.success : ADMIN_TONE_COLORS.error}
        />
        <AdminRow label="Mittente (from)" value={env.from} mono copyable />
        <AdminRow label="Email notifiche admin" value={env.adminNotifyEmail} mono copyable />
        <AdminRow
          label="Admin (lista fissa)"
          value={env.adminEmails.length > 0 ? env.adminEmails.join(', ') : 'Nessuno'}
          valueColor={env.adminEmails.length > 0 ? undefined : ADMIN_TONE_COLORS.warning}
          mono
          stacked
          last
        />
        <Text style={[styles.subTitle, { color: p.secondary }]}>Variabili d&apos;ambiente</Text>
        {RAW_ENV_LABELS.map((item, i) => {
          const present = env.rawEnv[item.key] === true;
          return (
            <AdminRow
              key={item.key}
              label={item.label}
              mono
              value={present ? 'Impostata' : 'Non impostata'}
              valueColor={present ? ADMIN_TONE_COLORS.success : p.tertiary}
              last={i === RAW_ENV_LABELS.length - 1}
            />
          );
        })}
      </>
    );
  } else {
    configContent = (
      <Text style={[styles.body, { color: p.secondary }]}>Configurazione non disponibile.</Text>
    );
  }

  return (
    <AdminScreen
      title="Debug email"
      subtitle="Configurazione invii (Resend)"
      onRefresh={hasData ? list.refresh : undefined}
      refreshing={list.refreshing}
    >
      <AdminNotice tone="info">
        Verifica la configurazione di spedizione email (Resend) e manda un test a tutti gli indirizzi admin.
        Utile per capire se un errore di invio dipende da configurazione mancante, dominio non verificato,
        API key scaduta o limiti di Resend.
      </AdminNotice>

      {list.error && hasData ? (
        <AdminNotice tone="warning" title="Aggiornamento non riuscito">
          {list.error}
        </AdminNotice>
      ) : null}

      <AdminSection title="Configurazione corrente" icon="mail-outline">
        {configContent}
      </AdminSection>

      <AdminSection title="Invia email di test" icon="send-outline">
        <Text style={[styles.body, { color: p.secondary }]}>
          Manda un&apos;email di test a tutti gli indirizzi admin (lista fissa + variabile d&apos;ambiente). Il
          risultato per destinatario compare qui sotto: se qualcosa fallisce, l&apos;errore è quello reale
          riportato da Resend.
        </Text>
        <AdminButton
          label={sending ? 'Invio in corso…' : 'Manda email di test'}
          icon="send-outline"
          onPress={runTest}
          loading={sending}
          disabled={!env?.hasResendKey || action.anyBusy}
          style={styles.testButton}
        />
        {env && !env.hasResendKey ? (
          <AdminNotice tone="warning" style={styles.noticeSpacing}>
            RESEND_API_KEY non configurata: il test non può partire.
          </AdminNotice>
        ) : null}

        {warning ? (
          <AdminNotice tone="warning" style={styles.noticeSpacing}>
            {warning}
          </AdminNotice>
        ) : null}

        {results && results.length > 0 ? (
          <View style={styles.results}>
            <Text style={[styles.subTitle, { color: p.secondary }]}>Risultati</Text>
            {results.map((r, i) => {
              const color = r.ok ? ADMIN_TONE_COLORS.success : ADMIN_TONE_COLORS.error;
              return (
                <View
                  key={`${r.to}-${i}`}
                  style={[styles.resultRow, { backgroundColor: `${color}14`, borderColor: `${color}40` }]}
                >
                  <Ionicons
                    name={r.ok ? 'checkmark-circle' : 'close-circle'}
                    size={18}
                    color={color}
                    style={styles.resultIcon}
                  />
                  <View style={styles.flex}>
                    <Text style={[styles.resultTo, { color: p.text }]} selectable>
                      {r.to}
                    </Text>
                    <Text style={[styles.resultDetail, { color: p.secondary }]} selectable>
                      {r.ok
                        ? `ID: ${r.id || '—'}`
                        : `${r.status ? `${r.status} — ` : ''}${r.error || 'Errore sconosciuto'}`}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {results && results.length === 0 && !warning ? (
          <Text style={[styles.body, styles.noticeSpacing, { color: p.secondary }]}>
            Nessun destinatario admin configurato.
          </Text>
        ) : null}
      </AdminSection>

      <AdminSection title="Cosa fare se il test fallisce" icon="help-circle-outline">
        <Text style={[styles.body, { color: p.secondary }]}>
          <Text style={[styles.bold, { color: p.text }]}>RESEND_API_KEY mancante</Text> → aggiungi la variabile su
          Vercel (Project → Settings → Environment Variables → Production) e rifai il deploy.
        </Text>
        <Text style={[styles.body, styles.paragraph, { color: p.secondary }]}>
          <Text style={[styles.bold, { color: p.text }]}>&quot;Domain is not verified&quot;</Text> → verifica il
          dominio nomadiqe.com nella dashboard Resend (record DNS SPF/DKIM). Finché non è verificato, Resend
          permette di inviare solo all&apos;email proprietaria dell&apos;account.
        </Text>
        <Text style={[styles.body, styles.paragraph, { color: p.secondary }]}>
          <Text style={[styles.bold, { color: p.text }]}>&quot;Invalid API key&quot;</Text> → rigenera la chiave su
          Resend e aggiorna la variabile su Vercel.
        </Text>
        <Text style={[styles.body, styles.paragraph, { color: p.secondary }]}>
          <Text style={[styles.bold, { color: p.text }]}>HTTP 429</Text> → limite di invio del piano Resend.
        </Text>
        <Text style={[styles.body, styles.paragraph, { color: p.secondary }]}>
          Per un log più ricco controlla i log delle Vercel Functions durante un invio reale (tag
          [waitlist/submit], [host/collab-offers], [creator-summary-email], [jolly-summary-email]), oppure la
          sezione &quot;Monitoraggio email (Resend)&quot; del pannello.
        </Text>
      </AdminSection>
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  compact: { paddingVertical: theme.spacing.md },
  body: { ...theme.typography.footnote },
  bold: { fontWeight: '700' },
  paragraph: { marginTop: theme.spacing.sm },
  subTitle: {
    ...theme.typography.caption1,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.xs,
  },
  testButton: { marginTop: theme.spacing.md },
  noticeSpacing: { marginTop: theme.spacing.md },
  results: { marginTop: theme.spacing.xs },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    marginTop: theme.spacing.sm,
  },
  resultIcon: { marginRight: theme.spacing.sm, marginTop: 1 },
  resultTo: { ...theme.typography.subheadline, fontWeight: '600' },
  resultDetail: { ...theme.typography.caption1, marginTop: 2 },
});
