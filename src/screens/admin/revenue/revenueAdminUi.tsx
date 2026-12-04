/**
 * Admin › Ricavi (P9): helper condivisi dalle schermate src/screens/admin/revenue/*.
 *
 *  - Testi: useRevenueAdmin() → t tipizzato, etichette dei valori del server (revenueLabel),
 *    importi da centesimi, date in ora italiana.
 *  - Ora italiana (Europe/Rome) calcolata con le regole UE dell'ora legale (ultima domenica
 *    di marzo / ottobre, 01:00 UTC): niente dipendenza da Intl/timeZone su Hermes.
 *  - Valori delle impostazioni: testo da mostrare, bozza modificabile e parsing esatto
 *    (euro → centesimi senza float), copia di components/admin/revenue/revenue-format.ts
 *    del sito; isSettingRaise / jsonEqual copiati da lib/revenue-settings-core.ts.
 *  - Componenti: RevenueModal, NoteActionModal (nota + campi extra, errore in linea),
 *    RevenueField, RevenueSwitchRow, LoadMoreButton, JsonBlock.
 *
 * L'app non calcola prezzi: mostra e invia valori che il server rivalida.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { theme } from '../../../theme';
import { admin as adminTexts, formatEuroCents, useRevenueI18n, type RevenueLocale, type RevenueT } from '../../../i18n/revenue';
import type { AdminLocalized, AdminRaiseDirection, AdminSettingItem, AdminSettingType } from '../../../services/admin.service';
import { AdminButton, useAdminPalette, type AdminTone } from '../components/AdminUI';

// ─────────────────────────────────────────────────────────────────────────────
// Testi
// ─────────────────────────────────────────────────────────────────────────────

const LABEL_DICTS: Record<RevenueLocale, Record<string, string>> = { it: adminTexts.it, en: adminTexts.en };

/** Etichetta di un valore del server con prefisso (es. ('stream', 'plan_pro')); il valore grezzo se manca. */
export function revenueLabel(locale: RevenueLocale, prefix: string, value: string | null | undefined): string {
  if (!value) return '—';
  const key = `${prefix}_${value}`;
  return LABEL_DICTS[locale][key] ?? LABEL_DICTS.it[key] ?? value;
}

export function localizedText(l: AdminLocalized | null | undefined, locale: RevenueLocale): string {
  if (!l) return '';
  return locale === 'it' ? l.it : l.en || l.it;
}

export interface RevenueAdminText {
  t: RevenueT;
  locale: RevenueLocale;
  label: (prefix: string, value: string | null | undefined) => string;
  eur: (cents: number | null | undefined) => string;
  dateTime: (iso: string | null | undefined) => string;
  date: (iso: string | null | undefined) => string;
  localized: (l: AdminLocalized | null | undefined) => string;
}

export function useRevenueAdmin(): RevenueAdminText {
  const { t, locale } = useRevenueI18n();
  return useMemo(
    () => ({
      t,
      locale,
      label: (prefix: string, value: string | null | undefined) => revenueLabel(locale, prefix, value),
      eur: (cents: number | null | undefined) => formatEuroCents(typeof cents === 'number' ? cents : 0, locale),
      dateTime: formatRomeDateTime,
      date: formatRomeDate,
      localized: (l: AdminLocalized | null | undefined) => localizedText(l, locale),
    }),
    [t, locale]
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Ora italiana
// ─────────────────────────────────────────────────────────────────────────────

/** Istante UTC (ms) dell'ultima domenica del mese alle 01:00 UTC (cambio d'ora UE). */
function lastSundayAt1Utc(year: number, monthIndex: number): number {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0));
  return Date.UTC(year, monthIndex, lastDay.getUTCDate() - lastDay.getUTCDay(), 1, 0, 0);
}

/** Scarto di Europe/Rome da UTC in minuti (120 in ora legale, 60 altrimenti). */
export function romeOffsetMinutes(utcMs: number): number {
  const year = new Date(utcMs).getUTCFullYear();
  return utcMs >= lastSundayAt1Utc(year, 2) && utcMs < lastSundayAt1Utc(year, 9) ? 120 : 60;
}

export interface RomeParts {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
}

export function romeParts(utcMs: number): RomeParts {
  const local = new Date(utcMs + romeOffsetMinutes(utcMs) * 60_000);
  return {
    y: local.getUTCFullYear(),
    m: local.getUTCMonth() + 1,
    d: local.getUTCDate(),
    h: local.getUTCHours(),
    mi: local.getUTCMinutes(),
  };
}

/** Istante ISO dell'ora di Roma indicata (giorni/mesi fuori intervallo vengono normalizzati). */
export function romeWallToIso(y: number, m: number, d: number, h = 0, mi = 0): string {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - romeOffsetMinutes(guess) * 60_000;
  t = guess - romeOffsetMinutes(t) * 60_000;
  return new Date(t).toISOString();
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

function toMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : null;
}

/** "gg/mm/aaaa hh:mm" in ora italiana ('—' se assente). */
export function formatRomeDateTime(iso: string | null | undefined): string {
  const t = toMs(iso);
  if (t === null) return '—';
  const p = romeParts(t);
  return `${pad2(p.d)}/${pad2(p.m)}/${p.y} ${pad2(p.h)}:${pad2(p.mi)}`;
}

/** "gg/mm/aaaa": un giorno "AAAA-MM-GG" è mostrato così com'è, un istante in ora italiana. */
export function formatRomeDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (day) return `${day[3]}/${day[2]}/${day[1]}`;
  const t = toMs(iso);
  if (t === null) return '—';
  const p = romeParts(t);
  return `${pad2(p.d)}/${pad2(p.m)}/${p.y}`;
}

/** Testo "gg/mm/aaaa" (ora italiana) di un istante, per i campi data. */
export function romeDateInput(iso: string | null | undefined): string {
  const t = toMs(iso);
  if (t === null) return '';
  const p = romeParts(t);
  return `${pad2(p.d)}/${pad2(p.m)}/${p.y}`;
}

/** "gg/mm/aaaa" → { y, m, d } se è una data esistente. */
export function parseDateInput(text: string): { y: number; m: number; d: number } | null {
  const match = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(text);
  if (!match) return null;
  const d = Number(match[1]);
  const m = Number(match[2]);
  const y = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return { y, m, d };
}

/** Mezzanotte (ora italiana) del giorno "gg/mm/aaaa", come istante ISO. */
export function romeMidnightFromInput(text: string): string | null {
  const p = parseDateInput(text);
  return p ? romeWallToIso(p.y, p.m, p.d) : null;
}

/** "gg/mm/aaaa" → "AAAA-MM-GG" (filtri per giorno dell'API); '' resta ''. */
export function isoDayFromInput(text: string): string | null {
  const p = parseDateInput(text);
  return p ? `${p.y}-${pad2(p.m)}-${pad2(p.d)}` : null;
}

/** Sposta di `days` giorni una data "gg/mm/aaaa" (null se non valida). */
export function shiftDateInput(text: string, days: number): string | null {
  const p = parseDateInput(text);
  if (!p) return null;
  const next = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return `${pad2(next.getUTCDate())}/${pad2(next.getUTCMonth() + 1)}/${next.getUTCFullYear()}`;
}

/** Mezzanotte italiana del giorno dopo `iso`: data pulita ≥ earliest per le programmazioni. */
export function nextRomeMidnightAfter(iso: string): string {
  const t = toMs(iso);
  if (t === null) return iso;
  const p = romeParts(t);
  return romeWallToIso(p.y, p.m, p.d + 1);
}

/** Primo e ultimo giorno ("AAAA-MM-GG") del mese di Roma spostato di `monthOffset`. */
export function romeMonthRange(monthOffset = 0, now: number = Date.now()): { from: string; to: string } {
  const p = romeParts(now);
  const first = new Date(Date.UTC(p.y, p.m - 1 + monthOffset, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  const day = (d: Date) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  return { from: day(first), to: day(last) };
}

/** Dal 1° gennaio a oggi (ora italiana). */
export function romeYearRange(now: number = Date.now()): { from: string; to: string } {
  const p = romeParts(now);
  return { from: `${p.y}-01-01`, to: `${p.y}-${pad2(p.m)}-${pad2(p.d)}` };
}

// ─────────────────────────────────────────────────────────────────────────────
// Importi
// ─────────────────────────────────────────────────────────────────────────────

/** "12", "12,5", "12.50" → 1250; null se non è un importo semplice non negativo. */
export function parseEuroToCents(text: string): number | null {
  const s = text.trim().replace(/\s/g, '');
  const m = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const euros = Number(m[1]);
  const cents = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  return euros * 100 + cents;
}

export function centsToEuroText(cents: number): string {
  const abs = Math.abs(Math.trunc(cents));
  const e = Math.floor(abs / 100);
  const c = abs % 100;
  return c === 0 ? String(e) : `${e},${pad2(c)}`;
}

export function formatPercentValue(v: number, locale: RevenueLocale): string {
  const rounded = Math.round(v * 100) / 100;
  const text = String(rounded);
  return `${locale === 'it' ? text.replace('.', ',') : text}%`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Valori delle impostazioni
// ─────────────────────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Uguaglianza strutturale JSON (copia di lib/revenue-settings-core.ts#jsonEqual). */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => jsonEqual(v, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const ka = Object.keys(a).filter((k) => a[k] !== undefined);
    const kb = Object.keys(b).filter((k) => b[k] !== undefined);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && jsonEqual(a[k], b[k]));
  }
  return false;
}

/** true se la modifica aumenta il prezzo (copia di lib/revenue-settings-core.ts#isSettingRaise). */
export function isSettingRaise(direction: AdminRaiseDirection | null, oldValue: unknown, newValue: unknown): boolean {
  if (direction === null || jsonEqual(oldValue, newValue)) return false;
  if (direction === 'any') return true;
  if (direction === 'on') return newValue === true && oldValue !== true;
  if (direction === 'off') return oldValue === true && newValue !== true;
  if (typeof newValue !== 'number' || typeof oldValue !== 'number') return true;
  if (direction === 'up') return newValue > oldValue;
  if (direction === 'down') return newValue < oldValue;
  return true;
}

/** Testo di un valore (Attivo/Disattivo, euro, %, data, opzione tradotta, JSON abbreviato). */
export function settingValueText(
  item: Pick<AdminSettingItem, 'type' | 'options'>,
  value: unknown,
  ctx: Pick<RevenueAdminText, 't' | 'locale'>
): string {
  if (value === null || value === undefined) return ctx.t('admin.none');
  switch (item.type) {
    case 'bool':
      return value === true ? ctx.t('admin.on') : ctx.t('admin.off');
    case 'cents':
      return typeof value === 'number' ? formatEuroCents(value, ctx.locale) : String(value);
    case 'percent':
      return typeof value === 'number' ? formatPercentValue(value, ctx.locale) : String(value);
    case 'int':
      return String(value);
    case 'iso':
      return typeof value === 'string' ? formatRomeDateTime(value) : String(value);
    case 'string': {
      if (typeof value !== 'string') return String(value);
      const opt = item.options?.find((o) => o.value === value);
      return opt ? localizedText(opt.label, ctx.locale) : value;
    }
    case 'json':
    default: {
      const s = JSON.stringify(value);
      return s.length > 160 ? `${s.slice(0, 157)}…` : s;
    }
  }
}

/** Bozza modificabile di un valore (il form tiene testo; parseSettingDraft lo riconverte). */
export interface SettingDraft {
  text: string;
  bool: boolean;
  isNull: boolean;
}

export function draftFromValue(type: AdminSettingType, value: unknown): SettingDraft {
  if (value === null || value === undefined) return { text: '', bool: false, isNull: true };
  switch (type) {
    case 'bool':
      return { text: '', bool: value === true, isNull: false };
    case 'cents':
      return { text: typeof value === 'number' ? centsToEuroText(value) : '', bool: false, isNull: false };
    case 'percent':
    case 'int':
      return { text: typeof value === 'number' ? String(value).replace('.', ',') : '', bool: false, isNull: false };
    case 'string':
    case 'iso':
      return { text: typeof value === 'string' ? value : '', bool: false, isNull: false };
    case 'json':
    default:
      return { text: JSON.stringify(value, null, 2), bool: false, isNull: false };
  }
}

export type DraftParse = { ok: true; value: unknown } | { ok: false; error: string };

export function parseSettingDraft(item: AdminSettingItem, draft: SettingDraft, t: RevenueT): DraftParse {
  if (item.nullable && draft.isNull) return { ok: true, value: null };
  const range = (n: number, display: (v: number) => string): DraftParse => {
    if (item.min !== null && n < item.min) {
      return { ok: false, error: t('admin.rangeHint', { min: display(item.min), max: display(item.max ?? n) }) };
    }
    if (item.max !== null && n > item.max) {
      return { ok: false, error: t('admin.rangeHint', { min: display(item.min ?? 0), max: display(item.max) }) };
    }
    return { ok: true, value: n };
  };
  switch (item.type) {
    case 'bool':
      return { ok: true, value: draft.bool };
    case 'cents': {
      const c = parseEuroToCents(draft.text);
      if (c === null) return { ok: false, error: t('admin.invalidEuro') };
      return range(c, (v) => centsToEuroText(v));
    }
    case 'percent': {
      const s = draft.text.trim();
      if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(s)) return { ok: false, error: t('admin.invalidNumber') };
      return range(Number(s.replace(',', '.')), (v) => String(v));
    }
    case 'int': {
      const s = draft.text.trim();
      if (!/^-?\d{1,9}$/.test(s)) return { ok: false, error: t('admin.invalidNumber') };
      return range(Number(s), (v) => String(v));
    }
    case 'string': {
      const s = draft.text;
      if (item.options && !item.options.some((o) => o.value === s)) {
        return { ok: false, error: t('admin.invalidValue') };
      }
      return { ok: true, value: s };
    }
    case 'iso': {
      const s = draft.text.trim();
      if (!s) return item.nullable ? { ok: true, value: null } : { ok: false, error: t('admin.invalidValue') };
      return Number.isFinite(new Date(s).getTime()) ? { ok: true, value: s } : { ok: false, error: t('admin.invalidValue') };
    }
    case 'json':
    default:
      try {
        return { ok: true, value: JSON.parse(draft.text) as unknown };
      } catch {
        return { ok: false, error: t('admin.invalidJson') };
      }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Componenti
// ─────────────────────────────────────────────────────────────────────────────

export interface RevenueModalProps {
  visible: boolean;
  title: string;
  message?: string | null;
  /** Errore in linea (es. risposta 409 del server) */
  error?: string | null;
  /** Azione accanto all'errore (es. "Ricarica" dopo VERSION_CONFLICT) */
  errorAction?: { label: string; onPress: () => void } | null;
  confirmLabel: string;
  cancelLabel: string;
  confirmTone?: AdminTone;
  confirmDisabled?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}

/** Foglio modale con contenuto scorrevole, errore in linea e pulsanti Annulla / Conferma. */
export function RevenueModal({
  visible,
  title,
  message,
  error,
  errorAction,
  confirmLabel,
  cancelLabel,
  confirmTone = 'primary',
  confirmDisabled,
  loading,
  onConfirm,
  onCancel,
  children,
}: RevenueModalProps) {
  const p = useAdminPalette();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => (loading ? undefined : onCancel())}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.box, { backgroundColor: p.modalBg }]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.boxContent} showsVerticalScrollIndicator={false}>
            <Text style={[styles.title, { color: p.text }]}>{title}</Text>
            {message ? <Text style={[styles.message, { color: p.secondary }]}>{message}</Text> : null}
            {children}
            {error ? (
              <View style={[styles.errorBox, { borderColor: `${theme.colors.error}55`, backgroundColor: `${theme.colors.error}14` }]}>
                <Text style={[styles.errorText, { color: theme.colors.error }]}>{error}</Text>
                {errorAction ? (
                  <AdminButton
                    label={errorAction.label}
                    size="sm"
                    variant="outline"
                    tone="error"
                    onPress={errorAction.onPress}
                    style={styles.errorAction}
                  />
                ) : null}
              </View>
            ) : null}
          </ScrollView>
          <View style={styles.actions}>
            <AdminButton label={cancelLabel} variant="soft" tone="neutral" onPress={onCancel} disabled={loading} style={styles.flex} />
            <AdminButton
              label={confirmLabel}
              tone={confirmTone}
              onPress={onConfirm}
              loading={loading}
              disabled={confirmDisabled}
              style={styles.flex}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export interface NoteActionModalProps {
  visible: boolean;
  title: string;
  description?: string | null;
  confirmLabel?: string;
  destructive?: boolean;
  /** Default true: almeno 3 caratteri */
  noteRequired?: boolean;
  /** Campi extra mostrati sopra la nota (giorni, importo, riferimento...) */
  children?: React.ReactNode;
  onCancel: () => void;
  /** Restituisce un messaggio d'errore da mostrare nel modale, oppure null se è andata bene */
  onConfirm: (note: string) => Promise<string | null>;
}

/** Azione con nota (cauzioni, commissioni, annulla programmazione): l'errore resta nel modale. */
export function NoteActionModal({
  visible,
  title,
  description,
  confirmLabel,
  destructive,
  noteRequired = true,
  children,
  onCancel,
  onConfirm,
}: NoteActionModalProps) {
  const { t } = useRevenueI18n();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setNote('');
      setError(null);
      setBusy(false);
    }
  }, [visible]);

  const submit = async () => {
    const trimmed = note.trim();
    if (noteRequired && trimmed.length < 3) {
      setError(t('admin.noteRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    const result = await onConfirm(trimmed);
    if (!mounted.current) return;
    setBusy(false);
    if (result) setError(result);
  };

  return (
    <RevenueModal
      visible={visible}
      title={title}
      message={description}
      error={error}
      confirmLabel={confirmLabel ?? t('admin.confirm')}
      cancelLabel={t('admin.cancel')}
      confirmTone={destructive ? 'error' : 'primary'}
      loading={busy}
      onConfirm={() => {
        void submit();
      }}
      onCancel={onCancel}
    >
      {children}
      <RevenueField
        label={noteRequired ? t('admin.noteLabel') : t('admin.noteOptional')}
        value={note}
        onChangeText={(v) => {
          setNote(v.slice(0, 2000));
          if (error) setError(null);
        }}
        placeholder={t('admin.notePlaceholder')}
        multiline
      />
    </RevenueModal>
  );
}

export interface RevenueFieldProps {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  hint?: string | null;
  error?: string | null;
  multiline?: boolean;
  mono?: boolean;
  editable?: boolean;
  prefix?: string;
  suffix?: string;
  keyboardType?: TextInputProps['keyboardType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  style?: StyleProp<ViewStyle>;
}

/** Campo di testo con etichetta, suggerimento ed errore. */
export function RevenueField({
  label,
  value,
  onChangeText,
  placeholder,
  hint,
  error,
  multiline,
  mono,
  editable = true,
  prefix,
  suffix,
  keyboardType,
  autoCapitalize,
  style,
}: RevenueFieldProps) {
  const p = useAdminPalette();
  return (
    <View style={[styles.field, style]}>
      <Text style={[styles.fieldLabel, { color: p.secondary }]}>{label}</Text>
      <View style={styles.fieldRow}>
        {prefix ? <Text style={[styles.affix, { color: p.secondary }]}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={p.tertiary}
          multiline={multiline}
          editable={editable}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize ?? 'none'}
          autoCorrect={false}
          style={[
            styles.input,
            multiline && styles.inputMultiline,
            mono && styles.mono,
            { color: p.text, borderColor: error ? theme.colors.error : p.border, backgroundColor: p.inputBg },
            !editable && styles.disabled,
          ]}
        />
        {suffix ? <Text style={[styles.affix, { color: p.secondary }]}>{suffix}</Text> : null}
      </View>
      {error ? <Text style={[styles.hint, { color: theme.colors.error }]}>{error}</Text> : null}
      {hint ? <Text style={[styles.hint, { color: p.tertiary }]}>{hint}</Text> : null}
    </View>
  );
}

/** Riga etichetta + interruttore. */
export function RevenueSwitchRow({
  label,
  value,
  onValueChange,
  disabled,
  style,
}: {
  label: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const p = useAdminPalette();
  return (
    <View style={[styles.switchRow, style]}>
      <Text style={[styles.switchLabel, { color: p.text }]}>{label}</Text>
      <Switch value={value} onValueChange={onValueChange} disabled={disabled} trackColor={{ true: p.accent }} />
    </View>
  );
}

/** Pulsante "Carica altri" in fondo alle liste paginate. */
export function LoadMoreButton({ onPress, loading }: { onPress: () => void; loading?: boolean }) {
  const { t } = useRevenueI18n();
  return (
    <AdminButton
      label={t('admin.loadMore')}
      icon="chevron-down"
      variant="soft"
      tone="primary"
      onPress={onPress}
      loading={loading}
      style={styles.loadMore}
    />
  );
}

/** JSON leggibile (prima / dopo del registro), troncato oltre 4000 caratteri. */
export function JsonBlock({ value }: { value: unknown }) {
  const p = useAdminPalette();
  let text: string;
  try {
    text = value === undefined ? '—' : JSON.stringify(value, null, 2) ?? '—';
  } catch {
    text = String(value);
  }
  if (text.length > 4000) text = `${text.slice(0, 3997)}…`;
  return (
    <Text selectable style={[styles.json, styles.mono, { color: p.text, backgroundColor: p.inputBg }]}>
      {text}
    </Text>
  );
}

/** Piccola riga di testo secondario (meta di una card). */
export function MetaLine({ children, tone }: { children: React.ReactNode; tone?: 'error' | 'warning' }) {
  const p = useAdminPalette();
  const color = tone === 'error' ? theme.colors.error : tone === 'warning' ? theme.colors.warning : p.secondary;
  return <Text style={[styles.meta, { color }]}>{children}</Text>;
}

export const revenueStyles = StyleSheet.create({
  card: {
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: theme.spacing.sm },
  cardTitle: { ...theme.typography.subheadline, fontWeight: '600' },
  cardSubtitle: { ...theme.typography.footnote, marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 },
  amounts: { flexDirection: 'row', flexWrap: 'wrap', marginTop: theme.spacing.sm, rowGap: 4 },
  amountCell: { width: '50%' },
  amountLabel: { ...theme.typography.caption1 },
  amountValue: { ...theme.typography.subheadline, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: theme.spacing.sm },
  mono: { fontFamily: theme.typography.fontFamily.monospace },
  small: { ...theme.typography.caption1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  flex: { flex: 1 },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: theme.spacing.lg },
  box: { borderRadius: theme.borderRadius['2xl'], maxHeight: '90%', overflow: 'hidden' },
  boxContent: { padding: theme.spacing.lg, paddingBottom: theme.spacing.sm },
  title: { ...theme.typography.headline },
  message: { ...theme.typography.footnote, marginTop: 6 },
  actions: { flexDirection: 'row', gap: theme.spacing.sm, padding: theme.spacing.lg, paddingTop: theme.spacing.sm },
  errorBox: { borderWidth: 1, borderRadius: theme.borderRadius.lg, padding: theme.spacing.sm, marginTop: theme.spacing.md },
  errorText: { ...theme.typography.footnote },
  errorAction: { marginTop: theme.spacing.sm, alignSelf: 'flex-start' },
  field: { marginTop: theme.spacing.md },
  fieldLabel: { ...theme.typography.footnote, marginBottom: 4 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  affix: { ...theme.typography.subheadline },
  input: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: theme.borderRadius.lg,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
    ...theme.typography.subheadline,
  },
  inputMultiline: { minHeight: 84, textAlignVertical: 'top' },
  mono: { fontFamily: theme.typography.fontFamily.monospace },
  disabled: { opacity: 0.5 },
  hint: { ...theme.typography.caption1, marginTop: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: theme.spacing.md, gap: theme.spacing.md },
  switchLabel: { ...theme.typography.subheadline, flex: 1 },
  loadMore: { marginTop: theme.spacing.sm, marginBottom: theme.spacing.lg },
  json: { ...theme.typography.caption2, padding: theme.spacing.sm, borderRadius: theme.borderRadius.md, marginTop: 4 },
  meta: { ...theme.typography.caption1, marginTop: 2 },
});
