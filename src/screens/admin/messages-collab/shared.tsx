/**
 * Messaggi e collaborazioni (pannello admin nativo) - pezzi condivisi dalle schermate
 * SupportScreen, SupportThreadScreen, HostCreatorMessagesScreen, InvitesScreen,
 * CollaborationsScreen e ChatScreen.
 *
 * - Tipi delle risposte delle API admin usate da queste schermate
 *   (/api/admin/support*, /api/admin/chat, /api/admin/collaborations, ...).
 * - roleLabel / RoleBadge: ruolo dell'utente in italiano.
 * - PersonChip: avatar + nome + ruolo (premibile → scheda admin dell'utente).
 * - ChatBubble: bolla di un messaggio (assistenza, chat tra utenti, conversazioni collab).
 * - fetchSupportProfiles: profili degli autori dei ticket, a blocchi (URL corti).
 * - Stati, colonne e direzioni delle collaborazioni (stesse colonne del kanban del sito).
 * - Utilità: chunk, notifySuccess, includesQuery, isUuid.
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { Avatar } from '../../../components/ui';
import { theme } from '../../../theme';
import { resolveMediaUrl } from '../../../services/explore.service';
import {
  adminDisplayName,
  adminGet,
  asArray,
  formatAdminDateTime,
  type AdminProfileLite,
} from '../../../services/admin.service';
import {
  AdminBadge,
  AdminImage,
  adminStatusInfo,
  useAdminPalette,
  type AdminIconName,
  type AdminTone,
} from '../components/AdminUI';

// ─────────────────────────────────────────────────────────────────────────────
// Tipi delle API
// ─────────────────────────────────────────────────────────────────────────────

/** Ticket di assistenza (GET /api/admin/support e /api/admin/support/{id}). */
export interface SupportRequest {
  id: string;
  subject: string | null;
  status: string | null;
  user_id: string;
  created_at: string | null;
  updated_at: string | null;
}

/** Messaggio di un ticket di assistenza. */
export interface SupportMessage {
  id: string;
  message: string | null;
  attachment_urls: string[] | null;
  is_from_admin: boolean;
  created_at: string | null;
}

/** Profilo restituito da /api/admin/support/profiles (indicizzato per id utente). */
export interface SupportProfile {
  full_name?: string | null;
  username?: string | null;
  email?: string | null;
  role?: string | null;
}

/** Profilo con id obbligatorio (chat, collaborazioni, messaggi host↔creator). */
export interface AdminUserRef extends AdminProfileLite {
  id: string;
}

/** Messaggio della tabella messages (chat tra utenti / conversazione di una collaborazione). */
export interface ChatMessage {
  id: string;
  sender_id: string;
  receiver_id?: string | null;
  content: string | null;
  created_at: string | null;
  read?: boolean | null;
}

/** Deliverable richiesti in una collaborazione. */
export interface CollabDeliverables {
  videos_per_night?: number | null;
  posts_per_night?: number | null;
  stories_per_night?: number | null;
  notes?: string | null;
}

/** Richiesta di collaborazione (GET /api/admin/collaborations → items). */
export interface CollabItem {
  id: string;
  direction: string;
  created_at: string;
  initiator_role?: string | null;
  target_role?: string | null;
  initiator_id: string;
  target_id: string;
  initiator: AdminUserRef | null;
  target: AdminUserRef | null;
  host: AdminUserRef | null;
  creator: AdminUserRef | null;
  message: string | null;
  collaboration_goal: string | null;
  requested_start_date: string | null;
  requested_end_date: string | null;
  requested_nights: number | null;
  requested_deliverables: unknown;
  offer_covers_travel_costs: boolean | null;
  offer_travel_budget_notes: string | null;
  offer_type: string | null;
  initiator_level_snapshot?: string | null;
  target_level_snapshot?: string | null;
  status?: string | null;
  admin_notes?: string | null;
  reviewed_at?: string | null;
  legacy_source?: string | null;
  legacy_id?: string | null;
  messages: ChatMessage[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Utilità
// ─────────────────────────────────────────────────────────────────────────────

/** Divide un array in blocchi di `size` elementi. */
export function chunk<T>(items: ReadonlyArray<T>, size: number): T[][] {
  const out: T[][] = [];
  const step = Math.max(1, size);
  for (let i = 0; i < items.length; i += step) out.push(items.slice(i, i + step));
  return out;
}

/** Vibrazione leggera di conferma dopo un'azione riuscita. */
export function notifySuccess(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** true se almeno un valore contiene la ricerca (senza maiuscole/minuscole). */
export function includesQuery(query: string, values: ReadonlyArray<string | null | undefined>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return values.some((v) => typeof v === 'string' && v.toLowerCase().includes(q));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** true se il testo è un UUID (id utente Supabase). */
export function isUuid(value?: string | null): boolean {
  return UUID_RE.test(String(value ?? '').trim());
}

/** Etichetta italiana del ruolo (host, creator, jolly, traveler, ...). */
export function roleLabel(role?: string | null): string {
  const r = String(role ?? '').trim().toLowerCase();
  switch (r) {
    case '':
      return '—';
    case 'host':
      return 'Host';
    case 'creator':
      return 'Creator';
    case 'jolly':
      return 'Jolly';
    case 'traveler':
    case 'guest':
      return 'Viaggiatore';
    case 'cleaner':
      return 'Cleaner';
    case 'admin':
      return 'Admin';
    default:
      return r.charAt(0).toUpperCase() + r.slice(1);
  }
}

function roleTone(role?: string | null): AdminTone {
  switch (String(role ?? '').trim().toLowerCase()) {
    case 'host':
      return 'primary';
    case 'creator':
      return 'info';
    case 'jolly':
      return 'warning';
    default:
      return 'neutral';
  }
}

/** Pill con il ruolo dell'utente (niente se il ruolo manca). */
export function RoleBadge({ role, style }: { role?: string | null; style?: StyleProp<ViewStyle> }) {
  if (!role) return null;
  return <AdminBadge label={roleLabel(role)} tone={roleTone(role)} style={style} />;
}

// ─────────────────────────────────────────────────────────────────────────────
// Assistenza
// ─────────────────────────────────────────────────────────────────────────────

/** Id per richiesta a /api/admin/support/profiles (gli id viaggiano in query come JSON). */
const PROFILE_CHUNK = 50;

/**
 * Profili degli autori dei ticket (stessa chiamata del sito, a blocchi di 50 id per
 * non superare la lunghezza massima dell'URL).
 */
export async function fetchSupportProfiles(ids: ReadonlyArray<string>): Promise<Record<string, SupportProfile>> {
  const unique = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.length > 0)));
  if (unique.length === 0) return {};
  const results = await Promise.all(
    chunk(unique, PROFILE_CHUNK).map((part) =>
      adminGet<{ profiles?: Record<string, SupportProfile> } | null>('/api/admin/support/profiles', {
        ids: JSON.stringify(part),
      })
    )
  );
  const out: Record<string, SupportProfile> = {};
  for (const res of results) {
    const profiles = res?.profiles;
    if (profiles && typeof profiles === 'object') Object.assign(out, profiles);
  }
  return out;
}

/** Nome dell'autore di un ticket: nome → @username → email → inizio dell'id (come il sito). */
export function supportUserName(profile: SupportProfile | null | undefined, userId: string): string {
  return adminDisplayName(profile ?? null, userId ? userId.slice(0, 8) : 'Utente');
}

/** Allegati di un messaggio di assistenza, già risolti in URL assoluti. */
export function supportAttachments(message: SupportMessage): string[] {
  return asArray<unknown>(message.attachment_urls)
    .filter((u): u is string => typeof u === 'string' && u.length > 0)
    .map((u) => resolveMediaUrl(u))
    .filter((u) => u.length > 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// Collaborazioni
// ─────────────────────────────────────────────────────────────────────────────

/** Stati accettati da POST /api/admin/collaborations/{id}/override. */
export type CollabStatus =
  | 'pending'
  | 'negotiation'
  | 'contract_pending'
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'rejected'
  | 'expired';

export interface CollabStatusOption {
  value: CollabStatus;
  label: string;
  tone: AdminTone;
}

export const COLLAB_STATUS_OPTIONS: ReadonlyArray<CollabStatusOption> = [
  { value: 'pending', label: 'In attesa', tone: 'warning' },
  { value: 'negotiation', label: 'Accettata', tone: 'info' },
  { value: 'contract_pending', label: 'Contratto', tone: 'primary' },
  { value: 'active', label: 'Attiva', tone: 'success' },
  { value: 'completed', label: 'Completata', tone: 'success' },
  { value: 'cancelled', label: 'Annullata', tone: 'error' },
  { value: 'rejected', label: 'Rifiutata', tone: 'error' },
  { value: 'expired', label: 'Scaduta', tone: 'neutral' },
];

/** Colonne del kanban del sito (+ archivio per gli stati terminali non completati). */
export type CollabColumn = 'pending' | 'negotiation' | 'contract_pending' | 'active' | 'completed' | 'archived';

export const COLLAB_COLUMNS: ReadonlyArray<{ value: CollabColumn; label: string }> = [
  { value: 'pending', label: 'In attesa' },
  { value: 'negotiation', label: 'Accettate' },
  { value: 'contract_pending', label: 'Contratto' },
  { value: 'active', label: 'Attive' },
  { value: 'completed', label: 'Completate' },
  { value: 'archived', label: 'Archivio' },
];

/**
 * Colonna del kanban per uno stato, con le stesse regole del sito:
 * nessuno stato → in attesa, approved → accettate, stati sconosciuti → in attesa.
 */
export function collabColumn(status?: string | null): CollabColumn {
  const s = String(status ?? '').trim().toLowerCase();
  switch (s) {
    case 'approved':
    case 'negotiation':
      return 'negotiation';
    case 'contract_pending':
      return 'contract_pending';
    case 'active':
      return 'active';
    case 'completed':
      return 'completed';
    case 'rejected':
    case 'cancelled':
    case 'expired':
      return 'archived';
    default:
      return 'pending';
  }
}

/** Etichetta e tono dello stato di una collaborazione. */
export function collabStatusInfo(status?: string | null): { label: string; tone: AdminTone } {
  const s = String(status ?? '').trim().toLowerCase();
  if (!s) return { label: 'In attesa', tone: 'warning' };
  if (s === 'approved') return { label: 'Accettata', tone: 'info' };
  const option = COLLAB_STATUS_OPTIONS.find((o) => o.value === s);
  return option ? { label: option.label, tone: option.tone } : adminStatusInfo(s);
}

const ROLE_BY_LETTER: Record<string, string> = { h: 'Host', c: 'Creator', j: 'Jolly', t: 'Viaggiatore' };

/** "Host → Creator" da direction (h2c, c2h, h2j, ...) o, in mancanza, dai ruoli. */
export function directionLabel(direction?: string | null, initiatorRole?: string | null, targetRole?: string | null): string {
  const d = String(direction ?? '').trim().toLowerCase();
  const m = /^([a-z])2([a-z])$/.exec(d);
  if (m && ROLE_BY_LETTER[m[1]] && ROLE_BY_LETTER[m[2]]) return `${ROLE_BY_LETTER[m[1]]} → ${ROLE_BY_LETTER[m[2]]}`;
  if (d === 'host_to_creator') return 'Host → Creator';
  if (d === 'creator_to_host') return 'Creator → Host';
  if (initiatorRole && targetRole) return `${roleLabel(initiatorRole)} → ${roleLabel(targetRole)}`;
  return d && d !== 'unknown' ? d.toUpperCase() : 'Altro';
}

/** "2 video/notte, 1 post/notte — note" (vuoto se non ci sono deliverable). */
export function deliverablesLine(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const d = value as CollabDeliverables;
  const parts: string[] = [];
  if (d.videos_per_night) parts.push(`${d.videos_per_night} video/notte`);
  if (d.posts_per_night) parts.push(`${d.posts_per_night} post/notte`);
  if (d.stories_per_night) parts.push(`${d.stories_per_night} stories/notte`);
  const main = parts.join(', ');
  const notes = typeof d.notes === 'string' ? d.notes.trim() : '';
  if (main && notes) return `${main} — ${notes}`;
  return main || notes;
}

// ─────────────────────────────────────────────────────────────────────────────
// Componenti
// ─────────────────────────────────────────────────────────────────────────────

export interface PersonChipProps {
  profile?: AdminProfileLite | null;
  /** Testo se il profilo manca (es. inizio dell'id) */
  fallback?: string;
  /** Etichetta piccola sopra il nome (es. "Da", "A", "Utente A") */
  label?: string;
  /** Riga secondaria (default: @username o email) */
  detail?: string | null;
  onPress?: () => void;
  avatarSize?: number;
  style?: StyleProp<ViewStyle>;
}

/** Avatar + nome + ruolo; premibile (es. apre la scheda admin dell'utente). */
export function PersonChip({ profile, fallback, label, detail, onPress, avatarSize = 34, style }: PersonChipProps) {
  const p = useAdminPalette();
  const name = adminDisplayName(profile ?? null, fallback || 'Utente');
  const avatar = resolveMediaUrl(profile?.avatar_url) || null;
  const username = (profile?.username || '').trim();
  const second =
    detail !== undefined ? detail : username && !name.startsWith('@') ? `@${username}` : (profile?.email || '').trim() || null;

  const content = (
    <View style={[styles.person, style]}>
      <Avatar uri={avatar} size={avatarSize} />
      <View style={styles.personText}>
        {label ? <Text style={[styles.personLabel, { color: p.tertiary }]}>{label}</Text> : null}
        <View style={styles.personNameRow}>
          <Text style={[styles.personName, { color: onPress ? p.accent : p.text }]} numberOfLines={1}>
            {name}
          </Text>
          <RoleBadge role={profile?.role} />
        </View>
        {second ? (
          <Text style={[styles.personDetail, { color: p.secondary }]} numberOfLines={1}>
            {second}
          </Text>
        ) : null}
      </View>
      {onPress ? <Ionicons name="chevron-forward" size={16} color={p.tertiary} /> : null}
    </View>
  );

  return onPress ? (
    <TouchableOpacity onPress={onPress} activeOpacity={0.6} accessibilityRole="button" accessibilityLabel={name}>
      {content}
    </TouchableOpacity>
  ) : (
    content
  );
}

export interface ChatBubbleProps {
  text?: string | null;
  /** Nome dell'autore mostrato in alto nella bolla */
  author?: string | null;
  time?: string | null;
  /** 'right' = admin (assistenza) o secondo utente (chat); 'center' = messaggi di sistema */
  side: 'left' | 'right' | 'center';
  /** Colore della bolla di destra (default: accento) */
  color?: string;
  /** URL immagini allegate (già risolti) */
  attachments?: ReadonlyArray<string>;
}

/** Bolla di un messaggio con autore, testo selezionabile, allegati e ora. */
export const ChatBubble = React.memo(function ChatBubble({ text, author, time, side, color, attachments }: ChatBubbleProps) {
  const p = useAdminPalette();
  const isRight = side === 'right';
  const isCenter = side === 'center';
  const bg = isRight ? color ?? p.accent : isCenter ? p.card : p.inputBg;
  const fg = isRight ? '#FFFFFF' : p.text;
  const sub = isRight ? 'rgba(255,255,255,0.8)' : p.secondary;
  const images = attachments ?? [];

  return (
    <View style={[styles.bubbleRow, isRight ? styles.bubbleRowRight : isCenter ? styles.bubbleRowCenter : styles.bubbleRowLeft]}>
      <View
        style={[
          styles.bubble,
          { backgroundColor: bg },
          isRight ? styles.bubbleRight : isCenter ? [styles.bubbleCenter, { borderColor: p.border }] : styles.bubbleLeft,
        ]}
      >
        {author ? (
          <Text style={[styles.bubbleAuthor, { color: sub }]} numberOfLines={1}>
            {author}
          </Text>
        ) : null}
        {text ? (
          <Text style={[styles.bubbleText, { color: fg }]} selectable>
            {text}
          </Text>
        ) : null}
        {images.length > 0 ? (
          <View style={styles.bubbleImages}>
            {images.map((uri, i) => (
              <AdminImage key={`${uri}-${i}`} uri={uri} images={images} index={i} size={76} radius={theme.borderRadius.md} />
            ))}
          </View>
        ) : null}
        {time ? <Text style={[styles.bubbleTime, { color: sub }]}>{formatAdminDateTime(time)}</Text> : null}
      </View>
    </View>
  );
});

/** Titoletto in maiuscolo dentro una card (es. "Dettagli richiesta"). */
export function BlockTitle({ children, icon }: { children: React.ReactNode; icon?: AdminIconName }) {
  const p = useAdminPalette();
  return (
    <View style={styles.blockTitleRow}>
      {icon ? <Ionicons name={icon} size={13} color={p.secondary} style={styles.blockTitleIcon} /> : null}
      <Text style={[styles.blockTitle, { color: p.secondary }]}>{children}</Text>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Stili
// ─────────────────────────────────────────────────────────────────────────────

/** Stili riusati dalle schermate di questa sezione. */
export const mcStyles = StyleSheet.create({
  /** Contenuto delle FlatList dentro AdminScreen scroll={false} */
  listContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.xs,
    paddingBottom: 48,
  },
  /** Card di un elemento di lista */
  card: {
    borderRadius: theme.borderRadius['2xl'],
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  cardTitle: { ...theme.typography.headline, fontWeight: '700', marginTop: theme.spacing.sm },
  body: { ...theme.typography.subheadline },
  hint: { ...theme.typography.footnote },
  meta: { ...theme.typography.caption1, marginTop: theme.spacing.sm },
  gapTop: { marginTop: theme.spacing.md },
  gapTopSm: { marginTop: theme.spacing.sm },
  /** Citazione con barra a sinistra */
  quote: {
    borderLeftWidth: 3,
    paddingLeft: theme.spacing.md,
    paddingVertical: 2,
    marginTop: theme.spacing.md,
  },
  buttonsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginTop: theme.spacing.md },
  flex: { flex: 1, minWidth: 0 },
});

const styles = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  personText: { flex: 1, minWidth: 0 },
  personLabel: {
    ...theme.typography.caption2,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 1,
  },
  personNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  personName: { ...theme.typography.subheadline, fontWeight: '600', flexShrink: 1 },
  personDetail: { ...theme.typography.caption1, marginTop: 1 },

  bubbleRow: { flexDirection: 'row', marginVertical: 4 },
  bubbleRowLeft: { justifyContent: 'flex-start' },
  bubbleRowRight: { justifyContent: 'flex-end' },
  bubbleRowCenter: { justifyContent: 'center' },
  bubble: {
    maxWidth: '86%',
    borderRadius: 18,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  bubbleLeft: { borderBottomLeftRadius: 6 },
  bubbleRight: { borderBottomRightRadius: 6 },
  bubbleCenter: { borderWidth: StyleSheet.hairlineWidth, maxWidth: '92%' },
  bubbleAuthor: { ...theme.typography.caption2, fontWeight: '700', marginBottom: 2 },
  bubbleText: { ...theme.typography.subheadline },
  bubbleImages: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  bubbleTime: { ...theme.typography.caption2, marginTop: 4, textAlign: 'right' },

  blockTitleRow: { flexDirection: 'row', alignItems: 'center', marginTop: theme.spacing.md, marginBottom: 4 },
  blockTitleIcon: { marginRight: 5 },
  blockTitle: {
    ...theme.typography.caption1,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
});
