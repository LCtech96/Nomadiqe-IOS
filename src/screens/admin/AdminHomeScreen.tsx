/**
 * Admin · Home del pannello admin nativo
 *
 * Stessi gruppi del pannello del sito (components/admin/admin-panel-layout.tsx):
 * Da approvare, Utenti, Ricavi, Messaggi, Crescita, Sistema + Verifiche e pagamenti,
 * Collaborazioni e chat (app/admin-panel/collaborations, app/admin-panel/chat).
 * Ogni voce apre la schermata nativa corrispondente (screens/admin/*; il gruppo Ricavi
 * apre le rotte revenue di screens/admin/revenue/*, P9 SPEC §9.2).
 * La coda "Richieste Cleaner" non è più nel menu (SPEC Q5: un cleaner è un jolly con un
 * servizio di pulizia); la schermata resta registrata nello stack.
 *
 * Contatori: solo per le code che le API admin restituiscono già filtrate e leggere
 * (post, commenti, link bio, link social, analytics creator, jolly,
 * messaggi host↔creator, assistenza aperta). Se una chiamata fallisce il contatore
 * non viene mostrato; se falliscono tutte compare un avviso.
 * In fondo "Apri sul sito" apre il pannello web come ripiego.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CommonActions, useFocusEffect } from '@react-navigation/native';

import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { adminGet, adminWebUrl, asArray, errorMessage, type AdminQuery } from '../../services/admin.service';
import type { AdminRouteProps, AdminStackParamList } from '../../types/navigation';
import type { RevenueRouteName } from '../../types/navigation.revenue';
import { useRevenueT, type RevenueT } from '../../i18n/revenue';
import {
  AdminCountBadge,
  AdminGroupTitle,
  AdminListItem,
  AdminNotice,
  AdminScreen,
  AdminSection,
  AdminStatGrid,
  openInBrowser,
  useAdminPalette,
  useIsAdmin,
  type AdminIconName,
} from './components/AdminUI';

// ─────────────────────────────────────────────────────────────────────────────
// Contatori delle code
// ─────────────────────────────────────────────────────────────────────────────

type CountKey =
  | 'posts'
  | 'comments'
  | 'bioLinks'
  | 'socialLinks'
  | 'analytics'
  | 'jolly'
  | 'hostCreator'
  | 'support';

interface CountSource {
  key: CountKey;
  path: string;
  query?: AdminQuery;
  /** Campo array della risposta da contare */
  field: string;
}

/** Route admin che restituiscono già solo gli elementi da gestire (in attesa / aperti). */
const COUNT_SOURCES: ReadonlyArray<CountSource> = [
  { key: 'posts', path: '/api/admin/posts', query: { status: 'pending' }, field: 'posts' },
  { key: 'comments', path: '/api/admin/comments', field: 'comments' },
  { key: 'bioLinks', path: '/api/admin/bio-links', query: { status: 'pending' }, field: 'items' },
  { key: 'socialLinks', path: '/api/admin/social-link-requests', query: { status: 'pending' }, field: 'items' },
  { key: 'analytics', path: '/api/admin/analytics-update-requests', query: { status: 'pending' }, field: 'items' },
  { key: 'jolly', path: '/api/admin/jolly-pending-approval', field: 'jollies' },
  { key: 'hostCreator', path: '/api/admin/host-creator-messages', field: 'messages' },
  { key: 'support', path: '/api/admin/support', query: { status: 'open' }, field: 'requests' },
];

const APPROVE_KEYS: ReadonlyArray<CountKey> = ['posts', 'comments', 'bioLinks', 'socialLinks', 'analytics', 'jolly'];
const MESSAGE_KEYS: ReadonlyArray<CountKey> = ['hostCreator', 'support'];

/** Ricarica silenziosa al ritorno sulla schermata solo se i contatori hanno più di 10 secondi. */
const FOCUS_RELOAD_MIN_MS = 10_000;

// ─────────────────────────────────────────────────────────────────────────────
// Menu (stessi gruppi del sito)
// ─────────────────────────────────────────────────────────────────────────────

/** Schermate admin senza parametri raggiungibili dal menu. */
type AdminMenuRoute = Exclude<keyof AdminStackParamList, 'AdminHome' | 'AdminUserDetail' | 'AdminSupportThread'>;

/** Rotte revenue del gruppo Ricavi (P9; parametri facoltativi: le schermate leggono route.params?.x). */
type RevenueMenuRoute = Extract<
  RevenueRouteName,
  'AdminRevenue' | 'AdminRevenueSettings' | 'AdminDeposits' | 'AdminDues' | 'AdminLedger' | 'AdminRevenueAudit'
>;

interface MenuItem {
  title: string;
  subtitle: string;
  icon: AdminIconName;
  /** Schermata nativa */
  route?: AdminMenuRoute | RevenueMenuRoute;
  /** In alternativa: pagina del sito da aprire nel browser */
  webPath?: string;
  countKey?: CountKey;
}

interface MenuGroup {
  id: string;
  title: string;
  color: string;
  items: ReadonlyArray<MenuItem>;
}

const GROUPS: ReadonlyArray<MenuGroup> = [
  {
    id: 'approvare',
    title: 'Da approvare',
    color: theme.colors.success,
    items: [
      {
        route: 'AdminHostPending',
        title: 'Host in attesa di sblocco',
        subtitle: 'Onboarding completato: sblocca dashboard host e KOL&BED',
        icon: 'home-outline',
      },
      {
        route: 'AdminJollyPending',
        title: 'Jolly in attesa di approvazione',
        subtitle: 'Approva l\'accesso alla dashboard jolly',
        icon: 'construct-outline',
        countKey: 'jolly',
      },
      {
        route: 'AdminPropertyMedia',
        title: 'Foto strutture host',
        subtitle: 'Immagini caricate dagli host in attesa di approvazione',
        icon: 'images-outline',
      },
      {
        route: 'AdminPosts',
        title: 'Approvazione post',
        subtitle: 'Post in attesa di pubblicazione',
        icon: 'newspaper-outline',
        countKey: 'posts',
      },
      {
        route: 'AdminComments',
        title: 'Approvazione commenti',
        subtitle: 'Commenti e punti assegnati dopo l\'approvazione',
        icon: 'chatbox-ellipses-outline',
        countKey: 'comments',
      },
      {
        route: 'AdminBioLinks',
        title: 'Link nella bio',
        subtitle: 'Link inseriti nelle bio da approvare',
        icon: 'link-outline',
        countKey: 'bioLinks',
      },
      {
        route: 'AdminSocialLinkRequests',
        title: 'Richieste link social',
        subtitle: 'Host che chiedono i social di un creator',
        icon: 'share-social-outline',
        countKey: 'socialLinks',
      },
      {
        route: 'AdminCreatorAnalytics',
        title: 'Richieste analytics creator',
        subtitle: 'Modifiche al conteggio follower / following',
        icon: 'stats-chart-outline',
        countKey: 'analytics',
      },
    ],
  },
  {
    id: 'verifiche',
    title: 'Verifiche e pagamenti',
    color: theme.colors.system.purple,
    items: [
      {
        route: 'AdminCreatorVerification',
        title: 'Verifica creator',
        subtitle: 'Profili creator da verificare',
        icon: 'checkmark-done-circle-outline',
      },
      {
        route: 'AdminPaymentActivation',
        title: 'Attivazione pagamenti',
        subtitle: 'Sblocca o revoca i pagamenti degli utenti',
        icon: 'card-outline',
      },
    ],
  },
  {
    id: 'utenti',
    title: 'Utenti',
    color: theme.colors.primary.blue,
    items: [
      {
        route: 'AdminUsers',
        title: 'Utenti registrati',
        subtitle: 'Cerca, verifica e gestisci ogni profilo',
        icon: 'people-outline',
      },
      {
        route: 'AdminApprovedIncomplete',
        title: 'Onboarding da completare',
        subtitle: 'Utenti approvati che non hanno finito: invia un sollecito',
        icon: 'hourglass-outline',
      },
      {
        route: 'AdminWaitlist',
        title: 'Waitlist',
        subtitle: 'Richieste in attesa ed email personalizzate',
        icon: 'list-outline',
      },
      {
        route: 'AdminRoleVisibility',
        title: 'Visibilità ruoli',
        subtitle: 'Mostra o nascondi i ruoli in waitlist e onboarding',
        icon: 'eye-outline',
      },
      {
        route: 'AdminCommissions',
        title: 'Commissioni per utente',
        subtitle: 'Piano pagamenti e override delle commissioni',
        icon: 'cash-outline',
      },
    ],
  },
  {
    id: 'messaggi',
    title: 'Messaggi',
    color: theme.colors.system.blue,
    items: [
      {
        route: 'AdminSupport',
        title: 'Richieste assistenza',
        subtitle: 'Leggi e rispondi agli utenti',
        icon: 'help-buoy-outline',
        countKey: 'support',
      },
      {
        route: 'AdminHostCreatorMessages',
        title: 'Messaggi Host ↔ Creator',
        subtitle: 'Approva o rifiuta con disclaimer personalizzato',
        icon: 'chatbubbles-outline',
        countKey: 'hostCreator',
      },
      {
        route: 'AdminInvites',
        title: 'Invita host',
        subtitle: 'Invia un invito via email',
        icon: 'mail-outline',
      },
    ],
  },
  {
    id: 'collaborazioni',
    title: 'Collaborazioni e chat',
    color: theme.colors.primary.pink,
    items: [
      {
        route: 'AdminCollaborations',
        title: 'Collaborazioni',
        subtitle: 'Tutte le collaborazioni host ↔ creator, con override',
        icon: 'briefcase-outline',
      },
      {
        route: 'AdminChat',
        title: 'Chat tra utenti',
        subtitle: 'Leggi la conversazione tra due utenti (chat sospette)',
        icon: 'chatbubble-ellipses-outline',
      },
    ],
  },
  {
    id: 'crescita',
    title: 'Crescita',
    color: theme.colors.warning,
    items: [
      {
        route: 'AdminReferrals',
        title: 'Referral (inviti)',
        subtitle: 'Inviti host/creator: waitlist e completamento onboarding',
        icon: 'gift-outline',
      },
      {
        route: 'AdminHostReferralLinks',
        title: 'Link prenotazione host',
        subtitle: 'Link tracciabili host → creator e ospiti',
        icon: 'pricetags-outline',
      },
      {
        route: 'AdminHostsByReferral',
        title: 'Host iscritti tramite invito',
        subtitle: 'Avanzamento degli host arrivati via referral',
        icon: 'person-add-outline',
      },
      {
        route: 'AdminBlog',
        title: 'Blog pagina iniziale',
        subtitle: 'Post visibili in fondo alla waitlist',
        icon: 'document-text-outline',
      },
    ],
  },
  {
    id: 'sistema',
    title: 'Sistema',
    color: '#8E8E93',
    items: [
      {
        route: 'AdminResendEvents',
        title: 'Monitoraggio email (Resend)',
        subtitle: 'Invii, consegne, bounce, aperture e click',
        icon: 'pulse-outline',
      },
      {
        route: 'AdminDebugEmail',
        title: 'Debug email',
        subtitle: 'Configurazione Resend e invio di test agli admin',
        icon: 'bug-outline',
      },
    ],
  },
];

/** Gruppo "Ricavi" (P9): testi da i18n/revenue/admin.ts, inserito dopo "Utenti" come nel sito. */
function revenueGroup(t: RevenueT): MenuGroup {
  return {
    id: 'ricavi',
    title: t('admin.revenueTitle'),
    color: theme.colors.system.green,
    items: [
      { route: 'AdminRevenue', title: t('admin.revenueTitle'), subtitle: t('admin.revenueSubtitle'), icon: 'wallet-outline' },
      {
        route: 'AdminRevenueSettings',
        title: t('admin.settingsTitle'),
        subtitle: t('admin.settingsSubtitle'),
        icon: 'options-outline',
      },
      {
        route: 'AdminDeposits',
        title: t('admin.depositsTitle'),
        subtitle: t('admin.depositsSubtitle'),
        icon: 'shield-checkmark-outline',
      },
      { route: 'AdminDues', title: t('admin.duesTitle'), subtitle: t('admin.duesSubtitle'), icon: 'receipt-outline' },
      { route: 'AdminLedger', title: t('admin.ledgerTitle'), subtitle: t('admin.ledgerSubtitle'), icon: 'list-outline' },
      {
        route: 'AdminRevenueAudit',
        title: t('admin.auditTitle'),
        subtitle: t('admin.auditSubtitle'),
        icon: 'document-text-outline',
      },
    ],
  };
}

function sumCounts(counts: Partial<Record<CountKey, number>>, keys: ReadonlyArray<CountKey>): number | null {
  let total = 0;
  let any = false;
  for (const k of keys) {
    const v = counts[k];
    if (typeof v === 'number') {
      total += v;
      any = true;
    }
  }
  return any ? total : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Schermata
// ─────────────────────────────────────────────────────────────────────────────

export default function AdminHomeScreen({ navigation }: AdminRouteProps<'AdminHome'>) {
  const p = useAdminPalette();
  const isAdmin = useIsAdmin();
  const { user, profile } = useAuth();
  const revenueT = useRevenueT();

  const groups = useMemo<ReadonlyArray<MenuGroup>>(() => {
    const at = GROUPS.findIndex((g) => g.id === 'utenti') + 1;
    return [...GROUPS.slice(0, at), revenueGroup(revenueT), ...GROUPS.slice(at)];
  }, [revenueT]);

  const [counts, setCounts] = useState<Partial<Record<CountKey, number>>>({});
  const [countsLoading, setCountsLoading] = useState(true);
  const [countsError, setCountsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const requestId = useRef(0);
  const mounted = useRef(true);
  const lastLoadAt = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const loadCounts = useCallback(async () => {
    if (!isAdmin) {
      setCountsLoading(false);
      return;
    }
    const id = ++requestId.current;
    const results = await Promise.allSettled(
      COUNT_SOURCES.map((source) =>
        adminGet<Record<string, unknown> | null>(source.path, source.query).then(
          (res) => asArray(res ? res[source.field] : null).length
        )
      )
    );
    if (!mounted.current || id !== requestId.current) return;

    const next: Partial<Record<CountKey, number>> = {};
    let failures = 0;
    let firstError: unknown = null;
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        next[COUNT_SOURCES[i].key] = result.value;
      } else {
        failures += 1;
        if (firstError === null) firstError = result.reason;
      }
    });
    if (failures > 0) {
      console.warn(`[admin-home] ${failures}/${results.length} contatori non caricati:`, (firstError as Error)?.message);
    }
    setCounts(next);
    setCountsError(
      failures === results.length ? errorMessage(firstError, 'Impossibile caricare i contatori.') : null
    );
    setCountsLoading(false);
    lastLoadAt.current = Date.now();
  }, [isAdmin]);

  // Al primo ingresso e quando si torna da una sezione (contatori aggiornati dopo approva/rifiuta)
  useFocusEffect(
    useCallback(() => {
      if (lastLoadAt.current === 0 || Date.now() - lastLoadAt.current > FOCUS_RELOAD_MIN_MS) {
        void loadCounts();
      }
    }, [loadCounts])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadCounts();
    if (mounted.current) setRefreshing(false);
  };

  const openItem = (item: MenuItem) => {
    if (item.route) {
      navigation.dispatch(CommonActions.navigate(item.route));
    } else if (item.webPath) {
      void openInBrowser(adminWebUrl(item.webPath));
    }
  };

  const approveTotal = sumCounts(counts, APPROVE_KEYS);
  const messagesTotal = sumCounts(counts, MESSAGE_KEYS);
  const statValue = (v: number | null) => (v !== null ? v : countsLoading ? '…' : '—');
  const displayName = (profile?.full_name || '').trim() || 'Admin';

  return (
    <AdminScreen
      title="Pannello admin"
      subtitle="Moderazione, utenti, assistenza, email"
      onRefresh={onRefresh}
      refreshing={refreshing}
    >
      {/* Riepilogo */}
      <View style={[styles.hero, { backgroundColor: p.card }]}>
        <View style={styles.heroTop}>
          <View style={[styles.heroIcon, { backgroundColor: `${theme.colors.primary.blue}1F` }]}>
            <Ionicons name="shield-checkmark" size={24} color={theme.colors.primary.blue} />
          </View>
          <View style={styles.heroText}>
            <Text style={[styles.heroTitle, { color: p.text }]} numberOfLines={1}>
              Ciao, {displayName}
            </Text>
            <Text style={[styles.heroSubtitle, { color: p.secondary }]} numberOfLines={1}>
              {user?.email ?? ''}
            </Text>
          </View>
        </View>
        <AdminStatGrid
          style={styles.heroStats}
          items={[
            {
              label: 'Da approvare',
              value: statValue(approveTotal),
              tone: approveTotal ? 'warning' : undefined,
              icon: 'checkmark-circle-outline',
            },
            {
              label: 'Messaggi da gestire',
              value: statValue(messagesTotal),
              tone: messagesTotal ? 'info' : undefined,
              icon: 'mail-unread-outline',
            },
          ]}
        />
      </View>

      {countsError ? (
        <AdminNotice tone="warning" title="Contatori non disponibili">
          {countsError}
        </AdminNotice>
      ) : null}

      {/* Gruppi come nel pannello del sito */}
      {groups.map((group) => {
        const groupKeys = group.items
          .map((it) => it.countKey)
          .filter((k): k is CountKey => k !== undefined);
        const groupTotal = groupKeys.length > 0 ? sumCounts(counts, groupKeys) : null;
        return (
          <View key={group.id}>
            <AdminGroupTitle right={groupTotal ? <AdminCountBadge count={groupTotal} tone="warning" /> : null}>
              {group.title}
            </AdminGroupTitle>
            <AdminSection padded={false}>
              {group.items.map((item, idx) => (
                <AdminListItem
                  key={item.route ?? item.webPath ?? item.title}
                  icon={item.icon}
                  iconColor={group.color}
                  title={item.title}
                  subtitle={item.subtitle}
                  count={item.countKey ? counts[item.countKey] : undefined}
                  onPress={() => openItem(item)}
                  chevron={!item.webPath}
                  right={
                    item.webPath ? <Ionicons name="open-outline" size={18} color={p.tertiary} /> : undefined
                  }
                  last={idx === group.items.length - 1}
                />
              ))}
            </AdminSection>
          </View>
        );
      })}

      {/* Ripiego: pannello del sito nel browser */}
      <TouchableOpacity
        style={styles.footerLink}
        onPress={() => {
          void openInBrowser(adminWebUrl());
        }}
        activeOpacity={0.6}
        accessibilityRole="link"
      >
        <Ionicons name="globe-outline" size={16} color={p.accent} />
        <Text style={[styles.footerLinkText, { color: p.accent }]}>Apri sul sito</Text>
      </TouchableOpacity>
      <Text style={[styles.footerHint, { color: p.tertiary }]}>
        Il pannello completo resta disponibile anche su nomadiqe.com
      </Text>
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: theme.borderRadius['2xl'],
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.sm,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center' },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroText: { flex: 1, marginLeft: theme.spacing.md },
  heroTitle: { ...theme.typography.headline, fontWeight: '700' },
  heroSubtitle: { ...theme.typography.footnote, marginTop: 2 },
  heroStats: { marginTop: theme.spacing.md, marginBottom: 0 },
  footerLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: theme.spacing.xl,
    paddingVertical: theme.spacing.sm,
  },
  footerLinkText: { ...theme.typography.subheadline, fontWeight: '600' },
  footerHint: { ...theme.typography.caption1, textAlign: 'center', marginTop: 2 },
});
