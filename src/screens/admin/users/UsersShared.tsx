/**
 * Supporto comune alle schermate admin della sezione "Utenti":
 * Utenti, Scheda utente, Approvati non completati, Waitlist, Visibilità ruoli, Commissioni.
 *
 *  - Registro dei toggle funzione per ruolo (copia di lib/host-feature-toggles.ts del sito,
 *    con le etichette italiane di lib/i18n/translations.ts).
 *  - Tipi della riga utente di GET /api/admin/users, etichette/colori dei ruoli, stato
 *    (sbloccato / da verificare...) come StatusBadge di components/admin/users-panel.tsx.
 *  - Piccolo canale di aggiornamenti (emitUserPatch/subscribeUserPatch): la scheda utente
 *    avvisa la lista quando cambia un toggle o elimina l'utente, così la lista (migliaia di
 *    righe) non va ricaricata a ogni ritorno.
 *  - Componenti: UsersListBody (FlatList con stati), SwitchRow, FeatureChips, LevelPicker,
 *    UsersSheet (foglio pageSheet), UsersTextField, EmailComposeModal.
 */

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  FlatList,
  RefreshControl,
  Linking,
  TextInput,
  Alert,
  Switch,
  ActivityIndicator,
  type StyleProp,
  type ViewStyle,
  type TextInputProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../../theme';
import {
  AdminBadge,
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  useAdminPalette,
  type AdminIconName,
  type AdminTone,
} from '../components/AdminUI';

// ─────────────────────────────────────────────────────────────────────────────
// Toggle funzione per ruolo (lib/host-feature-toggles.ts del sito)
// ─────────────────────────────────────────────────────────────────────────────

export type FeatureColumn =
  | 'ql_embed_enabled'
  | 'dashboard_enabled'
  | 'home_enabled'
  | 'explore_enabled'
  | 'invite_cta_enabled'
  | 'calendar_enabled';

export interface FeatureDef {
  /** Colonna boolean su profiles */
  column: FeatureColumn;
  /** Etichetta breve (chip e switch) */
  label: string;
  /** Spiegazione mostrata sotto lo switch */
  description: string;
  icon: AdminIconName;
}

const QL_EMBED: FeatureDef = {
  column: 'ql_embed_enabled',
  label: 'QL Embed',
  description: 'Se attivo, l\'utente vede la pagina QL Embed (KOL&BED). Se spento, la pagina è nascosta/bloccata.',
  icon: 'code-slash-outline',
};
const DASHBOARD: FeatureDef = {
  column: 'dashboard_enabled',
  label: 'Dashboard',
  description: 'Se attivo, l\'utente vede la dashboard principale. Se spento, la dashboard è nascosta/bloccata.',
  icon: 'speedometer-outline',
};
const HOME: FeatureDef = {
  column: 'home_enabled',
  label: 'Home (feed)',
  description: 'Se attivo, l\'utente vede la pagina Home/feed. Se spento, la Home è nascosta/bloccata.',
  icon: 'home-outline',
};
const EXPLORE: FeatureDef = {
  column: 'explore_enabled',
  label: 'Esplora',
  description: 'Se attivo, l\'utente vede la pagina Esplora (mappa strutture). Se spento, Esplora è nascosta/bloccata.',
  icon: 'map-outline',
};
const INVITE_CTA: FeatureDef = {
  column: 'invite_cta_enabled',
  label: 'Badge CTA inviti (profilo)',
  description: 'Se attivo: CTA inviti + Attiva abbonamento. Se spento: badge Utente Pro al posto della CTA.',
  icon: 'megaphone-outline',
};
const CALENDAR: FeatureDef = {
  column: 'calendar_enabled',
  label: 'Calendario',
  description:
    'Se attivo, l\'host vede la pagina Calendario nel footer con i calendari delle proprie strutture. Se spento, la voce è nascosta/bloccata.',
  icon: 'calendar-outline',
};

/** Tutti i toggle (ordine del registro del sito). */
export const ALL_FEATURES: ReadonlyArray<FeatureDef> = [QL_EMBED, DASHBOARD, HOME, EXPLORE, INVITE_CTA, CALENDAR];

/** Toggle disponibili per ruolo (stesso registro di ROLE_FEATURE_TOGGLES del sito). */
const ROLE_FEATURES: Record<string, ReadonlyArray<FeatureDef>> = {
  host: [QL_EMBED, DASHBOARD, CALENDAR, EXPLORE, INVITE_CTA],
  creator: [HOME, EXPLORE, DASHBOARD, QL_EMBED, INVITE_CTA],
  jolly: [HOME, EXPLORE, DASHBOARD, QL_EMBED],
  traveler: [EXPLORE],
};

/** Unico admin che può attivare anche la Home agli host (isLucaCorraoPowerUser del sito). */
export const POWER_USER_EMAIL = 'lucacorrao1996@gmail.com';

/** Ruolo in minuscolo senza spazi ('' se assente). */
export function normRole(role?: string | null): string {
  return String(role ?? '').trim().toLowerCase();
}

/** Toggle del ruolo ([] per i ruoli senza toggle). */
export function getRoleFeatures(role?: string | null): ReadonlyArray<FeatureDef> {
  return ROLE_FEATURES[normRole(role)] ?? [];
}

/**
 * Toggle gestibili dall'admin corrente per un ruolo (getAdminRoleFeatureToggles del sito):
 * l'account lucacorrao1996@gmail.com vede anche "Home" per gli host.
 */
export function getAdminRoleFeatures(role?: string | null, adminEmail?: string | null): ReadonlyArray<FeatureDef> {
  const base = getRoleFeatures(role);
  const isPowerUser = String(adminEmail ?? '').trim().toLowerCase() === POWER_USER_EMAIL;
  if (normRole(role) === 'host' && isPowerUser && !base.some((f) => f.column === 'home_enabled')) {
    return [HOME, ...base];
  }
  return base;
}

/** Etichetta di un toggle a partire dalla colonna. */
export function featureLabel(column: string): string {
  return ALL_FEATURES.find((f) => f.column === column)?.label ?? column;
}

// ─────────────────────────────────────────────────────────────────────────────
// Riga utente (GET /api/admin/users)
// ─────────────────────────────────────────────────────────────────────────────

export type AdminUserRow = {
  id: string;
  email: string | null;
  phone_number: string | null;
  full_name: string | null;
  username: string | null;
  role: string | null;
  host_level: string | null;
  creator_level: string | null;
  structure_level: number | null;
  onboarding_completed: boolean | null;
  /** Numero per gli host, chiave della fase (profile, social...) per i creator */
  onboarding_step: number | string | null;
  payment_activation_approved: boolean | null;
  creator_verified_at: string | null;
  avatar_url: string | null;
  created_at: string | null;
} & Partial<Record<FeatureColumn, boolean | null>>;

/** Nome da mostrare: nome → @username → email → id. */
export function userDisplayName(u: {
  full_name?: string | null;
  username?: string | null;
  email?: string | null;
  id?: string | null;
}): string {
  const name = (u.full_name || '').trim();
  if (name) return name;
  const username = (u.username || '').trim();
  if (username) return `@${username}`;
  return (u.email || '').trim() || (u.id || '').trim() || 'Utente';
}

// ─────────────────────────────────────────────────────────────────────────────
// Ruoli e stato
// ─────────────────────────────────────────────────────────────────────────────

const ROLE_LABELS: Record<string, string> = {
  host: 'Host',
  creator: 'Creator',
  jolly: 'Jolly',
  traveler: 'Traveler',
  manager: 'Manager',
  cleaner: 'Cleaner',
  admin: 'Admin',
};

const ROLE_TONES: Record<string, AdminTone> = {
  host: 'warning',
  creator: 'primary',
  jolly: 'info',
  traveler: 'neutral',
  manager: 'error',
};

export function roleLabel(role?: string | null): string {
  const r = normRole(role);
  if (!r) return 'Senza ruolo';
  return ROLE_LABELS[r] ?? String(role);
}

export function roleTone(role?: string | null): AdminTone {
  return ROLE_TONES[normRole(role)] ?? 'neutral';
}

/** Pill del ruolo con il colore del pannello web. */
export function RoleBadge({ role, style }: { role?: string | null; style?: StyleProp<ViewStyle> }) {
  return <AdminBadge label={roleLabel(role)} tone={roleTone(role)} style={style} />;
}

/** Stato sintetico (StatusBadge del sito): host sbloccato / in attesa, creator verificato / da verificare. */
export function userStatus(u: {
  role?: string | null;
  payment_activation_approved?: boolean | null;
  onboarding_completed?: boolean | null;
  creator_verified_at?: string | null;
}): { label: string; tone: AdminTone } | null {
  const r = normRole(u.role);
  if (r === 'host') {
    if (u.payment_activation_approved) return { label: 'Sbloccato', tone: 'success' };
    if (u.onboarding_completed) return { label: 'In attesa sblocco', tone: 'warning' };
    return { label: 'Onboarding in corso', tone: 'neutral' };
  }
  if (r === 'creator') {
    if (u.creator_verified_at) return { label: 'Verificato', tone: 'primary' };
    return { label: 'Da verificare', tone: 'warning' };
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Aggiornamenti tra schermate (scheda utente → liste)
// ─────────────────────────────────────────────────────────────────────────────

/** patch = campi cambiati del profilo; null = utente eliminato. */
export type UserPatchListener = (userId: string, patch: Record<string, unknown> | null) => void;

const userPatchListeners = new Set<UserPatchListener>();

/** Avvisa le liste aperte che un utente è cambiato (o è stato eliminato con patch null). */
export function emitUserPatch(userId: string, patch: Record<string, unknown> | null): void {
  userPatchListeners.forEach((listener) => {
    try {
      listener(userId, patch);
    } catch (err) {
      console.warn('[admin] aggiornamento lista utenti fallito:', (err as Error)?.message);
    }
  });
}

/** Si iscrive agli aggiornamenti; restituisce la funzione per disiscriversi. */
export function subscribeUserPatch(listener: UserPatchListener): () => void {
  userPatchListeners.add(listener);
  return () => {
    userPatchListeners.delete(listener);
  };
}

/** Applica una patch (o una cancellazione) a una lista di righe con id. */
export function applyUserPatch<T extends { id: string }>(
  rows: T[] | null,
  userId: string,
  patch: Record<string, unknown> | null
): T[] | null {
  if (!rows) return rows;
  if (patch === null) return rows.filter((r) => r.id !== userId);
  let changed = false;
  const next = rows.map((r) => {
    if (r.id !== userId) return r;
    changed = true;
    return { ...r, ...patch } as T;
  });
  return changed ? next : rows;
}

// ─────────────────────────────────────────────────────────────────────────────
// Utility
// ─────────────────────────────────────────────────────────────────────────────

/** true se la ricerca è vuota o almeno uno dei valori la contiene (senza maiuscole). */
export function matchesQuery(query: string, values: ReadonlyArray<string | null | undefined>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return values.some((v) => typeof v === 'string' && v.toLowerCase().includes(q));
}

/** Solo cifre del numero (per wa.me). */
export function phoneDigits(phone?: string | null): string {
  return String(phone ?? '').replace(/[^\d]/g, '');
}

/** Apre il telefono per chiamare il numero indicato. */
export function openTel(phone?: string | null): void {
  const clean = String(phone ?? '').replace(/[^\d+]/g, '');
  if (!clean) return;
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Errore', 'Impossibile avviare la chiamata da questo dispositivo.');
  });
}

/** Apre l'app di posta con il destinatario indicato. */
export function openMail(email?: string | null): void {
  const to = String(email ?? '').trim();
  if (!to) return;
  Linking.openURL(`mailto:${to}`).catch(() => {
    Alert.alert('Errore', 'Nessuna app di posta disponibile.');
  });
}

/** Apre WhatsApp (wa.me) verso il numero, con messaggio facoltativo. */
export function openWhatsApp(phone?: string | null, text?: string): void {
  const digits = phoneDigits(phone);
  if (!digits) return;
  const url = `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  Linking.openURL(url).catch(() => {
    Alert.alert('Errore', 'Impossibile aprire WhatsApp.');
  });
}

/** Aggiunge https:// se manca (link inseriti a mano dagli utenti). */
export function ensureHttp(url?: string | null): string {
  const u = String(url ?? '').trim();
  if (!u) return '';
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

/** Array di stringhe da un valore sconosciuto (campi *_urls, nicchie, servizi...). */
export function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : [];
}

// ─────────────────────────────────────────────────────────────────────────────
// Lista con stati
// ─────────────────────────────────────────────────────────────────────────────

export interface UsersListBodyProps<T> {
  items: ReadonlyArray<T>;
  keyExtractor: (item: T) => string;
  renderItem: (item: T, index: number) => React.ReactElement | null;
  /** Primo caricamento in corso */
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  /** true se almeno un caricamento è riuscito (l'errore diventa un avviso sopra la lista) */
  hasData: boolean;
  onRetry: () => void;
  onRefresh: () => void;
  loadingText?: string;
  emptyText: string;
  emptyHint?: string;
  emptyIcon?: AdminIconName;
  /** Valore che forza il ri-render delle righe (es. azione in corso) */
  extraData?: unknown;
  /** Contenuto sopra le righe (scorre con la lista) */
  header?: React.ReactNode;
  /** Per liste molto lunghe (es. tutti gli utenti) */
  initialNumToRender?: number;
}

/** FlatList del pannello con caricamento, errore + Riprova, lista vuota e pull-to-refresh. */
export function UsersListBody<T>({
  items,
  keyExtractor,
  renderItem,
  loading,
  refreshing,
  error,
  hasData,
  onRetry,
  onRefresh,
  loadingText,
  emptyText,
  emptyHint,
  emptyIcon,
  extraData,
  header,
  initialNumToRender = 8,
}: UsersListBodyProps<T>) {
  if (loading && !hasData) return <AdminLoading text={loadingText} />;
  if (error && !hasData) return <AdminError message={error} onRetry={onRetry} />;
  return (
    <FlatList
      style={styles.flex}
      data={items}
      keyExtractor={(item) => keyExtractor(item)}
      renderItem={({ item, index }) => renderItem(item, index)}
      extraData={extraData}
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      initialNumToRender={initialNumToRender}
      maxToRenderPerBatch={10}
      windowSize={9}
      removeClippedSubviews={Platform.OS === 'android'}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />
      }
      ListHeaderComponent={
        <>
          {error ? (
            <AdminNotice tone="warning" title="Aggiornamento non riuscito">
              {error}
            </AdminNotice>
          ) : null}
          {header}
        </>
      }
      ListEmptyComponent={<AdminEmpty text={emptyText} hint={emptyHint} icon={emptyIcon} />}
    />
  );
}

/** Contenitore della barra sopra la lista (ricerca + filtri). */
export function UsersToolbar({ children }: { children?: React.ReactNode }) {
  return <View style={styles.toolbar}>{children}</View>;
}

/** Testo piccolo di riepilogo (es. "Mostrati 12 di 340"). */
export function UsersSummary({ children, style }: { children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const p = useAdminPalette();
  return (
    <View style={style}>
      <Text style={[styles.summary, { color: p.tertiary }]}>{children}</Text>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Switch, chip dei toggle, livello struttura
// ─────────────────────────────────────────────────────────────────────────────

export interface SwitchRowProps {
  title: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  /** Spinner accanto allo switch (salvataggio in corso) */
  busy?: boolean;
  icon?: AdminIconName;
  /** Mostra ON/OFF accanto al titolo (come il pannello web) */
  showState?: boolean;
  last?: boolean;
}

/** Riga titolo + descrizione + Switch. */
export function SwitchRow({
  title,
  description,
  value,
  onValueChange,
  disabled,
  busy,
  icon,
  showState,
  last,
}: SwitchRowProps) {
  const p = useAdminPalette();
  return (
    <View
      style={[
        styles.switchRow,
        !last && { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth },
      ]}
    >
      {icon ? <Ionicons name={icon} size={18} color={value ? theme.colors.success : p.secondary} style={styles.switchIcon} /> : null}
      <View style={styles.flex}>
        <View style={styles.switchTitleRow}>
          <Text style={[styles.switchTitle, { color: p.text }]}>{title}</Text>
          {showState ? <AdminBadge label={value ? 'ON' : 'OFF'} tone={value ? 'success' : 'neutral'} /> : null}
        </View>
        {description ? <Text style={[styles.switchDesc, { color: p.secondary }]}>{description}</Text> : null}
      </View>
      <View style={styles.switchControl}>
        {busy ? <ActivityIndicator size="small" color={p.accent} style={styles.switchSpinner} /> : null}
        <Switch
          value={value}
          onValueChange={onValueChange}
          disabled={disabled || busy}
          trackColor={{ true: theme.colors.success, false: p.inputBg }}
          accessibilityLabel={title}
        />
      </View>
    </View>
  );
}

/** Chip "Etichetta: ON/OFF" per i toggle del ruolo (riga della lista utenti). */
export function FeatureChips({
  record,
  features,
  style,
}: {
  record: Partial<Record<FeatureColumn, boolean | null>>;
  features: ReadonlyArray<FeatureDef>;
  style?: StyleProp<ViewStyle>;
}) {
  const p = useAdminPalette();
  if (features.length === 0) return null;
  return (
    <View style={[styles.chips, style]}>
      {features.map((f) => {
        const on = record[f.column] === true;
        return (
          <View
            key={f.column}
            style={[
              styles.chip,
              on
                ? { backgroundColor: `${theme.colors.success}1F`, borderColor: `${theme.colors.success}66` }
                : { backgroundColor: p.card, borderColor: p.border },
            ]}
          >
            <Text style={[styles.chipText, { color: on ? theme.colors.success : p.secondary }]} numberOfLines={1}>
              {f.label}: {on ? 'ON' : 'OFF'}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const LEVEL_OPTIONS: ReadonlyArray<{ value: number | null; label: string }> = [
  { value: null, label: '—' },
  { value: 1, label: 'Lv 1' },
  { value: 2, label: 'Lv 2' },
  { value: 3, label: 'Lv 3' },
  { value: 4, label: 'Lv 4' },
];

/** Selettore del livello struttura host (— / Lv 1-4) a chip. */
export function LevelPicker({
  value,
  onChange,
  disabled,
  busy,
  style,
}: {
  value: number | null | undefined;
  onChange: (level: number | null) => void;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const p = useAdminPalette();
  const current = typeof value === 'number' ? value : null;
  return (
    <View style={[styles.levelRow, style]}>
      {LEVEL_OPTIONS.map((opt) => {
        const active = opt.value === current;
        return (
          <TouchableOpacity
            key={opt.label}
            onPress={() => {
              if (!active) onChange(opt.value);
            }}
            disabled={disabled || busy}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={`Livello struttura ${opt.label}`}
            style={[
              styles.levelChip,
              { backgroundColor: active ? p.accent : p.inputBg },
              (disabled || busy) && !active && styles.disabled,
            ]}
          >
            <Text style={[styles.levelText, { color: active ? '#FFFFFF' : p.text }]}>{opt.label}</Text>
          </TouchableOpacity>
        );
      })}
      {busy ? <ActivityIndicator size="small" color={p.accent} style={styles.levelSpinner} /> : null}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Foglio modale e campi
// ─────────────────────────────────────────────────────────────────────────────

export interface UsersSheetProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Barra fissa in basso (es. pulsanti Invia / Salva) */
  footer?: React.ReactNode;
  children?: React.ReactNode;
}

/** Foglio modale a tutta altezza (pageSheet su iOS) con titolo, chiusura e contenuto scrollabile. */
export function UsersSheet({ visible, title, subtitle, onClose, footer, children }: UsersSheetProps) {
  const p = useAdminPalette();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: p.bg }]}>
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
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={[styles.sheetContent, { paddingBottom: (footer ? 16 : insets.bottom) + 32 }]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          {footer ? (
            <View
              style={[
                styles.sheetFooter,
                { borderTopColor: p.border, backgroundColor: p.bg, paddingBottom: Math.max(insets.bottom, 12) },
              ]}
            >
              {footer}
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

export interface UsersTextFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: TextInputProps['keyboardType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  hint?: string;
  editable?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Etichetta + campo di testo nei colori del pannello admin. */
export function UsersTextField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline,
  keyboardType,
  autoCapitalize,
  hint,
  editable = true,
  style,
}: UsersTextFieldProps) {
  const p = useAdminPalette();
  return (
    <View style={[styles.field, style]}>
      <Text style={[styles.fieldLabel, { color: p.secondary }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={p.tertiary}
        multiline={multiline}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize ?? (multiline ? 'sentences' : 'none')}
        autoCorrect={!!multiline}
        editable={editable}
        style={[
          styles.fieldInput,
          multiline && styles.fieldInputMultiline,
          { color: p.text, backgroundColor: p.inputBg, borderColor: p.border },
          !editable && styles.disabled,
        ]}
      />
      {hint ? <Text style={[styles.fieldHint, { color: p.tertiary }]}>{hint}</Text> : null}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Composizione email
// ─────────────────────────────────────────────────────────────────────────────

export interface EmailTemplate {
  key: string;
  label: string;
  subject: string;
  body: string;
}

export interface EmailComposeModalProps {
  visible: boolean;
  /** Default "Invia email" */
  title?: string;
  /** Destinatario mostrato sotto il titolo */
  recipient?: string | null;
  /** Testo di aiuto sopra i campi */
  description?: string;
  initialSubject?: string;
  initialBody?: string;
  /** Modelli pronti (es. "Struttura in revisione: carica le foto") */
  templates?: ReadonlyArray<EmailTemplate>;
  /** Modello evidenziato (es. foto mancanti) */
  highlightTemplateKey?: string;
  sending?: boolean;
  /** Se presente mostra "Invia su WhatsApp" con il testo del messaggio */
  whatsappPhone?: string | null;
  /** Etichetta del corpo (default "Messaggio") */
  bodyLabel?: string;
  onCancel: () => void;
  /** Riceve oggetto e messaggio già ripuliti dagli spazi */
  onSend: (subject: string, body: string) => void;
}

/** Foglio per scrivere un'email (oggetto + messaggio), con modelli e invio via WhatsApp facoltativi. */
export function EmailComposeModal({
  visible,
  title = 'Invia email',
  recipient,
  description,
  initialSubject,
  initialBody,
  templates,
  highlightTemplateKey,
  sending,
  whatsappPhone,
  bodyLabel = 'Messaggio',
  onCancel,
  onSend,
}: EmailComposeModalProps) {
  const p = useAdminPalette();
  const [subject, setSubject] = useState(initialSubject ?? '');
  const [body, setBody] = useState(initialBody ?? '');

  useEffect(() => {
    if (visible) {
      setSubject(initialSubject ?? '');
      setBody(initialBody ?? '');
    }
    // Reimposta i campi solo all'apertura del foglio
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const canSend = !sending && subject.trim().length > 0 && body.trim().length > 0;
  const hasWhatsApp = phoneDigits(whatsappPhone).length > 0;

  return (
    <UsersSheet
      visible={visible}
      title={title}
      subtitle={recipient ? `A: ${recipient}` : undefined}
      onClose={() => {
        if (!sending) onCancel();
      }}
      footer={
        <View style={styles.footerRow}>
          <AdminButton label="Annulla" variant="soft" tone="neutral" onPress={onCancel} disabled={sending} style={styles.flex} />
          <AdminButton
            label="Invia"
            icon="send"
            onPress={() => onSend(subject.trim(), body.trim())}
            loading={sending}
            disabled={!canSend}
            style={styles.flex}
          />
        </View>
      }
    >
      {description ? <Text style={[styles.sheetDescription, { color: p.secondary }]}>{description}</Text> : null}
      {templates && templates.length > 0 ? (
        <View style={styles.templates}>
          <Text style={[styles.fieldLabel, { color: p.secondary }]}>Modelli pronti</Text>
          <View style={styles.templateList}>
            {templates.map((tpl) => (
              <AdminButton
                key={tpl.key}
                label={tpl.label}
                size="sm"
                variant={tpl.key === highlightTemplateKey ? 'solid' : 'soft'}
                tone="primary"
                onPress={() => {
                  setSubject(tpl.subject);
                  setBody(tpl.body);
                }}
                disabled={sending}
                style={styles.templateBtn}
              />
            ))}
          </View>
        </View>
      ) : null}
      <UsersTextField
        label="Oggetto"
        value={subject}
        onChangeText={setSubject}
        placeholder="Oggetto email"
        autoCapitalize="sentences"
        editable={!sending}
      />
      <UsersTextField
        label={bodyLabel}
        value={body}
        onChangeText={setBody}
        placeholder="Scrivi qui il messaggio…"
        multiline
        editable={!sending}
        hint="A capo = nuova riga nell'email."
      />
      {hasWhatsApp ? (
        <AdminButton
          label="Invia su WhatsApp"
          icon="logo-whatsapp"
          variant="outline"
          tone="success"
          size="sm"
          disabled={!body.trim() || sending}
          onPress={() => openWhatsApp(whatsappPhone, body.trim())}
          style={styles.whatsappBtn}
        />
      ) : null}
    </UsersSheet>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Stili
// ─────────────────────────────────────────────────────────────────────────────

export const usersStyles = StyleSheet.create({
  /** Riga di pulsanti sotto una card */
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginTop: theme.spacing.md },
  /** Pulsante che occupa lo spazio disponibile */
  grow: { flexGrow: 1, flexBasis: 0 },
  /** Testo piccolo dentro le card */
  note: { ...theme.typography.footnote },
  noteSmall: { ...theme.typography.caption1 },
  spacer: { height: theme.spacing.sm },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  disabled: { opacity: 0.5 },
  listContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.xs,
    paddingBottom: 48,
  },
  toolbar: { paddingHorizontal: theme.spacing.screenPadding },
  summary: { ...theme.typography.caption1, marginBottom: theme.spacing.sm, paddingHorizontal: theme.spacing.xs },

  switchRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: theme.spacing.md, gap: theme.spacing.md },
  switchIcon: { alignSelf: 'flex-start', marginTop: 2 },
  switchTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  switchTitle: { ...theme.typography.subheadline, fontWeight: '600' },
  switchDesc: { ...theme.typography.caption1, marginTop: 2 },
  switchControl: { flexDirection: 'row', alignItems: 'center' },
  switchSpinner: { marginRight: theme.spacing.sm },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: theme.borderRadius.full,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
  },
  chipText: { ...theme.typography.caption2, fontWeight: '600' },

  levelRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  levelChip: {
    height: 30,
    minWidth: 44,
    paddingHorizontal: theme.spacing.sm,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelText: { ...theme.typography.footnote, fontWeight: '600' },
  levelSpinner: { marginLeft: theme.spacing.xs },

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
  sheetClose: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  sheetContent: { paddingHorizontal: theme.spacing.screenPadding, paddingTop: theme.spacing.lg },
  sheetFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.md,
  },
  sheetDescription: { ...theme.typography.footnote, marginBottom: theme.spacing.md },
  footerRow: { flexDirection: 'row', gap: theme.spacing.sm },

  field: { marginBottom: theme.spacing.md },
  fieldLabel: { ...theme.typography.footnote, fontWeight: '600', marginBottom: 6 },
  fieldInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: theme.borderRadius.lg,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    minHeight: 44,
    ...theme.typography.body,
  },
  fieldInputMultiline: { minHeight: 160, maxHeight: 320, textAlignVertical: 'top' },
  fieldHint: { ...theme.typography.caption1, marginTop: 4 },

  templates: { marginBottom: theme.spacing.md },
  templateList: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  templateBtn: { flexGrow: 1 },
  whatsappBtn: { alignSelf: 'flex-start' },
});
