/**
 * Approvazioni contenuti (pannello admin nativo) - pezzi condivisi dalle schermate
 * PropertyMediaScreen, PostsScreen, CommentsScreen, BioLinksScreen,
 * SocialLinkRequestsScreen e CreatorAnalyticsScreen.
 *
 * - ApprovalList: FlatList con pull-to-refresh e stati caricamento / vuoto / errore.
 * - CardHeader, PersonLine, RoleBadge: intestazioni delle card e autore con ruolo
 *   (il tocco sul nome apre la scheda admin dell'utente).
 * - MediaGrid / VideoTile: miniature con viewer a schermo intero (zoom con le dita);
 *   i video si aprono nel browser integrato perché l'app non include un player video.
 * - LinkifiedText: testo con link cliccabili (porting di lib/render-link-content del sito,
 *   senza traduzione automatica: il pannello admin è in italiano).
 * - Utilità: roleLabel, platformLabel, formatCount, ageFromBirthDate,
 *   normalizeExternalUrl, withoutId, notifySuccess.
 */

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { theme } from '../../../theme';
import { resolveMediaUrl } from '../../../services/explore.service';
import { adminDisplayName, type AdminProfileLite } from '../../../services/admin.service';
import {
  AdminBadge,
  AdminEmpty,
  AdminError,
  AdminImage,
  AdminLoading,
  AdminNotice,
  openInBrowser,
  useAdminPalette,
  type AdminIconName,
  type AdminTone,
} from '../components/AdminUI';

// ─────────────────────────────────────────────────────────────────────────────
// Utilità
// ─────────────────────────────────────────────────────────────────────────────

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

/** Nome leggibile della piattaforma social (instagram → Instagram, tiktok → TikTok, ...). */
export function platformLabel(platform?: string | null): string {
  const p = String(platform ?? '').trim();
  switch (p.toLowerCase()) {
    case '':
      return 'Social';
    case 'instagram':
      return 'Instagram';
    case 'tiktok':
      return 'TikTok';
    case 'youtube':
      return 'YouTube';
    case 'facebook':
      return 'Facebook';
    case 'twitter':
    case 'x':
      return 'X';
    case 'linkedin':
      return 'LinkedIn';
    case 'twitch':
      return 'Twitch';
    case 'pinterest':
      return 'Pinterest';
    case 'snapchat':
      return 'Snapchat';
    default:
      return p.charAt(0).toUpperCase() + p.slice(1);
  }
}

/** Numero intero con separatore delle migliaia italiano ("12.345"); '—' se assente. */
export function formatCount(value?: number | string | null): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return '—';
  const [intPart, decPart] = String(Math.abs(n)).split('.');
  const withDots = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 ? '-' : ''}${withDots}${decPart ? `,${decPart}` : ''}`;
}

/** Età in anni dalla data di nascita (come lib/social-links del sito); null se non valida. */
export function ageFromBirthDate(iso?: string | null): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const age = Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
  return age >= 0 && age < 120 ? age : null;
}

/**
 * URL apribile nel browser: http(s) così com'è, "www.sito.it" o "sito.it/percorso" con https://.
 * null se il testo non sembra un indirizzo web.
 */
export function normalizeExternalUrl(raw?: string | null): string | null {
  const v = String(raw ?? '').trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  if (/^www\./i.test(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v)) return `https://${v}`;
  return null;
}

/** Copia della lista senza l'elemento con l'id indicato (aggiornamento ottimistico). */
export function withoutId<T extends { id: string }>(list: T[] | null, id: string): T[] | null {
  return list ? list.filter((item) => item.id !== id) : list;
}

/** Vibrazione leggera di conferma dopo un'azione riuscita. */
export function notifySuccess(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

// ─────────────────────────────────────────────────────────────────────────────
// Lista con stati
// ─────────────────────────────────────────────────────────────────────────────

export interface ApprovalListProps<T> {
  /** null finché non arriva il primo caricamento */
  data: ReadonlyArray<T> | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
  onRetry: () => void;
  keyExtractor: (item: T) => string;
  renderItem: (item: T, index: number) => React.ReactElement;
  /** Contenuto sopra la lista (introduzione, filtri, ricerca) */
  header?: React.ReactNode;
  emptyText: string;
  emptyHint?: string;
  emptyIcon?: AdminIconName;
  loadingText?: string;
}

/**
 * FlatList delle code di approvazione (da usare in AdminScreen con scroll={false}):
 * pull-to-refresh, caricamento iniziale, errore con "Riprova", stato vuoto e avviso
 * se una ricarica successiva non riesce (i dati già mostrati restano visibili).
 */
export function ApprovalList<T>({
  data,
  loading,
  refreshing,
  error,
  onRefresh,
  onRetry,
  keyExtractor,
  renderItem,
  header,
  emptyText,
  emptyHint,
  emptyIcon,
  loadingText,
}: ApprovalListProps<T>) {
  const rows: ReadonlyArray<T> = data ?? [];
  const hasData = data !== null;

  const listHeader = (
    <View>
      {header}
      {error && hasData ? (
        <AdminNotice tone="warning" title="Aggiornamento non riuscito">
          {error}
        </AdminNotice>
      ) : null}
      {!hasData && loading ? <AdminLoading text={loadingText} /> : null}
      {!hasData && !loading && error ? <AdminError message={error} onRetry={onRetry} /> : null}
    </View>
  );

  return (
    <FlatList
      data={rows}
      keyExtractor={(item) => keyExtractor(item)}
      renderItem={({ item, index }) => renderItem(item, index)}
      ListHeaderComponent={listHeader}
      ListEmptyComponent={
        hasData && !loading ? <AdminEmpty text={emptyText} hint={emptyHint} icon={emptyIcon ?? 'checkmark-done-outline'} /> : undefined
      }
      contentContainerStyle={styles.listContent}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            onRefresh();
          }}
          tintColor={theme.colors.primary.blue}
        />
      }
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      initialNumToRender={5}
      maxToRenderPerBatch={5}
      windowSize={9}
    />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Intestazioni e persone
// ─────────────────────────────────────────────────────────────────────────────

/** Pill con il ruolo dell'utente. */
export function RoleBadge({ role, style }: { role?: string | null; style?: StyleProp<ViewStyle> }) {
  if (!role) return null;
  return <AdminBadge label={roleLabel(role)} tone={roleTone(role)} style={style} />;
}

export interface CardHeaderProps {
  title: string;
  /** Riga secondaria (luogo, email, ...) */
  subtitle?: string | null;
  /** Riga piccola (date) */
  meta?: string | null;
  /** Nodo a destra (badge di stato) */
  right?: React.ReactNode;
  /** Titolo in colore d'accento (link / URL) */
  accentTitle?: boolean;
  titleLines?: number;
  onPressTitle?: () => void;
}

/** Titolo della card con sottotitolo, data e badge a destra. */
export function CardHeader({ title, subtitle, meta, right, accentTitle, titleLines = 3, onPressTitle }: CardHeaderProps) {
  const p = useAdminPalette();
  const titleNode = (
    <Text
      style={[styles.cardTitle, { color: accentTitle || onPressTitle ? p.accent : p.text }]}
      numberOfLines={titleLines}
    >
      {title}
    </Text>
  );
  return (
    <View style={styles.cardHeader}>
      <View style={styles.flex}>
        {onPressTitle ? (
          <TouchableOpacity onPress={onPressTitle} activeOpacity={0.6}>
            {titleNode}
          </TouchableOpacity>
        ) : (
          titleNode
        )}
        {subtitle ? (
          <Text style={[styles.cardSubtitle, { color: p.secondary }]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
        {meta ? (
          <Text style={[styles.cardMeta, { color: p.tertiary }]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.cardHeaderRight}>{right}</View> : null}
    </View>
  );
}

export interface PersonLineProps {
  /** Etichetta prima del nome (default "Da") */
  label?: string;
  profile?: AdminProfileLite | null;
  /** Testo se il profilo manca (es. l'id utente) */
  fallback?: string;
  /** Tocco sul nome (es. scheda admin dell'utente) */
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** "Da: Nome Cognome [Ruolo]" con nome premibile. */
export function PersonLine({ label = 'Da', profile, fallback, onPress, style }: PersonLineProps) {
  const p = useAdminPalette();
  const name = adminDisplayName(profile, fallback || 'Utente');
  const content = (
    <View style={[styles.personRow, style]}>
      <Text style={[styles.personLabel, { color: p.secondary }]}>{label}:</Text>
      <Text style={[styles.personName, { color: onPress ? p.accent : p.text }]} numberOfLines={1}>
        {name}
      </Text>
      <RoleBadge role={profile?.role} />
      {onPress ? <Ionicons name="chevron-forward" size={14} color={p.tertiary} /> : null}
    </View>
  );
  return onPress ? (
    <TouchableOpacity onPress={onPress} activeOpacity={0.6} hitSlop={{ top: 6, bottom: 6, left: 0, right: 0 }}>
      {content}
    </TouchableOpacity>
  ) : (
    content
  );
}

/** Titoletto in maiuscolo dentro una card (es. "Host richiedente"). */
export function BlockTitle({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const p = useAdminPalette();
  return <Text style={[styles.blockTitle, { color: p.secondary }, style]}>{children}</Text>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Testo con link
// ─────────────────────────────────────────────────────────────────────────────

const URL_SPLIT = /(https?:\/\/[^\s]+)/g;
const URL_TEST = /^https?:\/\/\S+$/;

/** Testo con i link http(s) cliccabili (aperti nel browser integrato). */
export function LinkifiedText({
  text,
  style,
  numberOfLines,
}: {
  text: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  const p = useAdminPalette();
  const parts = text.split(URL_SPLIT);
  return (
    <Text style={[styles.bodyText, { color: p.text }, style]} numberOfLines={numberOfLines}>
      {parts.map((part, i) =>
        URL_TEST.test(part) ? (
          <Text
            key={`l-${i}`}
            style={[styles.link, { color: p.accent }]}
            onPress={() => {
              void openInBrowser(part);
            }}
          >
            {part}
          </Text>
        ) : (
          <Text key={`t-${i}`}>{part}</Text>
        )
      )}
    </Text>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Media
// ─────────────────────────────────────────────────────────────────────────────

export interface MediaGridProps {
  /** URL così come arrivano dalle API (vengono risolti con resolveMediaUrl) */
  urls: ReadonlyArray<string>;
  /** Colonne della griglia (default 3) */
  columns?: number;
  /** Miniature mostrate; le altre si vedono scorrendo nel viewer (default 9) */
  maxVisible?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Griglia di miniature quadrate: il tocco apre il viewer a schermo intero con TUTTE le
 * immagini (scorrimento e zoom). Ogni miniatura mostra "n/tot"; sull'ultima visibile
 * compare "+N" se ce ne sono altre.
 */
export function MediaGrid({ urls, columns = 3, maxVisible = 9, gap = 6, style }: MediaGridProps) {
  const [width, setWidth] = useState(0);
  const resolved = useMemo(
    () => urls.map((u) => resolveMediaUrl(u)).filter((u) => u.length > 0),
    [urls]
  );

  if (resolved.length === 0) return null;

  const visible = resolved.slice(0, Math.max(1, maxVisible));
  const hidden = resolved.length - visible.length;
  const cols = Math.max(1, columns);
  const tile = width > 0 ? Math.floor((width - gap * (cols - 1)) / cols) : 0;

  return (
    <View
      style={[styles.grid, { gap }, style]}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (Math.abs(w - width) > 1) setWidth(w);
      }}
    >
      {tile > 0
        ? visible.map((uri, i) => {
            const showMore = hidden > 0 && i === visible.length - 1;
            let overlay: React.ReactNode;
            if (showMore) {
              overlay = (
                <View style={styles.moreOverlay}>
                  <Text style={styles.moreText}>+{hidden}</Text>
                </View>
              );
            } else if (resolved.length > 1) {
              overlay = (
                <View style={styles.indexPill}>
                  <Text style={styles.indexText}>
                    {i + 1}/{resolved.length}
                  </Text>
                </View>
              );
            }
            return (
              <AdminImage
                key={`${uri}-${i}`}
                uri={uri}
                images={resolved}
                index={i}
                width={tile}
                height={tile}
                radius={theme.borderRadius.md}
                overlay={overlay}
              />
            );
          })
        : null}
    </View>
  );
}

/** Riquadro "Apri video": i video si aprono nel browser integrato. */
export function VideoTile({ url, label = 'Apri video', style }: { url?: string | null; label?: string; style?: StyleProp<ViewStyle> }) {
  const p = useAdminPalette();
  const resolved = resolveMediaUrl(url);
  if (!resolved) return null;
  return (
    <TouchableOpacity
      onPress={() => {
        void openInBrowser(resolved);
      }}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.video, { backgroundColor: p.inputBg, borderColor: p.border }, style]}
    >
      <View style={[styles.videoIcon, { backgroundColor: `${p.accent}1F` }]}>
        <Ionicons name="play" size={18} color={p.accent} />
      </View>
      <View style={styles.flex}>
        <Text style={[styles.videoTitle, { color: p.text }]}>{label}</Text>
        <Text style={[styles.videoHint, { color: p.secondary }]} numberOfLines={1}>
          Si apre nel browser
        </Text>
      </View>
      <Ionicons name="open-outline" size={18} color={p.tertiary} />
    </TouchableOpacity>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Stili
// ─────────────────────────────────────────────────────────────────────────────

export const sharedStyles = StyleSheet.create({
  /** Spaziatura verticale tra i blocchi di una card */
  gapTop: { marginTop: theme.spacing.md },
  gapTopSm: { marginTop: theme.spacing.sm },
  /** Testo secondario piccolo */
  hint: { ...theme.typography.footnote },
  /** Testo introduttivo sopra la lista */
  intro: { marginBottom: theme.spacing.md },
  /** Citazione con barra a sinistra (commenti, snippet bio) */
  quote: {
    borderLeftWidth: 3,
    paddingLeft: theme.spacing.md,
    paddingVertical: 2,
  },
  /** Riga di pulsanti secondari */
  buttonsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginTop: theme.spacing.md },
});

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  listContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.xs,
    paddingBottom: 48,
  },

  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
  cardHeaderRight: { alignItems: 'flex-end', gap: 4 },
  cardTitle: { ...theme.typography.headline, fontWeight: '700' },
  cardSubtitle: { ...theme.typography.footnote, marginTop: 2 },
  cardMeta: { ...theme.typography.caption1, marginTop: 2 },

  personRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: theme.spacing.sm },
  personLabel: { ...theme.typography.footnote },
  personName: { ...theme.typography.footnote, fontWeight: '600', flexShrink: 1 },

  blockTitle: {
    ...theme.typography.caption1,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: theme.spacing.md,
    marginBottom: 2,
  },

  bodyText: { ...theme.typography.subheadline },
  link: { textDecorationLine: 'underline' },

  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: theme.spacing.md },
  moreOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  indexPill: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  indexText: { color: '#FFFFFF', fontSize: 10, fontWeight: '600' },

  video: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.md,
    marginTop: theme.spacing.md,
  },
  videoIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoTitle: { ...theme.typography.subheadline, fontWeight: '600' },
  videoHint: { ...theme.typography.caption1, marginTop: 1 },
});
