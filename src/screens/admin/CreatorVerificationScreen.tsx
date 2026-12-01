/**
 * Admin · Verifica creator
 *
 * Porting di components/admin/creator-verification-panel.tsx (+ creator-videos-review.tsx):
 *  - GET  /api/admin/creator-verification → tutti i creator con onboarding, analitiche
 *    manuali e account social. Come sul sito si mostrano solo quelli con onboarding.
 *  - POST /api/admin/creator-verification { creatorId, action: "approve", analytics? }
 *    → badge verificato + email al creator; le analitiche (profile views, follower,
 *    engagement) vengono salvate in creator_manual_analytics.
 *  - POST /api/admin/creator-verification { creatorId, action: "reject" } → toglie la verifica.
 *  - Video Instagram del profilo: vedi approvals-users-onboarding/CreatorVideosReview.
 *
 * Il dettaglio (dati, screenshot con zoom, link, analitiche) si apre in un foglio modale
 * per non perdere la posizione nella lista.
 */

import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert } from 'react-native';

import { theme } from '../../theme';
import { Avatar } from '../../components/ui';
import { adminGet, adminPost, asArray, formatAdminDate } from '../../services/admin.service';
import { resolveMediaUrl } from '../../services/explore.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminActionButtons,
  AdminBadge,
  AdminButton,
  AdminEmpty,
  AdminImage,
  AdminListItem,
  AdminNotice,
  AdminRow,
  AdminScreen,
  AdminSearchBar,
  AdminSection,
  AdminSegmented,
  confirmAlert,
  openInBrowser,
  useAdminAction,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  AdminListBody,
  AdminListToolbar,
  AdminSheet,
  AdminTextField,
  PLATFORM_LABELS,
  ensureHttp,
  matchesQuery,
  openMail,
  platformIcon,
  sharedStyles,
  socialProfileUrl,
} from './approvals-users-onboarding/shared';
import { CreatorVideosReview } from './approvals-users-onboarding/CreatorVideosReview';

// ─────────────────────────────────────────────────────────────────────────────
// Tipi (risposta di /api/admin/creator-verification)
// ─────────────────────────────────────────────────────────────────────────────

interface CreatorOnboarding {
  user_id: string;
  niche?: string | null;
  kol_bed_level?: string | null;
  portfolio_urls?: string[] | null;
  preferred_structure_levels?: string[] | null;
  /** Colonne *_urls degli screenshot (string[]) */
  [column: string]: unknown;
}

interface CreatorAnalytics {
  creator_id: string;
  profile_views: number | null;
  total_followers: number | null;
  engagement_rate: number | null;
}

interface VerificationCreator {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  role: string | null;
  creator_verified_at: string | null;
  creator_verified_by: string | null;
  email?: string | null;
  bio?: string | null;
  onboarding: CreatorOnboarding | null;
  analytics: CreatorAnalytics | null;
  social_accounts?: { platform: string; username: string }[];
}

type CreatorFilter = 'pending' | 'verified' | 'all';

interface AnalyticsForm {
  profile_views: string;
  total_followers: string;
  engagement_rate: string;
}

const EMPTY_FORM: AnalyticsForm = { profile_views: '', total_followers: '', engagement_rate: '' };

/** Stesse categorie di screenshot del pannello del sito (colonne di creator_onboarding). */
const SCREENSHOT_GROUPS: ReadonlyArray<{ col: string; label: string; fallback?: string }> = [
  { col: 'analytics_90_days_urls', label: 'Ultimi 90 giorni', fallback: 'analytics_screenshot_urls' },
  { col: 'analytics_30_days_urls', label: 'Ultimo mese' },
  { col: 'analytics_7_days_urls', label: 'Ultima settimana' },
  { col: 'views_pie_chart_urls', label: 'Grafico views (followers vs non-followers)' },
  { col: 'accounts_reached_urls', label: 'Accounts reached' },
  { col: 'reels_content_urls', label: 'Reels (% followers/non-followers)' },
  { col: 'posts_content_urls', label: 'Posts' },
  { col: 'stories_content_urls', label: 'Stories' },
  { col: 'profile_activity_urls', label: '% Profile activity' },
  { col: 'profile_visits_urls', label: 'Profile visits' },
  { col: 'external_links_taps_urls', label: 'External links taps' },
  { col: 'audience_demographics_30_urls', label: 'Audience demographics (30 giorni)' },
  { col: 'audience_demographics_7_urls', label: 'Audience demographics (7 giorni)' },
];

function stringList(value: unknown): string[] {
  return asArray<unknown>(value).filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

/** URL degli screenshot di una categoria (colonna principale, altrimenti quella di ripiego). */
function screenshotUrls(o: CreatorOnboarding | null, col: string, fallback?: string): string[] {
  if (!o) return [];
  const primary = o[col];
  const raw = primary !== null && primary !== undefined ? primary : fallback ? o[fallback] : null;
  return stringList(raw).map(resolveMediaUrl).filter(Boolean);
}

function creatorName(c: VerificationCreator): string {
  return (c.full_name || '').trim() || (c.username || '').trim() || c.id;
}

function countScreenshots(c: VerificationCreator): number {
  return SCREENSHOT_GROUPS.reduce((sum, g) => sum + screenshotUrls(c.onboarding, g.col, g.fallback).length, 0);
}

/** Numero intero dal campo (accetta "12.500" o "12 500"); null se vuoto. */
function parseIntField(value: string): number | null {
  const digits = value.replace(/[^\d]/g, '');
  if (!digits) return null;
  const n = parseInt(digits, 10);
  return Number.isNaN(n) ? null : n;
}

/** Decimale dal campo (accetta la virgola); null se vuoto. */
function parseFloatField(value: string): number | null {
  const clean = value.replace(',', '.').replace(/[^\d.]/g, '');
  if (!clean) return null;
  const n = parseFloat(clean);
  return Number.isNaN(n) ? null : n;
}

function numberToField(v: number | null | undefined): string {
  return v !== null && v !== undefined ? String(v) : '';
}

// ─────────────────────────────────────────────────────────────────────────────
// Schermata
// ─────────────────────────────────────────────────────────────────────────────

export default function CreatorVerificationScreen({ navigation }: AdminRouteProps<'AdminCreatorVerification'>) {
  const p = useAdminPalette();
  const action = useAdminAction();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CreatorFilter>('pending');
  // detailId resta valorizzato durante l'animazione di chiusura del foglio (sheetOpen=false)
  const [detailId, setDetailId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [form, setForm] = useState<AnalyticsForm>(EMPTY_FORM);

  const list = useAdminList<VerificationCreator[]>(async () => {
    const res = await adminGet<{ creators?: unknown }>('/api/admin/creator-verification');
    // Come sul sito: solo i creator che hanno completato l'onboarding (record in creator_onboarding)
    return asArray<VerificationCreator>(res?.creators).filter((c) => !!c.onboarding);
  });

  const creators = useMemo(() => list.data ?? [], [list.data]);

  const counts = useMemo(() => {
    let verified = 0;
    for (const c of creators) if (c.creator_verified_at) verified += 1;
    return { verified, pending: creators.length - verified };
  }, [creators]);

  const visible = useMemo(
    () =>
      creators.filter((c) => {
        if (filter === 'pending' && c.creator_verified_at) return false;
        if (filter === 'verified' && !c.creator_verified_at) return false;
        return matchesQuery(query, [
          c.full_name,
          c.username,
          c.email,
          c.onboarding?.niche ?? null,
          ...(c.social_accounts ?? []).map((s) => s.username),
        ]);
      }),
    [creators, filter, query]
  );

  const detail = detailId ? creators.find((c) => c.id === detailId) ?? null : null;

  const openDetail = (c: VerificationCreator) => {
    setForm({
      profile_views: numberToField(c.analytics?.profile_views),
      total_followers: numberToField(c.analytics?.total_followers),
      engagement_rate: numberToField(c.analytics?.engagement_rate),
    });
    setDetailId(c.id);
    setSheetOpen(true);
  };

  const closeDetail = () => {
    setSheetOpen(false);
  };

  /** Approva la verifica (con le analitiche del form se richiesto). Lancia in caso d'errore. */
  const approveCreator = async (c: VerificationCreator, withForm: boolean) => {
    const analytics: Record<string, number> = {};
    if (withForm) {
      const pv = parseIntField(form.profile_views);
      const tf = parseIntField(form.total_followers);
      const er = parseFloatField(form.engagement_rate);
      if (pv !== null) analytics.profile_views = pv;
      if (tf !== null) analytics.total_followers = tf;
      if (er !== null) analytics.engagement_rate = er;
    }
    const sendAnalytics = Object.keys(analytics).length > 0;
    await adminPost('/api/admin/creator-verification', {
      creatorId: c.id,
      action: 'approve',
      analytics: sendAnalytics ? analytics : undefined,
    });
    const now = new Date().toISOString();
    list.setData((prev) =>
      prev
        ? prev.map((x) =>
            x.id === c.id
              ? {
                  ...x,
                  creator_verified_at: now,
                  // Il server salva la riga intera: i campi non inviati diventano null
                  analytics: sendAnalytics
                    ? {
                        creator_id: c.id,
                        profile_views: analytics.profile_views ?? null,
                        total_followers: analytics.total_followers ?? null,
                        engagement_rate: analytics.engagement_rate ?? null,
                      }
                    : x.analytics,
                }
              : x
          )
        : prev
    );
    Alert.alert('Approvato', 'Creator verificato. Riceverà un\'email per accedere all\'app con le sue credenziali.');
    void list.reload();
  };

  /** Rifiuta / revoca la verifica (toglie creator_verified_at). Lancia in caso d'errore. */
  const rejectCreator = async (c: VerificationCreator) => {
    await adminPost('/api/admin/creator-verification', { creatorId: c.id, action: 'reject' });
    list.setData((prev) =>
      prev ? prev.map((x) => (x.id === c.id ? { ...x, creator_verified_at: null, creator_verified_by: null } : x)) : prev
    );
    Alert.alert('Rifiutato', 'La verifica del creator è stata rifiutata.');
    void list.reload();
  };

  // Azioni dal foglio dettagli (con conferma e stato di caricamento)
  const approveFromDetail = (c: VerificationCreator) => {
    confirmAlert(
      'Approvare la verifica?',
      `${creatorName(c)} riceverà il badge verificato e un'email. Le analitiche inserite verranno salvate.`,
      () => {
        void action.run(`approve:${c.id}`, async () => {
          await approveCreator(c, true);
          closeDetail();
        });
      },
      { confirmLabel: 'Approva' }
    );
  };

  const rejectFromDetail = (c: VerificationCreator) => {
    const verified = !!c.creator_verified_at;
    confirmAlert(
      verified ? 'Revocare la verifica?' : 'Rifiutare la verifica?',
      verified
        ? `${creatorName(c)} perderà il badge verificato.`
        : `La verifica di ${creatorName(c)} verrà rifiutata.`,
      () => {
        void action.run(`reject:${c.id}`, async () => {
          await rejectCreator(c);
          closeDetail();
        });
      },
      { confirmLabel: verified ? 'Revoca' : 'Rifiuta', destructive: true }
    );
  };

  // ── Riga della lista ───────────────────────────────────────────────────────
  const renderCreator = (c: VerificationCreator) => {
    const verified = !!c.creator_verified_at;
    const shots = countScreenshots(c);
    const socials = c.social_accounts?.length ?? 0;
    const meta = [
      c.onboarding?.niche ? String(c.onboarding.niche) : null,
      `${shots} screenshot`,
      socials ? `${socials} social` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <AdminSection padded={false}>
        <AdminListItem
          title={creatorName(c)}
          subtitle={c.username ? `@${c.username}` : c.email ?? null}
          meta={meta}
          avatarUri={c.avatar_url ? resolveMediaUrl(c.avatar_url) : null}
          showAvatar
          badge={
            verified ? (
              <AdminBadge label="Verificato" tone="info" icon="checkmark" />
            ) : (
              <AdminBadge label="Non verificato" tone="neutral" />
            )
          }
          onPress={() => openDetail(c)}
          last
        />
        {!verified ? (
          <View style={styles.inlineActions}>
            <AdminActionButtons
              approveConfirmTitle="Approvare la verifica?"
              approveConfirmMessage={`${creatorName(c)} riceverà il badge verificato e un'email. Le analitiche non vengono salvate: per inserirle apri il dettaglio.`}
              rejectConfirmTitle="Rifiutare la verifica?"
              onApprove={() => approveCreator(c, false)}
              onReject={() => rejectCreator(c)}
              disabled={action.anyBusy}
              style={styles.inlineActionsRow}
            />
          </View>
        ) : null}
      </AdminSection>
    );
  };

  // ── Contenuto del dettaglio ────────────────────────────────────────────────
  const renderDetail = (c: VerificationCreator) => {
    const o = c.onboarding;
    const verified = !!c.creator_verified_at;
    const socials = c.social_accounts ?? [];
    const portfolio = stringList(o?.portfolio_urls);
    const levels = stringList(o?.preferred_structure_levels);
    const groups = SCREENSHOT_GROUPS.map((g) => ({ ...g, urls: screenshotUrls(o, g.col, g.fallback) }));
    const filled = groups.filter((g) => g.urls.length > 0);
    const empty = groups.filter((g) => g.urls.length === 0);

    return (
      <>
        <View style={styles.hero}>
          <Avatar uri={c.avatar_url ? resolveMediaUrl(c.avatar_url) : null} size={64} verified={verified} />
          <View style={styles.heroText}>
            <Text style={[styles.heroName, { color: p.text }]} numberOfLines={2}>
              {creatorName(c)}
            </Text>
            {c.username ? (
              <Text style={[styles.heroSub, { color: p.secondary }]} numberOfLines={1}>
                @{c.username}
              </Text>
            ) : null}
            <View style={styles.heroBadges}>
              {verified ? (
                <AdminBadge label={`Verificato il ${formatAdminDate(c.creator_verified_at)}`} tone="info" icon="checkmark" />
              ) : (
                <AdminBadge label="Non verificato" tone="neutral" />
              )}
            </View>
          </View>
        </View>

        <AdminSection title="Profilo / contatto" icon="person-outline">
          <AdminRow
            label="Email"
            value={c.email ?? null}
            copyable
            onPress={c.email ? () => openMail(c.email) : undefined}
          />
          <AdminRow label="Nicchia" value={o?.niche ?? null} />
          <AdminRow label="Livello KOL&BED" value={o?.kol_bed_level ?? null} />
          <AdminRow label="Livelli struttura preferiti" value={levels.length ? levels.join(', ') : null} />
          <AdminRow label="Bio" value={(c.bio || '').trim() || null} stacked last />
        </AdminSection>

        {socials.length ? (
          <AdminSection title="Social e link" icon="share-social-outline">
            {socials.map((s, i) => (
              <AdminRow
                key={`${s.platform}-${i}`}
                label={PLATFORM_LABELS[s.platform] || s.platform}
                icon={platformIcon(s.platform)}
                value={s.username}
                onPress={() => void openInBrowser(socialProfileUrl(s.platform, s.username))}
                last={i === socials.length - 1}
              />
            ))}
          </AdminSection>
        ) : null}

        {portfolio.length ? (
          <AdminSection title="Portfolio / siti" icon="globe-outline">
            {portfolio.map((url, i) => (
              <AdminRow
                key={`${url}-${i}`}
                label={`Link ${i + 1}`}
                value={url}
                onPress={() => void openInBrowser(ensureHttp(url))}
                last={i === portfolio.length - 1}
              />
            ))}
          </AdminSection>
        ) : null}

        {filled.length === 0 ? (
          <AdminNotice tone="warning" title="Nessuno screenshot">
            Il creator non ha caricato screenshot delle analitiche.
          </AdminNotice>
        ) : (
          filled.map((g) => (
            <AdminSection key={g.col} title={`Screenshot — ${g.label}`} subtitle={`${g.urls.length} immagini`}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shots}>
                {g.urls.map((url, i) => (
                  <AdminImage key={`${url}-${i}`} uri={url} images={g.urls} index={i} size={96} />
                ))}
              </ScrollView>
            </AdminSection>
          ))
        )}
        {filled.length > 0 && empty.length > 0 ? (
          <Text style={[styles.emptyShots, { color: p.tertiary }]}>
            Senza screenshot: {empty.map((g) => g.label).join(', ')}.
          </Text>
        ) : null}

        <AdminSection
          title="Analitiche"
          icon="stats-chart-outline"
          subtitle={
            verified
              ? 'Valori salvati (creator_manual_analytics).'
              : 'Inserisci le analitiche e tocca «Approva verifica» per assegnare il badge.'
          }
        >
          {verified ? (
            <>
              <AdminRow label="Profile views" value={numberToField(c.analytics?.profile_views) || null} />
              <AdminRow label="Totale follower" value={numberToField(c.analytics?.total_followers) || null} />
              <AdminRow
                label="Engagement rate"
                value={c.analytics?.engagement_rate != null ? `${c.analytics.engagement_rate}%` : null}
                last
              />
            </>
          ) : (
            <>
              <AdminTextField
                label="Profile views"
                value={form.profile_views}
                onChangeText={(v) => setForm((f) => ({ ...f, profile_views: v }))}
                placeholder="0"
                keyboardType="number-pad"
              />
              <AdminTextField
                label="Totale follower"
                value={form.total_followers}
                onChangeText={(v) => setForm((f) => ({ ...f, total_followers: v }))}
                placeholder="0"
                keyboardType="number-pad"
              />
              <AdminTextField
                label="Engagement rate %"
                value={form.engagement_rate}
                onChangeText={(v) => setForm((f) => ({ ...f, engagement_rate: v }))}
                placeholder="0"
                keyboardType="decimal-pad"
                style={styles.lastField}
              />
            </>
          )}
        </AdminSection>

        <CreatorVideosReview key={c.id} creatorId={c.id} />
      </>
    );
  };

  const renderFooter = (c: VerificationCreator) => {
    const verified = !!c.creator_verified_at;
    const approving = action.isBusy(`approve:${c.id}`);
    const rejecting = action.isBusy(`reject:${c.id}`);
    return (
      <View>
        <View style={sharedStyles.actions}>
          <AdminButton
            label={verified ? 'Revoca verifica' : 'Rifiuta'}
            icon="close"
            tone="error"
            variant="outline"
            size="md"
            loading={rejecting}
            disabled={action.anyBusy && !rejecting}
            onPress={() => rejectFromDetail(c)}
            style={sharedStyles.grow}
          />
          {!verified ? (
            <AdminButton
              label="Approva verifica"
              icon="checkmark"
              tone="success"
              size="md"
              loading={approving}
              disabled={action.anyBusy && !approving}
              onPress={() => approveFromDetail(c)}
              style={sharedStyles.grow}
            />
          ) : null}
        </View>
        <AdminButton
          label="Scheda utente"
          icon="person-circle-outline"
          variant="soft"
          tone="neutral"
          size="sm"
          onPress={() => {
            const userId = c.id;
            closeDetail();
            // Attende la chiusura del foglio prima di aprire la scheda utente
            setTimeout(() => navigation.navigate('AdminUserDetail', { userId }), 350);
          }}
          style={styles.footerSecondary}
        />
      </View>
    );
  };

  const hasData = list.data !== null;

  return (
    <AdminScreen
      title="Verifica creator"
      subtitle={hasData ? `${counts.pending} da verificare · ${counts.verified} verificati` : undefined}
      scroll={false}
    >
      {hasData ? (
        <AdminListToolbar>
          <AdminSearchBar value={query} onChangeText={setQuery} placeholder="Cerca nome, username, email, nicchia…" />
          <AdminSegmented
            options={[
              { value: 'pending', label: 'Da verificare', count: counts.pending },
              { value: 'verified', label: 'Verificati', count: counts.verified },
              { value: 'all', label: 'Tutti', count: creators.length },
            ]}
            value={filter}
            onChange={setFilter}
          />
        </AdminListToolbar>
      ) : null}
      <AdminListBody
        items={visible}
        keyExtractor={(c) => c.id}
        renderItem={renderCreator}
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
        loadingText="Caricamento creator…"
        emptyText={
          query.trim()
            ? 'Nessun creator corrisponde alla ricerca.'
            : filter === 'pending'
              ? 'Nessun creator da verificare.'
              : filter === 'verified'
                ? 'Nessun creator verificato.'
                : 'Nessun creator trovato.'
        }
        emptyHint={
          !query.trim() ? 'Compaiono qui i creator che hanno completato l\'onboarding.' : undefined
        }
        emptyIcon="checkmark-done-circle-outline"
        extraData={action.busyKey}
      />

      <AdminSheet
        visible={sheetOpen}
        title={detail ? creatorName(detail) : 'Creator'}
        subtitle="Screenshot e analitiche"
        onClose={closeDetail}
        footer={detail ? renderFooter(detail) : undefined}
      >
        {detail ? (
          renderDetail(detail)
        ) : (
          <AdminEmpty text="Creator non più disponibile" icon="alert-circle-outline" />
        )}
      </AdminSheet>
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  inlineActions: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  inlineActionsRow: { marginTop: 0 },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
  },
  heroText: { flex: 1, marginLeft: theme.spacing.md },
  heroName: { ...theme.typography.title3, fontWeight: '700' },
  heroSub: { ...theme.typography.subheadline, marginTop: 2 },
  heroBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: theme.spacing.sm },
  shots: { gap: theme.spacing.sm, paddingVertical: theme.spacing.xs },
  emptyShots: {
    ...theme.typography.caption1,
    marginTop: -theme.spacing.xs,
    marginBottom: theme.spacing.md,
    paddingHorizontal: theme.spacing.xs,
  },
  lastField: { marginBottom: 0 },
  footerSecondary: { marginTop: theme.spacing.sm },
});
