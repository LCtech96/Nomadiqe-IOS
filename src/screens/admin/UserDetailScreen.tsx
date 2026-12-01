/**
 * Admin · Scheda utente
 *
 * Porting del dettaglio utente di components/admin/users-panel.tsx (HostDetails,
 * CreatorDetails, dettaglio generico) e di components/admin/admin-host-quick-panel.tsx
 * (contatti diretti ed email pronte per l'host). Raggiungibile dalla lista utenti e da tutte
 * le altre sezioni admin (host in attesa, media strutture, post, commenti...).
 *
 * API usate:
 *  - GET    /api/admin/user-details/{userId} → profilo completo, strutture, preferenze KOL&BED,
 *    offerta sito, ultima richiesta di sblocco, onboarding creator, social, analytics inserite.
 *  - PATCH  /api/admin/users { userId, features } → toggle funzione per ruolo.
 *  - PATCH  /api/admin/users { userId, structureLevel } → livello struttura host.
 *  - POST   /api/payment-activation/approve { requestId, userId } → sblocco host (+ email).
 *  - POST   /api/admin/payment-activation/revoke { userId } → revoca sblocco.
 *  - POST   /api/admin/creator-verification { creatorId, action } → verifica / revoca creator.
 *  - POST   /api/admin/nudge-creator-step { creatorId, step, adminNote? } → sollecito di una fase.
 *  - POST   /api/admin/waitlist/send-email { email, subject, body } → sollecito generico creator.
 *  - POST   /api/admin/send-email { userId, subject, message } → email dall'admin.
 *  - POST   /api/admin/kol-bed-access { userId, unlocked } → accesso beta KOL&BED (host/creator).
 *  - DELETE/PATCH /api/admin/manage-images, POST /api/admin/upload-image → immagini (ManagedImageGrid).
 *  - /api/admin/users/{id}/commission-overrides → commissioni (CommissionOverridesSheet).
 *  - /api/admin/creator-videos → video Instagram del creator (CreatorVideosReview).
 *  - DELETE /api/admin/users { userId } → eliminazione definitiva.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { Avatar } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import {
  adminDelete,
  adminGet,
  adminPatch,
  adminPost,
  adminWebUrl,
  asArray,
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
  AdminNotice,
  AdminPromptModal,
  AdminRow,
  AdminScreen,
  AdminSection,
  confirmAlert,
  openInBrowser,
  useAdminAction,
  useAdminList,
  useAdminPalette,
  type AdminTone,
} from './components/AdminUI';
import { CreatorVideosReview } from './approvals-users-onboarding/CreatorVideosReview';
import {
  EmailComposeModal,
  LevelPicker,
  RoleBadge,
  SwitchRow,
  emitUserPatch,
  ensureHttp,
  getAdminRoleFeatures,
  normRole,
  openMail,
  openTel,
  openWhatsApp,
  phoneDigits,
  roleLabel,
  stringArray,
  userDisplayName,
  userStatus,
  usersStyles,
  type EmailTemplate,
  type FeatureColumn,
  type FeatureDef,
} from './users/UsersShared';
import { ManagedImageGrid } from './users/ManagedImageGrid';
import { COMMISSION_ROLES, CommissionOverridesSheet } from './users/CommissionOverrides';

// ─────────────────────────────────────────────────────────────────────────────
// Tipi (risposta di /api/admin/user-details/{userId})
// ─────────────────────────────────────────────────────────────────────────────

interface FullProfile extends Partial<Record<FeatureColumn, boolean | null>> {
  id: string;
  email?: string | null;
  phone_number?: string | null;
  full_name?: string | null;
  username?: string | null;
  role?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  residence_address?: string | null;
  residence_city?: string | null;
  residence_country?: string | null;
  onboarding_completed?: boolean | null;
  /** Numero per gli host, chiave della fase per i creator */
  onboarding_step?: number | string | null;
  payment_activation_approved?: boolean | null;
  creator_verified_at?: string | null;
  structure_level?: number | null;
  host_level?: string | null;
  creator_level?: string | null;
  host_payment_model?: string | null;
  link_only_path?: string | null;
  kol_bed_beta_unlocked?: boolean | null;
  jolly_approval_status?: string | null;
  profile_gallery_urls?: unknown;
  created_at?: string | null;
  updated_at?: string | null;
  [key: string]: unknown;
}

interface PropertyRow {
  id: string;
  name?: string | null;
  title?: string | null;
  description?: string | null;
  property_type?: string | null;
  city?: string | null;
  country?: string | null;
  max_guests?: number | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  amenities?: unknown;
  images?: unknown;
  media_urls?: unknown;
  is_active?: boolean | null;
  created_at?: string | null;
}

interface HostPrefs {
  kolbed_tier?: string | null;
  structure_type?: string | null;
  preferred_niches?: unknown;
  preferred_platforms?: unknown;
  paid_collaboration?: boolean | null;
  required_videos?: number | null;
  required_posts?: number | null;
  required_stories?: number | null;
  [key: string]: unknown;
}

interface WebsiteOffer {
  notes?: string | null;
  status?: string | null;
  updated_at?: string | null;
}

interface PaymentRequest {
  id: string;
  status?: string | null;
  created_at?: string | null;
  reviewed_at?: string | null;
}

interface CreatorOnboarding {
  kol_bed_level?: string | null;
  niche?: string | null;
  [key: string]: unknown;
}

interface SocialAccount {
  platform: string;
  username: string;
  url?: string | null;
}

interface ManualAnalytics {
  profile_views?: number | null;
  total_followers?: number | null;
  engagement_rate?: number | null;
  total_reach?: number | null;
}

interface UserDetails {
  profile: FullProfile | null;
  properties: PropertyRow[];
  hostPrefs: HostPrefs | null;
  websiteOffer: WebsiteOffer | null;
  paymentRequest: PaymentRequest | null;
  creatorOnboarding: CreatorOnboarding | null;
  socialAccounts: SocialAccount[];
  manualAnalytics: ManualAnalytics | null;
}

type RawDetails = {
  profile?: FullProfile | null;
  properties?: unknown;
  hostPrefs?: HostPrefs | null;
  websiteOffer?: WebsiteOffer | null;
  paymentRequest?: PaymentRequest | null;
  creatorOnboarding?: CreatorOnboarding | null;
  socialAccounts?: unknown;
  manualAnalytics?: ManualAnalytics | null;
};

function normalizeDetails(res: RawDetails | null | undefined): UserDetails {
  return {
    profile: res?.profile ?? null,
    properties: asArray<PropertyRow>(res?.properties),
    hostPrefs: res?.hostPrefs ?? null,
    websiteOffer: res?.websiteOffer ?? null,
    paymentRequest: res?.paymentRequest ?? null,
    creatorOnboarding: res?.creatorOnboarding ?? null,
    socialAccounts: asArray<SocialAccount>(res?.socialAccounts),
    manualAnalytics: res?.manualAnalytics ?? null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Etichette (lib/i18n/translations.ts del sito)
// ─────────────────────────────────────────────────────────────────────────────

const TIER_LABELS: Record<string, string> = {
  free_7: '7 notti - 100% GRATUITO',
  discount_28: '28 notti - 50% sconto',
  cleaning_14: '14 notti - Solo spese di pulizia',
};

const STRUCTURE_LABELS: Record<string, string> = {
  basic: 'Basic (<45 m², 1 bagno, no piscina)',
  medium: 'Medium (50+ m², 2+ bagni)',
  luxury: 'Luxury (alto livello, piscina/jacuzzi)',
};

const CREATOR_STEPS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'profile', label: '1. Profilo & galleria estetica' },
  { key: 'social', label: '2. Account social' },
  { key: 'structure', label: '3. Livello KOL & struttura' },
  { key: 'collab_rates', label: '4. Tariffe collaborazione' },
  { key: 'vetrina', label: '5. Vetrina & analytics' },
  { key: 'disclaimer', label: '6. Disclaimer & conferma' },
];

const ANALYTICS_FIELDS: ReadonlyArray<{ field: string; label: string }> = [
  { field: 'analytics_screenshot_urls', label: 'Panoramica analytics' },
  { field: 'analytics_90_days_urls', label: 'Analytics 90 giorni' },
  { field: 'analytics_30_days_urls', label: 'Analytics 30 giorni' },
  { field: 'analytics_7_days_urls', label: 'Analytics 7 giorni' },
  { field: 'views_pie_chart_urls', label: 'Torta visualizzazioni' },
  { field: 'accounts_reached_urls', label: 'Account raggiunti' },
  { field: 'reels_content_urls', label: 'Reels' },
  { field: 'posts_content_urls', label: 'Post' },
  { field: 'stories_content_urls', label: 'Storie' },
  { field: 'profile_activity_urls', label: 'Attività profilo' },
  { field: 'profile_visits_urls', label: 'Visite profilo' },
  { field: 'external_links_taps_urls', label: 'Link esterni' },
  { field: 'audience_demographics_30_urls', label: 'Demografici 30gg' },
  { field: 'audience_demographics_7_urls', label: 'Demografici 7gg' },
];

function tierLabel(k?: string | null): string | null {
  if (!k) return null;
  return TIER_LABELS[k] ?? k;
}

function structureTypeLabel(k?: string | null): string | null {
  if (!k) return null;
  return STRUCTURE_LABELS[k] ?? k;
}

interface WebsiteNotes {
  source?: string;
  offerChoice?: string;
  websiteDetails?: { website_url?: string; instagram?: string };
}

function parseWebsiteNotes(notes?: string | null): WebsiteNotes | null {
  if (!notes) return null;
  try {
    const parsed: unknown = JSON.parse(notes);
    return parsed && typeof parsed === 'object' ? (parsed as WebsiteNotes) : null;
  } catch {
    return null;
  }
}

function websiteChoiceLabel(n: WebsiteNotes | null): string | null {
  if (!n) return null;
  if (n.source === 'has_site') return 'Ha già un sito';
  if (n.source === 'not_interested' || n.source === 'offer_no_thanks') return 'Non interessato';
  if (n.source === 'learn_more') return 'Vuole saperne di più';
  if (n.offerChoice === 'not_interested') return 'Non interessato';
  if (n.offerChoice === 'learn_more') return 'Vuole saperne di più';
  return null;
}

function joinList(value: unknown): string | null {
  const arr = stringArray(value);
  return arr.length > 0 ? arr.join(', ') : null;
}

function socialUrl(s: SocialAccount): string {
  if (s.url) return ensureHttp(s.url);
  const u = (s.username || '').trim();
  if (/^https?:\/\//i.test(u)) return u;
  return `https://${s.platform}.com/${u.replace(/^@/, '')}`;
}

/** Stato sblocco host (HostDetails del sito). */
function unlockState(isApproved: boolean, paymentStatus?: string | null): { label: string; tone: AdminTone } {
  if (isApproved) return { label: 'Sbloccato', tone: 'success' };
  if (paymentStatus === 'not_interested') return { label: 'Non interessato al sito', tone: 'error' };
  if (paymentStatus === 'pending') return { label: 'In attesa di approvazione', tone: 'warning' };
  return { label: 'Non sbloccato', tone: 'neutral' };
}

/** Modelli email per l'host (admin-host-quick-panel del sito). */
function hostTemplates(name: string, property: PropertyRow | null, onboardingDone: boolean): EmailTemplate[] {
  const propertyName = (property?.name || property?.title || '').trim() || 'la tua struttura';
  const quoted = property ? `"${propertyName}"` : propertyName;
  const actionLink =
    onboardingDone && property ? adminWebUrl(`/properties/${property.id}/manage`) : adminWebUrl('/onboarding');
  const propertyLink = property ? adminWebUrl(`/properties/${property.id}`) : adminWebUrl('/');
  return [
    {
      key: 'photos',
      label: 'Struttura in revisione: carica le foto',
      subject: 'La tua struttura su Nomadiqe è in revisione',
      body:
        `Ciao ${name},\n\nla tua struttura ${quoted} è in fase di revisione. ` +
        'Per completarla e pubblicarla abbiamo bisogno che carichi le foto della struttura (almeno 5 foto luminose e di buona qualità).\n\n' +
        `Puoi caricarle da qui: ${actionLink}\n\nGrazie,\nIl team Nomadiqe`,
    },
    {
      key: 'profile',
      label: 'Profilo in revisione: completa i dati',
      subject: 'Il tuo profilo Nomadiqe è in revisione',
      body:
        `Ciao ${name},\n\nil tuo profilo e la tua struttura ${quoted} sono in fase di revisione. ` +
        'Per completare l\'attivazione ti chiediamo di completare le informazioni mancanti (foto, descrizione, servizi e dati della struttura).\n\n' +
        `Puoi completarle da qui: ${actionLink}\n\nGrazie,\nIl team Nomadiqe`,
    },
    {
      key: 'approved',
      label: 'Struttura approvata e online',
      subject: 'La tua struttura è online su Nomadiqe',
      body:
        `Ciao ${name},\n\nottime notizie: la tua struttura ${quoted} è stata approvata ed è visibile su Nomadiqe.\n\n` +
        `Eccola: ${propertyLink}\n\nGrazie,\nIl team Nomadiqe`,
    },
  ];
}

function propertyImages(prop: PropertyRow): { urls: string[]; field: 'images' | 'media_urls' } {
  // L'API oggi seleziona media_urls; se in futuro restituisce anche images si usa quello
  if (Array.isArray(prop.images)) return { urls: stringArray(prop.images), field: 'images' };
  return { urls: stringArray(prop.media_urls), field: 'media_urls' };
}

// ─────────────────────────────────────────────────────────────────────────────
// Schermata
// ─────────────────────────────────────────────────────────────────────────────

export default function UserDetailScreen({ navigation, route }: AdminRouteProps<'AdminUserDetail'>) {
  const userId = route.params?.userId ?? '';
  const p = useAdminPalette();
  const { user: authUser } = useAuth();
  const adminEmail = authUser?.email ?? null;
  const action = useAdminAction();
  const { run, busyKey } = action;

  const [emailOpen, setEmailOpen] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [commissionsOpen, setCommissionsOpen] = useState(false);
  const [nudgeStep, setNudgeStep] = useState<{ key: string; label: string } | null>(null);
  const [nudgeSending, setNudgeSending] = useState(false);

  const list = useAdminList<UserDetails>(
    async () => {
      const res = await adminGet<RawDetails>(`/api/admin/user-details/${encodeURIComponent(userId)}`);
      return normalizeDetails(res);
    },
    [userId]
  );
  const { setData } = list;

  const details = list.data;
  const profile = details?.profile ?? null;
  const role = normRole(profile?.role);
  const isHost = role === 'host';
  const isCreator = role === 'creator';
  const name = profile ? userDisplayName(profile) : 'Scheda utente';
  const firstName = (profile?.full_name || profile?.username || '').trim();

  /** Aggiorna il profilo in locale e avvisa le liste aperte. */
  const patchProfile = useCallback(
    (changes: Record<string, unknown>) => {
      setData((d) => (d && d.profile ? { ...d, profile: { ...d.profile, ...changes } as FullProfile } : d));
      emitUserPatch(userId, changes);
    },
    [setData, userId]
  );

  const features: ReadonlyArray<FeatureDef> = useMemo(
    () => getAdminRoleFeatures(profile?.role, adminEmail),
    [profile?.role, adminEmail]
  );

  // ── Azioni host ───────────────────────────────────────────────────────────

  const unlockHost = () => {
    confirmAlert(
      'Sbloccare questo host?',
      'L\'host riceverà l\'email di conferma e avrà accesso completo (dashboard attiva).',
      () => {
        void run('unlock', async () => {
          const res = await adminPost<{ success?: boolean; emailSent?: boolean }>('/api/payment-activation/approve', {
            requestId: details?.paymentRequest?.id,
            userId,
          });
          // Lo sblocco lato server attiva anche Dashboard e completa l'onboarding
          patchProfile({ payment_activation_approved: true, dashboard_enabled: true, onboarding_completed: true });
          setData((d) =>
            d && d.paymentRequest ? { ...d, paymentRequest: { ...d.paymentRequest, status: 'approved' } } : d
          );
          Alert.alert(
            'Host sbloccato',
            res?.emailSent === true
              ? 'L\'host ha ricevuto l\'email di conferma e ora ha accesso completo.'
              : 'Accesso aggiornato. Se l\'email di conferma non è partita, controlla RESEND e riprova.'
          );
        });
      },
      { confirmLabel: 'Sblocca' }
    );
  };

  const revokeHost = () => {
    confirmAlert(
      'Revocare lo sblocco?',
      'L\'host perde l\'accesso completo e la Dashboard viene disattivata.',
      () => {
        void run('revoke', async () => {
          await adminPost('/api/admin/payment-activation/revoke', { userId });
          patchProfile({ payment_activation_approved: false, dashboard_enabled: false });
          setData((d) =>
            d && d.paymentRequest && d.paymentRequest.status === 'approved'
              ? { ...d, paymentRequest: { ...d.paymentRequest, status: 'rejected' } }
              : d
          );
          Alert.alert('Revocato', 'Accesso revocato.');
        });
      },
      { confirmLabel: 'Revoca', destructive: true }
    );
  };

  const changeLevel = (level: number | null) => {
    void run('level', async () => {
      await adminPatch('/api/admin/users', { userId, structureLevel: level });
      patchProfile({ structure_level: level });
    });
  };

  // ── Azioni creator ────────────────────────────────────────────────────────

  const approveCreator = () => {
    confirmAlert(
      'Approvare questo creator?',
      'Il profilo viene verificato e il creator riceve un\'email di conferma.',
      () => {
        void run('creator:approve', async () => {
          await adminPost('/api/admin/creator-verification', { creatorId: userId, action: 'approve' });
          patchProfile({ creator_verified_at: new Date().toISOString() });
          Alert.alert('Creator approvato', 'Il creator è stato verificato.');
        });
      },
      { confirmLabel: 'Approva' }
    );
  };

  const rejectCreator = (verified: boolean) => {
    confirmAlert(
      verified ? 'Revocare la verifica?' : 'Rifiutare il creator?',
      'La verifica del creator viene rimossa.',
      () => {
        void run('creator:reject', async () => {
          await adminPost('/api/admin/creator-verification', { creatorId: userId, action: 'reject' });
          patchProfile({ creator_verified_at: null });
          Alert.alert('Creator rifiutato', 'Verifica rimossa.');
        });
      },
      { confirmLabel: verified ? 'Revoca' : 'Rifiuta', destructive: true }
    );
  };

  const sendStepNudge = async (note: string) => {
    if (!nudgeStep) return;
    const step = nudgeStep;
    setNudgeSending(true);
    try {
      const res = await run(`nudge:${step.key}`, () =>
        adminPost('/api/admin/nudge-creator-step', {
          creatorId: userId,
          step: step.key,
          adminNote: note || undefined,
        })
      );
      if (res !== undefined) {
        setNudgeStep(null);
        Alert.alert('Email inviata', `Sollecito "${step.label}" inviato al creator.`);
      }
    } finally {
      setNudgeSending(false);
    }
  };

  const sendGenericNudge = () => {
    const email = (profile?.email || '').trim();
    if (!email) return;
    confirmAlert(
      'Inviare il sollecito?',
      `Il creator riceverà un'email che ricorda di completare il profilo (${email}).`,
      () => {
        void run('nudge:generic', async () => {
          await adminPost('/api/admin/waitlist/send-email', {
            email,
            subject: 'Nomadiqe – Completa il tuo profilo Creator',
            body:
              `Ciao ${firstName},\n\nti scriviamo per ricordarti che il tuo profilo Creator su Nomadiqe non è ancora completato.\n\n` +
              'Accedi a nomadiqe.com per completare la registrazione e sbloccare tutte le funzionalità.\n\nA presto,\nIl Team Nomadiqe',
          });
          Alert.alert('Sollecito inviato', `Email inviata a ${email}`);
        });
      },
      { confirmLabel: 'Invia' }
    );
  };

  // ── Azioni comuni ─────────────────────────────────────────────────────────

  const toggleFeature = (f: FeatureDef, value: boolean) => {
    void run(`toggle:${f.column}`, async () => {
      await adminPatch('/api/admin/users', { userId, features: { [f.column]: value } });
      const changes: Record<string, unknown> = { [f.column]: value };
      // Come l'API: attivare una funzione a un host con onboarding inviato (step >= 6) lo completa
      const step = Number(profile?.onboarding_step ?? 0);
      if (isHost && value && profile?.onboarding_completed !== true && Number.isFinite(step) && step >= 6) {
        changes.onboarding_completed = true;
      }
      patchProfile(changes);
    });
  };

  const toggleKolBed = (unlocked: boolean) => {
    void run('kolbed', async () => {
      const res = await adminPost<{ user?: { kol_bed_beta_unlocked?: boolean | null } }>('/api/admin/kol-bed-access', {
        userId,
        unlocked,
      });
      const next = res?.user?.kol_bed_beta_unlocked;
      patchProfile({ kol_bed_beta_unlocked: typeof next === 'boolean' ? next : unlocked });
    });
  };

  const sendEmail = async (subject: string, message: string) => {
    setSendingEmail(true);
    try {
      const res = await run(
        'email',
        () => adminPost<{ success?: boolean }>('/api/admin/send-email', { userId, subject, message }),
        { errorFallback: 'Invio non riuscito.' }
      );
      if (res !== undefined) {
        setEmailOpen(false);
        Alert.alert('Email inviata', `Messaggio inviato a ${profile?.email || name}.`);
      }
    } finally {
      setSendingEmail(false);
    }
  };

  const deleteUser = () => {
    confirmAlert(
      'Eliminare utente?',
      `Eliminerai definitivamente ${name}: account, profilo e dati correlati. Questa azione non può essere annullata.`,
      () => {
        void run('delete', async () => {
          await adminDelete('/api/admin/users', { userId });
          emitUserPatch(userId, null);
          Alert.alert('Utente eliminato', 'L\'utente è stato rimosso dal database.');
          if (navigation.canGoBack()) navigation.goBack();
        });
      },
      { confirmLabel: 'Elimina definitivamente', destructive: true }
    );
  };

  const updateCreatorImages = (field: string, urls: string[]) => {
    setData((d) =>
      d ? { ...d, creatorOnboarding: { ...(d.creatorOnboarding ?? {}), [field]: urls } as CreatorOnboarding } : d
    );
  };

  const updateProfileImages = (field: string, urls: string[]) => {
    setData((d) => (d && d.profile ? { ...d, profile: { ...d.profile, [field]: urls } as FullProfile } : d));
  };

  const updatePropertyImages = (propertyId: string, field: string, urls: string[]) => {
    setData((d) =>
      d
        ? {
            ...d,
            properties: d.properties.map((pr) =>
              pr.id === propertyId ? ({ ...pr, [field]: urls } as PropertyRow) : pr
            ),
          }
        : d
    );
  };

  // ── Render ────────────────────────────────────────────────────────────────

  const anyBusy = busyKey !== null;
  const togglingColumn = busyKey?.startsWith('toggle:') ? busyKey.slice('toggle:'.length) : null;

  const renderHeader = (prof: FullProfile) => {
    const status = userStatus(prof);
    const email = (prof.email || '').trim();
    const phone = (prof.phone_number || '').trim();
    const hasWhatsApp = phoneDigits(phone).length > 0;
    const showUsername = !!(prof.username && (prof.full_name || '').trim());
    return (
      <View style={[styles.headerCard, { backgroundColor: p.card }]}>
        <View style={styles.headerTop}>
          <Avatar uri={prof.avatar_url ?? null} size={64} verified={!!prof.creator_verified_at} />
          <View style={styles.headerInfo}>
            <Text style={[styles.headerName, { color: p.text }]} numberOfLines={2}>
              {userDisplayName(prof)}
            </Text>
            {showUsername ? (
              <Text style={[styles.headerSub, { color: p.secondary }]} numberOfLines={1}>
                @{prof.username}
              </Text>
            ) : null}
            <View style={styles.badges}>
              <RoleBadge role={prof.role} />
              {status ? <AdminBadge label={status.label} tone={status.tone} /> : null}
              {role === 'jolly' && prof.jolly_approval_status ? <AdminBadge status={prof.jolly_approval_status} /> : null}
            </View>
          </View>
        </View>
        <View style={usersStyles.actions}>
          <AdminButton
            label="Email"
            icon="mail-outline"
            variant="soft"
            tone="primary"
            size="sm"
            disabled={!email}
            onPress={() => openMail(email)}
            style={usersStyles.grow}
          />
          <AdminButton
            label="Chiama"
            icon="call-outline"
            variant="soft"
            tone="primary"
            size="sm"
            disabled={!phone}
            onPress={() => openTel(phone)}
            style={usersStyles.grow}
          />
          <AdminButton
            label="WhatsApp"
            icon="logo-whatsapp"
            variant="soft"
            tone="success"
            size="sm"
            disabled={!hasWhatsApp}
            onPress={() => openWhatsApp(phone)}
            style={usersStyles.grow}
          />
        </View>
        {!email && !phone ? (
          <Text style={[styles.headerHint, { color: p.tertiary }]}>Nessun contatto disponibile</Text>
        ) : null}
      </View>
    );
  };

  const renderProfileSection = (prof: FullProfile) => {
    const residence = [prof.residence_address, prof.residence_city, prof.residence_country].filter(Boolean).join(', ');
    const stepRaw = prof.onboarding_step;
    const stepLabel =
      typeof stepRaw === 'string' ? CREATOR_STEPS.find((s) => s.key === stepRaw)?.label ?? stepRaw : stepRaw ?? '?';
    const linkOnly = typeof prof.link_only_path === 'string' ? prof.link_only_path.trim() : '';
    return (
      <AdminSection title="Profilo" icon="person-outline">
        <AdminRow label="Nome" value={prof.full_name} />
        <AdminRow label="Username" value={prof.username ? `@${prof.username}` : null} />
        <AdminRow
          label="Email"
          icon="mail-outline"
          value={prof.email}
          copyable
          onPress={prof.email ? () => openMail(prof.email) : undefined}
        />
        <AdminRow
          label="Cellulare"
          icon="call-outline"
          value={prof.phone_number}
          mono
          copyable
          onPress={prof.phone_number ? () => openTel(prof.phone_number) : undefined}
        />
        {isHost ? <AdminRow label="Residenza" value={residence || null} stacked={residence.length > 28} /> : null}
        {prof.bio ? <AdminRow label="Bio" value={prof.bio} stacked /> : null}
        <AdminRow
          label="Onboarding"
          value={
            prof.onboarding_completed ? (
              <AdminBadge label="Completato" tone="success" />
            ) : (
              <AdminBadge label={`In corso (step ${stepLabel})`} tone="warning" />
            )
          }
        />
        {prof.host_level ? <AdminRow label="Livello host" value={prof.host_level} /> : null}
        {prof.creator_level ? <AdminRow label="Livello creator" value={prof.creator_level} /> : null}
        {prof.host_payment_model ? <AdminRow label="Modello pagamento" value={prof.host_payment_model} mono /> : null}
        {linkOnly ? (
          <AdminRow
            label="Accesso solo da link"
            value={linkOnly}
            mono
            onPress={() => {
              void openInBrowser(adminWebUrl(linkOnly));
            }}
          />
        ) : null}
        <AdminRow label="Registrato il" value={formatAdminDateTime(prof.created_at)} />
        {prof.updated_at ? <AdminRow label="Ultimo aggiornamento" value={formatAdminDateTime(prof.updated_at)} /> : null}
        <AdminRow label="ID utente" value={prof.id} mono copyable last />
      </AdminSection>
    );
  };

  const renderHostUnlock = (prof: FullProfile, d: UserDetails) => {
    const isApproved = !!prof.payment_activation_approved;
    const state = unlockState(isApproved, d.paymentRequest?.status);
    return (
      <AdminSection title="Sblocco host" icon="lock-open-outline" right={<AdminBadge label={state.label} tone={state.tone} />}>
        {d.paymentRequest ? (
          <AdminRow
            label="Ultima richiesta"
            value={
              <View style={styles.inlineEnd}>
                <AdminBadge status={d.paymentRequest.status ?? null} />
                <Text style={[styles.smallText, { color: p.tertiary }]}>{formatAdminDate(d.paymentRequest.created_at)}</Text>
              </View>
            }
          />
        ) : (
          <AdminRow label="Ultima richiesta" value="Nessuna richiesta di sblocco" />
        )}
        <AdminRow
          label="Livello struttura"
          stacked
          last
          value={
            <LevelPicker
              value={prof.structure_level ?? null}
              onChange={changeLevel}
              busy={busyKey === 'level'}
              disabled={anyBusy}
              style={styles.levelPicker}
            />
          }
        />
        <View style={usersStyles.actions}>
          {!isApproved ? (
            <AdminButton
              label="Sblocca host"
              icon="checkmark-circle-outline"
              tone="success"
              loading={busyKey === 'unlock'}
              disabled={anyBusy}
              onPress={unlockHost}
              style={usersStyles.grow}
            />
          ) : (
            <AdminButton
              label="Revoca sblocco"
              icon="close-circle-outline"
              tone="error"
              variant="outline"
              loading={busyKey === 'revoke'}
              disabled={anyBusy}
              onPress={revokeHost}
              style={usersStyles.grow}
            />
          )}
        </View>
      </AdminSection>
    );
  };

  const renderFeatureToggles = (prof: FullProfile) => {
    if (features.length === 0) return null;
    return (
      <AdminSection
        title="Funzioni attive (toggle)"
        subtitle="Finché un toggle è spento, la funzione è nascosta/bloccata per questo utente."
        icon="toggle-outline"
      >
        {features.map((f, i) => (
          <SwitchRow
            key={f.column}
            title={f.label}
            description={f.description}
            icon={f.icon}
            value={prof[f.column] === true}
            onValueChange={(v) => toggleFeature(f, v)}
            busy={togglingColumn === f.column}
            disabled={togglingColumn !== null}
            showState
            last={i === features.length - 1}
          />
        ))}
      </AdminSection>
    );
  };

  const renderKolBedAccess = (prof: FullProfile) => {
    if (!isHost && !isCreator) return null;
    return (
      <AdminSection title="Accesso beta KOL&BED" icon="sparkles-outline">
        <SwitchRow
          title="KOL&BED sbloccato"
          description="Se attivo, l'utente può usare la beta KOL&BED anche senza i requisiti standard."
          value={prof.kol_bed_beta_unlocked === true}
          onValueChange={toggleKolBed}
          busy={busyKey === 'kolbed'}
          disabled={anyBusy && busyKey !== 'kolbed'}
          showState
          last
        />
      </AdminSection>
    );
  };

  const renderProperties = (d: UserDetails, prof: FullProfile) => {
    const first = d.properties.length > 0 ? d.properties[0] : null;
    // Link da mandare all'host (admin-host-quick-panel del sito): gestione struttura o onboarding
    const hostLink =
      prof.onboarding_completed && first ? adminWebUrl(`/properties/${first.id}/manage`) : adminWebUrl('/onboarding');
    return (
    <AdminSection title={`Strutture (${d.properties.length})`} icon="business-outline">
      <AdminRow label="Link diretto per l'host" value={hostLink} mono copyable stacked />
      {d.properties.length === 0 ? (
        <Text style={[usersStyles.note, styles.topGap, { color: p.secondary }]}>Nessuna struttura</Text>
      ) : (
        d.properties.map((prop, idx) => {
          const imgs = propertyImages(prop);
          const amenities = joinList(prop.amenities);
          const line = [
            [prop.city, prop.country].filter(Boolean).join(', '),
            prop.property_type || null,
            prop.max_guests != null ? `${prop.max_guests} ospiti` : null,
            prop.bedrooms != null ? `${prop.bedrooms} camere` : null,
            prop.bathrooms != null ? `${prop.bathrooms} bagni` : null,
          ]
            .filter((x) => !!x)
            .join(' · ');
          return (
            <View
              key={prop.id}
              style={[styles.property, idx > 0 && { borderTopColor: p.border, borderTopWidth: StyleSheet.hairlineWidth }]}
            >
              <View style={styles.propertyTitleRow}>
                <Text style={[styles.propertyName, { color: p.text }]} numberOfLines={2}>
                  {(prop.name || prop.title || '').trim() || 'Struttura senza nome'}
                </Text>
                {prop.is_active === false ? <AdminBadge label="Non attiva" tone="neutral" /> : null}
              </View>
              {line ? <Text style={[usersStyles.noteSmall, { color: p.secondary }]}>{line}</Text> : null}
              {prop.description ? (
                <Text style={[usersStyles.note, styles.propertyDesc, { color: p.secondary }]} numberOfLines={6}>
                  {prop.description}
                </Text>
              ) : null}
              {amenities ? (
                <Text style={[usersStyles.noteSmall, styles.propertyDesc, { color: p.tertiary }]}>{amenities}</Text>
              ) : null}
              <View style={usersStyles.spacer} />
              <ManagedImageGrid
                label="Foto struttura"
                urls={imgs.urls}
                entityType="property"
                entityId={prop.id}
                field={imgs.field}
                allowCover
                onUrlsChange={(urls) => updatePropertyImages(prop.id, imgs.field, urls)}
              />
              <AdminButton
                label="Apri struttura sul sito"
                icon="open-outline"
                variant="soft"
                tone="neutral"
                size="sm"
                onPress={() => {
                  void openInBrowser(adminWebUrl(`/properties/${prop.id}`));
                }}
                style={styles.alignStart}
              />
            </View>
          );
        })
      )}
    </AdminSection>
    );
  };

  const renderHostPrefs = (prefs: HostPrefs) => (
    <AdminSection title="KOL&BED" icon="bed-outline">
      <AdminRow label="Piano" value={tierLabel(prefs.kolbed_tier)} stacked />
      <AdminRow label="Tipo struttura" value={structureTypeLabel(prefs.structure_type)} stacked />
      <AdminRow label="Nicchie" value={joinList(prefs.preferred_niches)} />
      <AdminRow label="Piattaforme" value={joinList(prefs.preferred_platforms)} />
      <AdminRow label="Gold" value={!!prefs.paid_collaboration} />
      <AdminRow
        label="Video / Post / Storie"
        value={`${prefs.required_videos ?? 0} / ${prefs.required_posts ?? 0} / ${prefs.required_stories ?? 0}`}
        last
      />
    </AdminSection>
  );

  const renderWebsite = (offer: WebsiteOffer) => {
    const notes = parseWebsiteNotes(offer.notes);
    const site = notes?.websiteDetails?.website_url;
    const instagram = notes?.websiteDetails?.instagram;
    return (
      <AdminSection title="Sito / Pagamenti" icon="globe-outline">
        <AdminRow label="Scelta" value={websiteChoiceLabel(notes)} />
        {offer.status ? <AdminRow label="Stato richiesta" value={<AdminBadge status={offer.status} />} /> : null}
        {site ? (
          <AdminRow
            label="Sito"
            value={site}
            onPress={() => {
              void openInBrowser(ensureHttp(site));
            }}
          />
        ) : null}
        {instagram ? <AdminRow label="Instagram" value={instagram} copyable /> : null}
        <AdminRow label="Aggiornato il" value={formatAdminDateTime(offer.updated_at)} last />
      </AdminSection>
    );
  };

  const renderCreatorVerification = (prof: FullProfile, d: UserDetails) => {
    const verified = !!prof.creator_verified_at;
    return (
      <AdminSection
        title="Verifica creator"
        icon="shield-checkmark-outline"
        right={
          <AdminBadge
            label={verified ? `Verificato il ${formatAdminDate(prof.creator_verified_at)}` : 'In attesa verifica'}
            tone={verified ? 'success' : 'warning'}
          />
        }
      >
        <AdminRow label="Tier KOL" value={d.creatorOnboarding?.kol_bed_level ?? null} />
        <AdminRow label="Nicchia" value={d.creatorOnboarding?.niche ?? null} last />
        <View style={usersStyles.actions}>
          {!verified ? (
            <>
              <AdminButton
                label="Rifiuta"
                icon="close"
                tone="error"
                variant="outline"
                loading={busyKey === 'creator:reject'}
                disabled={anyBusy}
                onPress={() => rejectCreator(false)}
                style={usersStyles.grow}
              />
              <AdminButton
                label="Approva creator"
                icon="checkmark"
                tone="success"
                loading={busyKey === 'creator:approve'}
                disabled={anyBusy}
                onPress={approveCreator}
                style={usersStyles.grow}
              />
            </>
          ) : (
            <AdminButton
              label="Revoca verifica"
              icon="close-circle-outline"
              tone="error"
              variant="outline"
              loading={busyKey === 'creator:reject'}
              disabled={anyBusy}
              onPress={() => rejectCreator(true)}
              style={usersStyles.grow}
            />
          )}
        </View>
      </AdminSection>
    );
  };

  const renderCreatorSteps = (prof: FullProfile) => {
    const completed = !!prof.onboarding_completed;
    const current = typeof prof.onboarding_step === 'string' ? prof.onboarding_step : null;
    const stepIndex = CREATOR_STEPS.findIndex((s) => s.key === current);
    const hasEmail = !!(prof.email || '').trim();
    return (
      <AdminSection
        title="Fasi onboarding"
        icon="list-outline"
        subtitle={hasEmail ? 'Tocca "Sollecita" per inviare al creator un\'email con il link diretto a quella fase.' : undefined}
        right={
          completed ? (
            <AdminBadge label="Completato" tone="success" />
          ) : (
            <AdminBadge
              label={`In corso (${stepIndex >= 0 ? stepIndex + 1 : '?'} di ${CREATOR_STEPS.length})`}
              tone="warning"
            />
          )
        }
      >
        {CREATOR_STEPS.map((step, i) => {
          const isCurrent = current === step.key && !completed;
          const isDone = completed || (stepIndex >= 0 && i < stepIndex);
          const color = isCurrent ? theme.colors.warning : isDone ? theme.colors.success : p.tertiary;
          return (
            <View
              key={step.key}
              style={[
                styles.stepRow,
                i < CREATOR_STEPS.length - 1 && { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth },
              ]}
            >
              <Ionicons
                name={isDone ? 'checkmark-circle' : isCurrent ? 'arrow-forward-circle' : 'ellipse-outline'}
                size={18}
                color={color}
              />
              <Text
                style={[styles.stepLabel, { color: isCurrent ? theme.colors.warning : isDone ? p.text : p.secondary }, isCurrent && styles.bold]}
                numberOfLines={2}
              >
                {step.label}
              </Text>
              {hasEmail ? (
                <AdminButton
                  label="Sollecita"
                  icon="send-outline"
                  variant="soft"
                  tone="primary"
                  size="sm"
                  disabled={anyBusy}
                  onPress={() => setNudgeStep(step)}
                />
              ) : null}
            </View>
          );
        })}
        {!completed && hasEmail ? (
          <AdminButton
            label="Sollecita completamento (generico)"
            icon="send"
            variant="outline"
            tone="primary"
            size="sm"
            loading={busyKey === 'nudge:generic'}
            disabled={anyBusy}
            onPress={sendGenericNudge}
            style={styles.topGap}
          />
        ) : null}
      </AdminSection>
    );
  };

  const renderCreatorMedia = (prof: FullProfile, d: UserDetails) => {
    const onboarding = d.creatorOnboarding;
    const travel = onboarding ? onboarding.travel_gallery_urls : undefined;
    // Galleria: travel_gallery_urls dell'onboarding, altrimenti profile_gallery_urls del profilo
    const useProfileGallery = !Array.isArray(travel) && Array.isArray(prof.profile_gallery_urls);
    return (
      <>
        <AdminSection title="Galleria e portfolio" icon="images-outline">
          {useProfileGallery ? (
            <ManagedImageGrid
              label="Galleria profilo / estetica"
              urls={stringArray(prof.profile_gallery_urls)}
              entityType="profile"
              entityId={prof.id}
              field="profile_gallery_urls"
              onUrlsChange={(urls) => updateProfileImages('profile_gallery_urls', urls)}
            />
          ) : (
            <ManagedImageGrid
              label="Galleria profilo / estetica"
              urls={stringArray(travel)}
              entityType="creator_onboarding"
              entityId={prof.id}
              field="travel_gallery_urls"
              onUrlsChange={(urls) => updateCreatorImages('travel_gallery_urls', urls)}
            />
          )}
          <ManagedImageGrid
            label="Portfolio"
            urls={stringArray(onboarding?.portfolio_urls)}
            entityType="creator_onboarding"
            entityId={prof.id}
            field="portfolio_urls"
            onUrlsChange={(urls) => updateCreatorImages('portfolio_urls', urls)}
          />
        </AdminSection>

        <CreatorVideosReview creatorId={prof.id} />

        {d.socialAccounts.length > 0 ? (
          <AdminSection title="Social" icon="share-social-outline">
            {d.socialAccounts.map((s, i) => (
              <AdminRow
                key={`${s.platform}-${s.username}-${i}`}
                label={s.platform ? s.platform.charAt(0).toUpperCase() + s.platform.slice(1) : 'Social'}
                value={s.username ? `@${s.username.replace(/^@/, '')}` : null}
                onPress={
                  s.username || s.url
                    ? () => {
                        void openInBrowser(socialUrl(s));
                      }
                    : undefined
                }
                last={i === d.socialAccounts.length - 1}
              />
            ))}
          </AdminSection>
        ) : null}

        {d.manualAnalytics ? (
          <AdminSection title="Analytics inserite" icon="stats-chart-outline">
            <AdminRow label="Follower" value={d.manualAnalytics.total_followers ?? null} />
            <AdminRow
              label="Engagement"
              value={d.manualAnalytics.engagement_rate != null ? `${d.manualAnalytics.engagement_rate}%` : null}
            />
            <AdminRow label="Reach" value={d.manualAnalytics.total_reach ?? null} />
            <AdminRow label="Visite profilo" value={d.manualAnalytics.profile_views ?? null} last />
          </AdminSection>
        ) : null}

        {onboarding ? (
          <AdminSection title="Screenshot analytics" icon="bar-chart-outline">
            {ANALYTICS_FIELDS.map(({ field, label }) => (
              <ManagedImageGrid
                key={field}
                label={label}
                urls={stringArray(onboarding[field])}
                entityType="creator_onboarding"
                entityId={prof.id}
                field={field}
                onUrlsChange={(urls) => updateCreatorImages(field, urls)}
              />
            ))}
          </AdminSection>
        ) : null}
      </>
    );
  };

  const renderActions = (prof: FullProfile) => (
    <AdminSection title="Azioni" icon="flash-outline" padded={false}>
      <AdminListItem
        title="Invia email"
        subtitle={
          prof.email
            ? isHost
              ? 'Email da Nomadiqe, con modelli pronti per l\'host'
              : 'Email da Nomadiqe con il layout del sito'
            : 'L\'utente non ha un indirizzo email'
        }
        icon="mail-outline"
        onPress={prof.email ? () => setEmailOpen(true) : undefined}
        disabled={!prof.email}
      />
      {COMMISSION_ROLES.includes(role) ? (
        <AdminListItem
          title="Commissioni e piano"
          subtitle="Piano pagamenti, % effettiva e override admin"
          icon="pie-chart-outline"
          onPress={() => setCommissionsOpen(true)}
        />
      ) : null}
      <AdminListItem
        title="Apri nel pannello del sito"
        subtitle="Stessa scheda sul sito web"
        icon="open-outline"
        onPress={() => {
          void openInBrowser(adminWebUrl(`/admin-panel?tab=utenti&userId=${encodeURIComponent(prof.id)}`));
        }}
      />
      <AdminListItem
        title="Elimina utente"
        subtitle="Rimozione definitiva dal database"
        icon="trash-outline"
        iconColor={theme.colors.error}
        onPress={anyBusy ? undefined : deleteUser}
        right={busyKey === 'delete' ? <AdminLoading inline /> : undefined}
        chevron={false}
        last
      />
    </AdminSection>
  );

  let content: React.ReactNode;
  if (!userId) {
    content = <AdminEmpty icon="alert-circle-outline" text="Utente non indicato" />;
  } else if (list.loading && !details) {
    content = <AdminLoading text="Caricamento scheda utente…" />;
  } else if (list.error && !details) {
    content = (
      <AdminError
        message={list.error}
        onRetry={() => {
          void list.reload();
        }}
      />
    );
  } else if (!details) {
    content = null;
  } else if (!profile) {
    content = (
      <AdminEmpty
        icon="person-remove-outline"
        text="Utente non trovato"
        hint="Il profilo potrebbe essere stato eliminato."
      />
    );
  } else {
    const firstProperty = details.properties.length > 0 ? details.properties[0] : null;
    content = (
      <>
        {list.error ? (
          <AdminNotice tone="warning" title="Aggiornamento non riuscito">
            {list.error}
          </AdminNotice>
        ) : null}
        {renderHeader(profile)}
        {renderProfileSection(profile)}
        {isHost ? renderHostUnlock(profile, details) : null}
        {isCreator ? renderCreatorVerification(profile, details) : null}
        {renderFeatureToggles(profile)}
        {renderKolBedAccess(profile)}
        {isHost ? renderProperties(details, profile) : null}
        {isHost && details.hostPrefs ? renderHostPrefs(details.hostPrefs) : null}
        {isHost && details.websiteOffer ? renderWebsite(details.websiteOffer) : null}
        {isCreator ? renderCreatorSteps(profile) : null}
        {isCreator ? renderCreatorMedia(profile, details) : null}
        {renderActions(profile)}

        <EmailComposeModal
          visible={emailOpen}
          title={isHost ? 'Invia email all\'host' : 'Invia email all\'utente'}
          recipient={`${name}${profile.email ? ` · ${profile.email}` : ''}`}
          description="L'email parte dall'indirizzo di Nomadiqe con il layout standard del sito."
          templates={isHost ? hostTemplates(firstName || 'host', firstProperty, !!profile.onboarding_completed) : undefined}
          highlightTemplateKey={
            isHost && firstProperty && propertyImages(firstProperty).urls.length === 0 ? 'photos' : undefined
          }
          whatsappPhone={profile.phone_number}
          sending={sendingEmail}
          onCancel={() => setEmailOpen(false)}
          onSend={(subject, message) => {
            void sendEmail(subject, message);
          }}
        />
        <CommissionOverridesSheet
          visible={commissionsOpen}
          userId={profile.id}
          title={`Commissioni · ${name}`}
          onClose={() => setCommissionsOpen(false)}
        />
        <AdminPromptModal
          visible={!!nudgeStep}
          title="Invia sollecito fase"
          message={nudgeStep ? `Il creator riceverà un'email con il link diretto alla fase ${nudgeStep.label}.` : undefined}
          placeholder="Nota opzionale, es. Mancano le foto estetiche, carica almeno 5 immagini di qualità…"
          maxLength={600}
          confirmLabel="Invia"
          loading={nudgeSending}
          onCancel={() => setNudgeStep(null)}
          onConfirm={(note) => {
            void sendStepNudge(note);
          }}
        />
      </>
    );
  }

  return (
    <AdminScreen
      title={name}
      subtitle={profile ? `${roleLabel(profile.role)}${profile.email ? ` · ${profile.email}` : ''}` : undefined}
      onRefresh={details ? list.refresh : undefined}
      refreshing={list.refreshing}
    >
      {content}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  headerCard: {
    borderRadius: theme.borderRadius['2xl'],
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  headerInfo: { flex: 1, minWidth: 0 },
  headerName: { ...theme.typography.title3, fontWeight: '700' },
  headerSub: { ...theme.typography.footnote, marginTop: 2 },
  headerHint: { ...theme.typography.caption1, marginTop: theme.spacing.sm, textAlign: 'center' },
  badges: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  inlineEnd: { alignItems: 'flex-end', gap: 2 },
  smallText: { ...theme.typography.caption1 },
  levelPicker: { marginTop: 2 },
  property: { paddingVertical: theme.spacing.md },
  propertyTitleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginBottom: 2 },
  propertyName: { ...theme.typography.subheadline, fontWeight: '700', flexShrink: 1 },
  propertyDesc: { marginTop: 4 },
  alignStart: { alignSelf: 'flex-start' },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, paddingVertical: theme.spacing.sm },
  stepLabel: { ...theme.typography.footnote, flex: 1 },
  bold: { fontWeight: '700' },
  topGap: { marginTop: theme.spacing.md },
});
