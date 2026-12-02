/**
 * Componenti condivisi delle schermate native delle collaborazioni:
 * stato, indicatore degli step, pulsanti, stelle del rating, galleria screenshot,
 * scadenza dei biglietti e cronologia degli eventi.
 * Palette e componenti base da ../bookings/bookingUi (solo import).
 */

import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { format } from 'date-fns';
import { it as localeIt } from 'date-fns/locale';

import { theme } from '../../theme';
import {
  collabStepDefs,
  collabStepPosition,
  parseCollabDate,
  type CollabEvent,
} from '../../services/collaboration.service';
import { useBookingPalette } from '../bookings/bookingUi';
import {
  COLLAB_STATUS_LABELS,
  COLLAB_STEP_DESCRIPTIONS,
  COLLAB_STEP_LABELS,
  CT,
  HIDDEN_EVENT_ACTIONS,
  collabEventText,
} from './collabTexts';

export type CollabTone = 'success' | 'warning' | 'error' | 'neutral' | 'info';

const TONE_COLORS: Record<CollabTone, string> = {
  success: theme.colors.success,
  warning: theme.colors.warning,
  error: theme.colors.error,
  neutral: '#8E8E93',
  info: theme.colors.primary.blue,
};

/** Giallo della controproposta (come la vecchia app). */
export const COUNTER_YELLOW = '#FFCC00';
export const COUNTER_YELLOW_TEXT = '#5C4400';

// ─── Date ──────────────────────────────────────────────────────────────────

/** "12 mar 2026" (accetta YYYY-MM-DD senza spostare il giorno e timestamp ISO). */
export function formatCollabDate(value: string | null | undefined): string {
  const d = parseCollabDate(value);
  return d ? format(d, 'd MMM yyyy', { locale: localeIt }) : '—';
}

/** "12 marzo, 18:30". */
export function formatCollabDateTime(value: string | null | undefined): string {
  const d = parseCollabDate(value);
  return d ? format(d, "d MMMM yyyy', 'HH:mm", { locale: localeIt }) : '—';
}

/** Notti tra due date YYYY-MM-DD (null se mancanti o non valide). */
export function collabNightsBetween(start: string | null | undefined, end: string | null | undefined): number | null {
  const a = parseCollabDate(start);
  const b = parseCollabDate(end);
  if (!a || !b) return null;
  const diff = Math.round((b.getTime() - a.getTime()) / 86_400_000);
  return diff > 0 ? diff : null;
}

// ─── Stato ─────────────────────────────────────────────────────────────────

/** Etichetta + colore dello stato di una collaborazione. */
export function collabStatusInfo(status: string | null | undefined): { label: string; tone: CollabTone } {
  const s = status || 'pending';
  const label = COLLAB_STATUS_LABELS[s] || s;
  switch (s) {
    case 'pending':
      return { label, tone: 'warning' };
    case 'approved':
    case 'negotiation':
    case 'contract_pending':
      return { label, tone: 'info' };
    case 'active':
    case 'completed':
      return { label, tone: 'success' };
    case 'rejected':
      return { label, tone: 'error' };
    default:
      return { label, tone: 'neutral' };
  }
}

/** Etichetta + colore dello stato di una prenotazione di servizio jolly (jolly-booking-detail del sito). */
export function collabBookingStatusInfo(status: string | null | undefined): { label: string; tone: CollabTone } {
  const s = status || 'pending';
  if (s === 'pending') return { label: CT.booking.statusPending, tone: 'warning' };
  if (['active', 'approved', 'negotiation', 'contract_pending'].includes(s)) {
    return { label: CT.booking.statusConfirmed, tone: 'success' };
  }
  if (s === 'completed') return { label: CT.booking.statusDone, tone: 'success' };
  return collabStatusInfo(s);
}

// ─── Pulsanti ──────────────────────────────────────────────────────────────

type ButtonVariant = 'primary' | 'outline' | 'ghost' | 'danger' | 'success' | 'yellow';

/** Pulsante con icona opzionale (Button di components/ui non accetta icone). */
export function CollabActionButton({
  label,
  icon,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  compact = false,
  accessibilityLabel,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
  accessibilityLabel?: string;
}) {
  const p = useBookingPalette();
  const isDisabled = disabled || loading;
  let bg = 'transparent';
  let fg = p.text;
  let border: string | undefined;
  switch (variant) {
    case 'primary':
      bg = theme.colors.primary.blue;
      fg = '#FFFFFF';
      break;
    case 'success':
      bg = theme.colors.success;
      fg = '#FFFFFF';
      break;
    case 'danger':
      bg = theme.colors.error;
      fg = '#FFFFFF';
      break;
    case 'yellow':
      bg = COUNTER_YELLOW;
      fg = COUNTER_YELLOW_TEXT;
      break;
    case 'outline':
      border = p.border;
      fg = p.text;
      break;
    case 'ghost':
      fg = theme.colors.error;
      break;
  }
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled: isDisabled }}
      style={[
        styles.button,
        compact && styles.buttonCompact,
        { backgroundColor: bg },
        border ? { borderWidth: 1, borderColor: border } : null,
        isDisabled && styles.disabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={compact ? 16 : 18} color={fg} style={styles.buttonIcon} /> : null}
          <Text style={[compact ? styles.buttonTextCompact : styles.buttonText, { color: fg }]} numberOfLines={1}>
            {label}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}

/** Pulsante tondo (rifiuta / controproposta / accetta) come nella vecchia app. */
export function RoundActionButton({
  icon,
  color,
  iconColor = '#FFFFFF',
  label,
  onPress,
  disabled,
  loading,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  iconColor?: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  const p = useBookingPalette();
  return (
    <View style={styles.roundWrap}>
      <TouchableOpacity
        style={[styles.roundBtn, { backgroundColor: color }, (disabled || loading) && styles.disabled]}
        onPress={onPress}
        disabled={disabled || loading}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        {loading ? <ActivityIndicator size="small" color={iconColor} /> : <Ionicons name={icon} size={26} color={iconColor} />}
      </TouchableOpacity>
      <Text style={[styles.roundLabel, { color: p.secondary }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

// ─── Indicatore degli step ─────────────────────────────────────────────────

const TERMINAL_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  completed: 'trophy-outline',
  rejected: 'close-circle',
  expired: 'hourglass-outline',
  cancelled: 'ban-outline',
};

export function CollabStepIndicator({
  guarantee,
  currentStep,
  status,
}: {
  guarantee: boolean;
  currentStep: number | null | undefined;
  status: string | null | undefined;
}) {
  const p = useBookingPalette();
  const s = status || 'pending';
  const terminal = ['completed', 'rejected', 'expired', 'cancelled'].includes(s);

  if (terminal) {
    const tone = collabStatusInfo(s).tone;
    const color = TONE_COLORS[tone];
    return (
      <View style={[styles.terminalBox, { backgroundColor: `${color}14`, borderColor: `${color}44` }]}>
        <Ionicons name={TERMINAL_ICONS[s] || 'information-circle-outline'} size={34} color={color} />
        <Text style={[styles.terminalTitle, { color: p.text }]}>{CT.terminal[s] || collabStatusInfo(s).label}</Text>
      </View>
    );
  }

  const defs = collabStepDefs(guarantee);
  const { index, total } = collabStepPosition(currentStep, guarantee);
  const stepNumber = defs[index] ?? 1;
  return (
    <View style={[styles.stepBox, { backgroundColor: p.card }]}>
      <View style={styles.stepTopRow}>
        <View style={styles.flex1}>
          <Text style={[styles.stepOf, { color: p.secondary }]}>{CT.stepOf(index + 1, total)}</Text>
          <Text style={[styles.stepLabel, { color: p.text }]}>{COLLAB_STEP_LABELS[stepNumber]}</Text>
        </View>
        <View style={styles.dots}>
          {defs.map((n, i) => (
            <View
              key={n}
              style={[
                styles.dot,
                {
                  backgroundColor:
                    i < index ? theme.colors.success : i === index ? theme.colors.primary.blue : p.border,
                },
              ]}
            />
          ))}
        </View>
      </View>
      <Text style={[styles.stepDescription, { color: p.secondary }]}>{COLLAB_STEP_DESCRIPTIONS[stepNumber]}</Text>
    </View>
  );
}

// ─── Rating ────────────────────────────────────────────────────────────────

export function RatingStars({
  value,
  onChange,
  size = 30,
  disabled,
}: {
  value: number;
  onChange?: (v: number) => void;
  size?: number;
  disabled?: boolean;
}) {
  const p = useBookingPalette();
  return (
    <View style={styles.starsRow} accessibilityRole={onChange ? 'adjustable' : undefined}>
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = n <= value;
        const star = (
          <Ionicons name={filled ? 'star' : 'star-outline'} size={size} color={filled ? '#F5A623' : p.secondary} />
        );
        if (!onChange) {
          return (
            <View key={n} style={styles.starCell}>
              {star}
            </View>
          );
        }
        return (
          <TouchableOpacity
            key={n}
            style={styles.starCell}
            onPress={() => onChange(n)}
            disabled={disabled}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            accessibilityRole="button"
            accessibilityLabel={`${n} ${n === 1 ? 'stella' : 'stelle'}`}
          >
            {star}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ─── Galleria screenshot ───────────────────────────────────────────────────

export function ScreenshotGallery({
  title,
  urls,
  onOpen,
}: {
  title: string;
  urls: string[];
  onOpen: (urls: string[], index: number) => void;
}) {
  const p = useBookingPalette();
  if (urls.length === 0) return null;
  return (
    <View style={styles.gallery}>
      <Text style={[styles.galleryTitle, { color: p.secondary }]}>{title}</Text>
      <View style={styles.galleryGrid}>
        {urls.map((url, i) => (
          <TouchableOpacity
            key={`${url}-${i}`}
            style={[styles.galleryCell, i % 3 === 2 && styles.galleryCellLast]}
            onPress={() => onOpen(urls, i)}
            accessibilityRole="imagebutton"
            accessibilityLabel={`${title}: immagine ${i + 1}`}
          >
            <Image source={{ uri: url }} style={[styles.galleryImage, { borderColor: p.border }]} contentFit="cover" />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

// ─── Scadenza biglietti ────────────────────────────────────────────────────

export function DeadlineBadge({ dueAt }: { dueAt: string | null | undefined }) {
  const p = useBookingPalette();
  const due = parseCollabDate(dueAt);
  if (!due) return null;
  const hoursLeft = Math.max(0, Math.ceil((due.getTime() - Date.now()) / 3_600_000));
  const color = hoursLeft > 12 ? theme.colors.warning : theme.colors.error;
  return (
    <View style={[styles.deadline, { backgroundColor: `${color}14`, borderColor: `${color}55` }]}>
      <Ionicons name="time-outline" size={18} color={color} style={styles.deadlineIcon} />
      <Text style={[styles.deadlineText, { color: p.text }]}>
        {hoursLeft > 0 ? CT.deadline(formatCollabDateTime(dueAt), hoursLeft) : CT.deadlinePassed}
      </Text>
    </View>
  );
}

// ─── Cronologia ────────────────────────────────────────────────────────────

export function CollabTimeline({
  events,
  viewerRole,
  counterpartName,
}: {
  events: CollabEvent[];
  viewerRole: 'initiator' | 'target';
  counterpartName: string;
}) {
  const p = useBookingPalette();
  const [open, setOpen] = useState(false);
  const visible = useMemo(
    () =>
      events
        .filter((ev) => !HIDDEN_EVENT_ACTIONS.has(ev.action))
        .slice()
        .sort((a, b) => (parseCollabDate(b.at)?.getTime() ?? 0) - (parseCollabDate(a.at)?.getTime() ?? 0)),
    [events]
  );
  if (visible.length === 0) return null;

  return (
    <View style={[styles.timeline, { backgroundColor: p.card }]}>
      <TouchableOpacity
        style={styles.timelineHeader}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Ionicons name="time-outline" size={18} color={p.text} style={styles.timelineHeaderIcon} />
        <Text style={[styles.timelineTitle, { color: p.text }]}>
          {CT.timelineTitle} ({visible.length})
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={p.secondary} />
      </TouchableOpacity>
      {open
        ? visible.map((ev, i) => {
            const actor: 'viewer' | 'counterpart' | 'system' =
              ev.actor_role === 'initiator' || ev.actor_role === 'target'
                ? ev.actor_role === viewerRole
                  ? 'viewer'
                  : 'counterpart'
                : 'system';
            const who = actor === 'viewer' ? CT.you : actor === 'counterpart' ? counterpartName : CT.nomadiqe;
            return (
              <View key={`${ev.at}-${ev.action}-${i}`} style={[styles.eventRow, { borderTopColor: p.border }]}>
                <View
                  style={[
                    styles.eventDot,
                    {
                      backgroundColor:
                        actor === 'viewer'
                          ? theme.colors.primary.blue
                          : actor === 'counterpart'
                            ? theme.colors.success
                            : '#8E8E93',
                    },
                  ]}
                />
                <View style={styles.flex1}>
                  <Text style={[styles.eventText, { color: p.text }]}>
                    {collabEventText(ev, actor, counterpartName)}
                  </Text>
                  <Text style={[styles.eventMeta, { color: p.secondary }]}>
                    {who} · {formatCollabDateTime(ev.at)}
                  </Text>
                </View>
              </View>
            );
          })
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  disabled: { opacity: 0.5 },
  button: {
    minHeight: 46,
    borderRadius: theme.borderRadius.button,
    paddingHorizontal: theme.spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.sm,
  },
  buttonCompact: { minHeight: 36, paddingHorizontal: theme.spacing.md, alignSelf: 'flex-start' },
  buttonIcon: { marginRight: 6 },
  buttonText: { ...theme.typography.headline, fontWeight: '600' },
  buttonTextCompact: { ...theme.typography.subheadline, fontWeight: '600' },
  roundWrap: { alignItems: 'center', width: 96 },
  roundBtn: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  roundLabel: { ...theme.typography.caption1, fontWeight: '600', marginTop: 6 },
  terminalBox: {
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: theme.borderRadius.xl,
    paddingVertical: theme.spacing.xl,
    paddingHorizontal: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  terminalTitle: { ...theme.typography.title3, fontWeight: '700', marginTop: theme.spacing.sm, textAlign: 'center' },
  stepBox: { borderRadius: theme.borderRadius.xl, padding: theme.spacing.lg, marginBottom: theme.spacing.md },
  stepTopRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  stepOf: { ...theme.typography.caption1, fontWeight: '600' },
  stepLabel: { ...theme.typography.headline, marginTop: 2 },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 18, height: 6, borderRadius: 3 },
  stepDescription: { ...theme.typography.footnote, marginTop: theme.spacing.sm },
  starsRow: { flexDirection: 'row', alignItems: 'center' },
  starCell: { paddingRight: 6 },
  gallery: { marginTop: theme.spacing.md },
  galleryTitle: {
    ...theme.typography.caption1,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: theme.spacing.sm,
  },
  galleryGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  galleryCell: { width: '32%', marginRight: '2%', marginBottom: theme.spacing.sm },
  galleryCellLast: { marginRight: 0 },
  galleryImage: { width: '100%', aspectRatio: 3 / 4, borderRadius: theme.borderRadius.md, borderWidth: 1 },
  deadline: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  deadlineIcon: { marginRight: theme.spacing.sm, marginTop: 1 },
  deadlineText: { ...theme.typography.footnote, flex: 1, fontWeight: '600' },
  timeline: { borderRadius: theme.borderRadius.xl, padding: theme.spacing.lg, marginTop: theme.spacing.md },
  timelineHeader: { flexDirection: 'row', alignItems: 'center' },
  timelineHeaderIcon: { marginRight: theme.spacing.sm },
  timelineTitle: { ...theme.typography.headline, flex: 1 },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingTop: theme.spacing.md,
    marginTop: theme.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  eventDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6, marginRight: theme.spacing.md },
  eventText: { ...theme.typography.subheadline },
  eventMeta: { ...theme.typography.caption1, marginTop: 2 },
});
