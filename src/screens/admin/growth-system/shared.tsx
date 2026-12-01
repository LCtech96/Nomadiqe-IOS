/**
 * Pannello admin · sezioni "Crescita" e "Sistema" (referral, link prenotazione host,
 * host via invito, blog pagina iniziale, eventi email Resend).
 *
 * Pezzi condivisi solo da queste schermate:
 *  - GrowthList: FlatList con header, stati caricamento/errore/vuoto, pull-to-refresh,
 *    footer e paginazione (onEndReached).
 *  - SheetModal: foglio modale con titolo e pulsante chiudi (dettagli).
 *  - ProgressBar, StepTimeline, MiniStatRow, LinkText: piccoli blocchi grafici.
 *  - Etichette italiane: ruoli, stati dei referral, tipi di evento Resend.
 *  - Utility: pickOne (relazioni Supabase array|oggetto), matchesQuery, formatPercent, ecc.
 */

import React from 'react';
import {
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { theme } from '../../../theme';
import {
  ADMIN_TONE_COLORS,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  adminStatusInfo,
  useAdminPalette,
  type AdminIconName,
  type AdminTone,
} from '../components/AdminUI';

// ─────────────────────────────────────────────────────────────────────────────
// Utility
// ─────────────────────────────────────────────────────────────────────────────

/** Le relazioni Supabase (join) possono arrivare come oggetto o come array di un elemento. */
export function pickOne<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value.length > 0 ? value[0] ?? null : null;
  return value ?? null;
}

/** Numero sicuro (stringhe numeriche comprese); 0 se non valido. */
export function toNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** true se la query (già in minuscolo e senza spazi ai lati) compare in uno dei campi. */
export function matchesQuery(query: string, fields: ReadonlyArray<string | null | undefined>): boolean {
  if (!query) return true;
  for (const f of fields) {
    if (f && f.toLowerCase().includes(query)) return true;
  }
  return false;
}

/** Percentuale in formato italiano con una cifra decimale ("12,5%"). */
export function formatPercent(value: unknown, digits = 1): string {
  const n = toNumber(value);
  return `${n.toFixed(digits).replace('.', ',')}%`;
}

/** Numero intero con separatore delle migliaia italiano ("1.234"). */
export function formatInt(value: unknown): string {
  const n = Math.round(toNumber(value));
  const s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${s}` : s;
}

/** Dimensione file leggibile ("3,2 MB"). */
export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** Vibrazione leggera di conferma dopo un'azione riuscita. */
export function hapticSuccess(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

// ─────────────────────────────────────────────────────────────────────────────
// Etichette italiane
// ─────────────────────────────────────────────────────────────────────────────

/** Ruolo utente in italiano. */
export function growthRoleLabel(role?: string | null): string {
  switch ((role || '').trim().toLowerCase()) {
    case '':
      return '';
    case 'host':
      return 'Host';
    case 'creator':
      return 'Creator';
    case 'jolly':
      return 'Jolly';
    case 'traveler':
    case 'traveller':
    case 'guest':
      return 'Viaggiatore';
    case 'cleaner':
      return 'Cleaner';
    case 'manager':
      return 'Manager';
    case 'admin':
      return 'Admin';
    default:
      return String(role);
  }
}

/** Stato di un invito referral (host_referrals / creator_referrals) in italiano. */
export function referralStatusInfo(status?: string | null): { label: string; tone: AdminTone } {
  switch ((status || '').trim().toLowerCase()) {
    case '':
    case 'pending':
      return { label: 'In attesa di registrazione', tone: 'warning' };
    case 'waitlist_registered':
      return { label: 'Iscritto in waitlist', tone: 'info' };
    case 'approved':
      return { label: 'Waitlist approvata', tone: 'primary' };
    case 'profile_created':
      return { label: 'Profilo creato', tone: 'primary' };
    case 'first_property_onboarded':
      return { label: 'Prima struttura completata', tone: 'success' };
    case 'platform_unlocked':
      return { label: 'Accesso definitivo', tone: 'success' };
    case 'first_booking_received':
      return { label: 'Prima prenotazione', tone: 'success' };
    default:
      return adminStatusInfo(status);
  }
}

export interface ResendEventInfo {
  label: string;
  tone: AdminTone;
  icon: AdminIconName;
}

/** Tipo di evento webhook Resend (email.sent, email.bounced, ...) in italiano, con tono e icona. */
export function resendEventInfo(eventType?: string | null): ResendEventInfo {
  const t = (eventType || '').trim().toLowerCase();
  switch (t) {
    case 'email.sent':
      return { label: 'Inviata', tone: 'info', icon: 'paper-plane-outline' };
    case 'email.delivered':
      return { label: 'Consegnata', tone: 'success', icon: 'checkmark-done-outline' };
    case 'email.delivery_delayed':
      return { label: 'Consegna in ritardo', tone: 'warning', icon: 'time-outline' };
    case 'email.bounced':
      return { label: 'Bounce', tone: 'error', icon: 'arrow-undo-outline' };
    case 'email.complained':
      return { label: 'Segnalata come spam', tone: 'error', icon: 'flag-outline' };
    case 'email.failed':
      return { label: 'Invio fallito', tone: 'error', icon: 'close-circle-outline' };
    case 'email.opened':
      return { label: 'Aperta', tone: 'primary', icon: 'mail-open-outline' };
    case 'email.clicked':
      return { label: 'Click su link', tone: 'primary', icon: 'hand-left-outline' };
    case 'email.suppressed':
      return { label: 'Soppressa', tone: 'neutral', icon: 'ban-outline' };
    default: {
      // Tipi non previsti: stessa logica di colore del sito (badgeClassForEventType)
      const tone: AdminTone =
        t.includes('bounced') || t.includes('failed') || t.includes('complained')
          ? 'error'
          : t.includes('delivered') || t.includes('sent')
            ? 'success'
            : t.includes('opened') || t.includes('clicked')
              ? 'primary'
              : t.includes('delayed')
                ? 'warning'
                : 'neutral';
      return { label: eventType || 'Evento', tone, icon: 'mail-outline' };
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Lista
// ─────────────────────────────────────────────────────────────────────────────

export interface GrowthListProps<T> {
  /** Elementi da mostrare (già filtrati) */
  items: ReadonlyArray<T>;
  /** true quando il primo caricamento è arrivato (anche se la lista è vuota) */
  loaded: boolean;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
  onRetry: () => void;
  keyExtractor: (item: T) => string;
  renderItem: (item: T, index: number) => React.ReactElement;
  /** Contenuto sopra la lista (introduzione, statistiche, filtri, ricerca) */
  header?: React.ReactNode;
  /** Contenuto sotto la lista (paginazione, totali) */
  footer?: React.ReactNode;
  emptyText?: string;
  emptyHint?: string;
  emptyIcon?: AdminIconName;
  loadingText?: string;
  onEndReached?: () => void;
}

/** FlatList delle sezioni Crescita/Sistema con tutti gli stati gestiti. */
export function GrowthList<T>({
  items,
  loaded,
  loading,
  refreshing,
  error,
  onRefresh,
  onRetry,
  keyExtractor,
  renderItem,
  header,
  footer,
  emptyText,
  emptyHint,
  emptyIcon,
  loadingText,
  onEndReached,
}: GrowthListProps<T>) {
  const listHeader = (
    <View>
      {header}
      {error && loaded ? (
        <AdminNotice tone="warning" title="Aggiornamento non riuscito" style={styles.noticeGap}>
          {error}
        </AdminNotice>
      ) : null}
      {!loaded && loading ? <AdminLoading text={loadingText} /> : null}
      {!loaded && !loading && error ? <AdminError message={error} onRetry={onRetry} /> : null}
    </View>
  );

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => keyExtractor(item)}
      renderItem={({ item, index }) => renderItem(item, index)}
      ListHeaderComponent={listHeader}
      ListEmptyComponent={
        loaded && !loading ? (
          <AdminEmpty text={emptyText} hint={emptyHint} icon={emptyIcon ?? 'file-tray-outline'} />
        ) : undefined
      }
      ListFooterComponent={loaded && items.length > 0 && footer ? <View>{footer}</View> : undefined}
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
      onEndReached={
        onEndReached
          ? () => {
              onEndReached();
            }
          : undefined
      }
      onEndReachedThreshold={0.4}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      initialNumToRender={8}
      maxToRenderPerBatch={8}
      windowSize={11}
    />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Foglio modale
// ─────────────────────────────────────────────────────────────────────────────

export interface SheetModalProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children?: React.ReactNode;
}

/** Foglio modale (pageSheet su iOS) con intestazione e contenuto scorrevole. */
export function SheetModal({ visible, title, subtitle, onClose, children }: SheetModalProps) {
  const p = useAdminPalette();
  const insets = useSafeAreaInsets();
  const bg = p.isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.secondaryBackground;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.sheet, { backgroundColor: bg }]}>
        <View style={[styles.sheetHeader, { borderBottomColor: p.border }]}>
          <View style={styles.flex}>
            <Text style={[styles.sheetTitle, { color: p.text }]} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={[styles.sheetSubtitle, { color: p.secondary }]} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <TouchableOpacity
            onPress={onClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Chiudi"
            style={[styles.sheetClose, { backgroundColor: p.card }]}
          >
            <Ionicons name="close" size={20} color={p.text} />
          </TouchableOpacity>
        </View>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.sheetContent, { paddingBottom: insets.bottom + 32 }]}
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Blocchi grafici
// ─────────────────────────────────────────────────────────────────────────────

/** Barra di avanzamento 0–100%. */
export function ProgressBar({ percent, color, style }: { percent: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const p = useAdminPalette();
  const value = Math.min(Math.max(toNumber(percent), 0), 100);
  return (
    <View style={[styles.progressTrack, { backgroundColor: p.inputBg }, style]}>
      <View style={[styles.progressFill, { width: `${value}%` as `${number}%`, backgroundColor: color ?? p.accent }]} />
    </View>
  );
}

export interface TimelineStep {
  label: string;
  /** Data della tappa (null = non ancora raggiunta) */
  date?: string | null;
  /** Testo della data già formattato */
  dateText?: string;
}

/** Tappe in riga (es. Invito → Waitlist → Approvato → Completato) con spunta se raggiunte. */
export function StepTimeline({ steps, style }: { steps: ReadonlyArray<TimelineStep>; style?: StyleProp<ViewStyle> }) {
  const p = useAdminPalette();
  return (
    <View style={[styles.timeline, style]}>
      {steps.map((s, i) => {
        const done = !!s.date;
        return (
          <View key={`${s.label}-${i}`} style={styles.timelineStep}>
            <Ionicons
              name={done ? 'checkmark-circle' : 'ellipse-outline'}
              size={16}
              color={done ? theme.colors.success : p.tertiary}
            />
            <Text style={[styles.timelineLabel, { color: done ? p.text : p.tertiary }]} numberOfLines={1}>
              {s.label}
            </Text>
            <Text style={[styles.timelineDate, { color: p.secondary }]} numberOfLines={1}>
              {done ? s.dateText ?? '' : '—'}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export interface MiniStat {
  label: string;
  value: string;
  tone?: AdminTone;
}

/** Riga di piccoli valori affiancati (click, prenotazioni, importi) dentro una card. */
export function MiniStatRow({ items, style }: { items: ReadonlyArray<MiniStat>; style?: StyleProp<ViewStyle> }) {
  const p = useAdminPalette();
  return (
    <View style={[styles.miniRow, { backgroundColor: p.inputBg }, style]}>
      {items.map((it, i) => (
        <View
          key={`${it.label}-${i}`}
          style={[styles.miniCell, i > 0 && { borderLeftColor: p.border, borderLeftWidth: StyleSheet.hairlineWidth }]}
        >
          <Text
            style={[styles.miniValue, { color: it.tone ? ADMIN_TONE_COLORS[it.tone] : p.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {it.value}
          </Text>
          <Text style={[styles.miniLabel, { color: p.secondary }]} numberOfLines={1}>
            {it.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Riga con icona e testo; se onPress è presente il testo è in colore d'accento (link). */
export function IconLine({
  icon,
  children,
  onPress,
  color,
  numberOfLines = 2,
  style,
  textStyle,
}: {
  icon: AdminIconName;
  children: React.ReactNode;
  onPress?: () => void;
  color?: string;
  numberOfLines?: number;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const p = useAdminPalette();
  const tint = color ?? (onPress ? p.accent : p.secondary);
  const inner = (
    <View style={[styles.iconLine, style]}>
      <Ionicons name={icon} size={14} color={onPress ? p.accent : p.tertiary} style={styles.iconLineIcon} />
      <Text style={[styles.iconLineText, { color: tint }, textStyle]} numberOfLines={numberOfLines}>
        {children}
      </Text>
      {onPress ? <Ionicons name="chevron-forward" size={14} color={p.tertiary} /> : null}
    </View>
  );
  return onPress ? (
    <TouchableOpacity onPress={onPress} activeOpacity={0.6} hitSlop={{ top: 4, bottom: 4 }}>
      {inner}
    </TouchableOpacity>
  ) : (
    inner
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Stili condivisi
// ─────────────────────────────────────────────────────────────────────────────

/** Stili di testo usati dalle card delle schermate Crescita/Sistema. */
export const growthStyles = StyleSheet.create({
  intro: { ...theme.typography.footnote, marginBottom: theme.spacing.md },
  hint: { ...theme.typography.caption1 },
  cardTop: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: theme.spacing.xs },
  cardTopRight: { marginLeft: 'auto' },
  cardTitle: { ...theme.typography.headline, marginTop: theme.spacing.sm },
  cardSubtitle: { ...theme.typography.footnote, marginTop: 2 },
  cardMeta: { ...theme.typography.caption1 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: theme.spacing.md },
  gapTop: { marginTop: theme.spacing.sm },
  gapTopLg: { marginTop: theme.spacing.md },
  searchGap: { marginBottom: theme.spacing.sm },
  segmentGap: { marginBottom: theme.spacing.md },
  statsGap: { marginBottom: theme.spacing.md },
  buttonsRow: { flexDirection: 'row', gap: theme.spacing.sm, marginTop: theme.spacing.md },
  flex: { flex: 1 },
  footerText: { ...theme.typography.caption1, textAlign: 'center', paddingVertical: theme.spacing.md },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.xs,
    paddingBottom: 48,
  },
  noticeGap: { marginBottom: theme.spacing.md },

  // Foglio modale
  sheet: { flex: 1 },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: theme.spacing.md,
  },
  sheetTitle: { ...theme.typography.headline, fontSize: 18, fontWeight: '700' },
  sheetSubtitle: { ...theme.typography.caption1, marginTop: 1 },
  sheetClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.lg,
  },

  // Barra di avanzamento
  progressTrack: { height: 8, borderRadius: 4, overflow: 'hidden', width: '100%' },
  progressFill: { height: '100%', borderRadius: 4 },

  // Tappe
  timeline: { flexDirection: 'row', gap: theme.spacing.xs },
  timelineStep: { flex: 1, alignItems: 'center', minWidth: 0 },
  timelineLabel: { ...theme.typography.caption2, fontWeight: '600', marginTop: 3, textAlign: 'center' },
  timelineDate: { ...theme.typography.caption2, marginTop: 1, textAlign: 'center' },

  // Mini statistiche
  miniRow: {
    flexDirection: 'row',
    borderRadius: theme.borderRadius.xl,
    paddingVertical: theme.spacing.sm,
  },
  miniCell: { flex: 1, alignItems: 'center', paddingHorizontal: theme.spacing.xs, minWidth: 0 },
  miniValue: { ...theme.typography.subheadline, fontWeight: '700' },
  miniLabel: { ...theme.typography.caption2, marginTop: 2 },

  // Riga con icona
  iconLine: { flexDirection: 'row', alignItems: 'center', paddingVertical: 3 },
  iconLineIcon: { marginRight: 6 },
  iconLineText: { ...theme.typography.footnote, flex: 1 },
});
