/**
 * Supporto comune alle schermate admin "approvazioni / onboarding":
 * HostPending, JollyPending, CleanerApprovals, CreatorVerification, PaymentActivation.
 *
 *  - AdminSheet: foglio modale (pageSheet iOS) con header e contenuto scrollabile,
 *    usato per i dettagli (creator, host) senza lasciare la lista.
 *  - AdminListBody: FlatList con stati caricamento / errore / vuoto e pull-to-refresh.
 *  - AdminTextField: campo etichetta + TextInput nei colori del pannello.
 *  - matchesQuery, openTel, openMail, socialProfileUrl, PLATFORM_LABELS.
 */

import React from 'react';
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
  type StyleProp,
  type ViewStyle,
  type TextInputProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../../theme';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  useAdminPalette,
  type AdminIconName,
} from '../components/AdminUI';

// ─────────────────────────────────────────────────────────────────────────────
// Utility
// ─────────────────────────────────────────────────────────────────────────────

/** true se la ricerca è vuota o almeno uno dei valori la contiene (senza maiuscole). */
export function matchesQuery(query: string, values: ReadonlyArray<string | null | undefined>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return values.some((v) => typeof v === 'string' && v.toLowerCase().includes(q));
}

/** Apre il telefono per chiamare il numero indicato. */
export function openTel(phone?: string | null): void {
  const clean = (phone || '').replace(/[^\d+]/g, '');
  if (!clean) return;
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Errore', 'Impossibile avviare la chiamata da questo dispositivo.');
  });
}

/** Apre l'app di posta con il destinatario indicato. */
export function openMail(email?: string | null): void {
  const to = (email || '').trim();
  if (!to) return;
  Linking.openURL(`mailto:${to}`).catch(() => {
    Alert.alert('Errore', 'Nessuna app di posta disponibile.');
  });
}

/** Nomi leggibili delle piattaforme social (come creator-verification-panel del sito). */
export const PLATFORM_LABELS: Record<string, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  reddit: 'Reddit',
};

const PLATFORM_ICONS: Record<string, AdminIconName> = {
  instagram: 'logo-instagram',
  tiktok: 'logo-tiktok',
  facebook: 'logo-facebook',
  x: 'logo-x',
  twitter: 'logo-twitter',
  linkedin: 'logo-linkedin',
  youtube: 'logo-youtube',
  reddit: 'logo-reddit',
};

/** Icona della piattaforma social (globo se sconosciuta). */
export function platformIcon(platform?: string | null): AdminIconName {
  return PLATFORM_ICONS[String(platform || '').toLowerCase()] ?? 'globe-outline';
}

/** URL del profilo social: stesso calcolo del pannello del sito (username o URL completo). */
export function socialProfileUrl(platform: string, username: string): string {
  const u = (username || '').trim();
  if (/^https?:\/\//i.test(u)) return u;
  return `https://${platform}.com/${u.replace(/^@/, '')}`;
}

/** Aggiunge https:// se manca (link inseriti a mano dagli utenti). */
export function ensureHttp(url: string): string {
  const u = (url || '').trim();
  if (!u) return '';
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Foglio modale per i dettagli
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminSheetProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Barra fissa in basso (es. pulsanti Approva / Rifiuta) */
  footer?: React.ReactNode;
  children?: React.ReactNode;
}

/** Foglio modale a tutta altezza (pageSheet su iOS) con titolo, chiusura e contenuto scrollabile. */
export function AdminSheet({ visible, title, subtitle, onClose, footer, children }: AdminSheetProps) {
  const p = useAdminPalette();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.sheet, { backgroundColor: p.bg }]}>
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

// ─────────────────────────────────────────────────────────────────────────────
// Lista con stati
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminListBodyProps<T> {
  /** Elementi da mostrare (già filtrati) */
  items: ReadonlyArray<T>;
  keyExtractor: (item: T) => string;
  renderItem: (item: T, index: number) => React.ReactElement | null;
  /** Primo caricamento in corso (nessun dato ancora) */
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
  /** Valore che forza il ri-render delle righe (es. busyKey delle azioni) */
  extraData?: unknown;
  /** Contenuto sopra le righe (dentro la lista, scorre con essa) */
  header?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * FlatList del pannello admin con: caricamento iniziale, errore con "Riprova",
 * lista vuota, pull-to-refresh e avviso se un ricaricamento fallisce.
 */
export function AdminListBody<T>({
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
  style,
}: AdminListBodyProps<T>) {
  if (loading && !hasData) {
    return <AdminLoading text={loadingText} />;
  }
  if (error && !hasData) {
    return <AdminError message={error} onRetry={onRetry} />;
  }
  return (
    <FlatList
      style={[styles.flex, style]}
      data={items}
      keyExtractor={(item) => keyExtractor(item)}
      renderItem={({ item, index }) => renderItem(item, index)}
      extraData={extraData}
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      initialNumToRender={8}
      windowSize={9}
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

// ─────────────────────────────────────────────────────────────────────────────
// Campi di testo
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminTextFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: TextInputProps['keyboardType'];
  hint?: string;
  editable?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Etichetta + campo di testo nei colori del pannello admin. */
export function AdminTextField({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  hint,
  editable = true,
  style,
}: AdminTextFieldProps) {
  const p = useAdminPalette();
  return (
    <View style={[styles.field, style]}>
      <Text style={[styles.fieldLabel, { color: p.secondary }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={p.tertiary}
        keyboardType={keyboardType}
        editable={editable}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        style={[
          styles.fieldInput,
          { color: p.text, backgroundColor: p.inputBg, borderColor: p.border },
          !editable && styles.disabled,
        ]}
      />
      {hint ? <Text style={[styles.fieldHint, { color: p.tertiary }]}>{hint}</Text> : null}
    </View>
  );
}

/** Contenitore della barra sopra la lista (ricerca + filtri). */
export function AdminListToolbar({ children }: { children?: React.ReactNode }) {
  return <View style={styles.toolbar}>{children}</View>;
}

/** Testo piccolo di riepilogo sotto i filtri (es. "12 host"). */
export function AdminListSummary({ children }: { children?: React.ReactNode }) {
  const p = useAdminPalette();
  return <Text style={[styles.summary, { color: p.tertiary }]}>{children}</Text>;
}

export const sharedStyles = StyleSheet.create({
  /** Riga di pulsanti sotto una card */
  actions: { flexDirection: 'row', gap: theme.spacing.sm, marginTop: theme.spacing.md },
  /** Pulsante che occupa lo spazio disponibile in una riga */
  grow: { flex: 1 },
  /** Testo secondario dentro i valori delle righe */
  inlineText: { ...theme.typography.footnote },
  inlineTextBold: { ...theme.typography.subheadline, fontWeight: '600' },
  valueColumn: { alignItems: 'flex-end', gap: 2 },
  sectionSpacer: { height: theme.spacing.sm },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  disabled: { opacity: 0.5 },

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
  sheetFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.md,
  },

  listContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: 48,
    flexGrow: 1,
  },
  toolbar: {
    paddingHorizontal: theme.spacing.screenPadding,
  },
  summary: {
    ...theme.typography.caption1,
    marginTop: -theme.spacing.xs,
    marginBottom: theme.spacing.sm,
    paddingHorizontal: theme.spacing.xs,
  },

  field: { marginBottom: theme.spacing.md },
  fieldLabel: { ...theme.typography.footnote, fontWeight: '600', marginBottom: 6 },
  fieldInput: {
    height: 44,
    borderRadius: theme.borderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: theme.spacing.md,
    ...theme.typography.body,
  },
  fieldHint: { ...theme.typography.caption1, marginTop: 4 },
});
