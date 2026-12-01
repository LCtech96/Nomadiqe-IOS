/**
 * AdminUI - componenti condivisi del pannello admin nativo (screens/admin/*).
 *
 * Contratto usato da tutte le schermate admin:
 *  - AdminScreen: SafeAreaView + header (indietro, titolo, sottotitolo, azione a destra) +
 *    contenuto scrollabile con pull-to-refresh. Contiene il CONTROLLO ADMIN: se l'utente
 *    non è admin (isAdminEmail) mostra "Accesso riservato agli admin" e non i children.
 *  - AdminHeader, AdminAccessDenied, AdminSection, AdminGroupTitle, AdminRow, AdminListItem,
 *    AdminEmpty, AdminError, AdminLoading, AdminPlaceholder, AdminNotice, AdminBadge,
 *    AdminCountBadge, AdminButton, AdminActionButtons, AdminPromptModal, AdminSearchBar,
 *    AdminSegmented, AdminStat/AdminStatGrid, AdminImage/AdminImageViewer.
 *  - useAdminList(loader, deps?) per caricare i dati (non chiama le API se non admin),
 *    useAdminAction() per le azioni con stato "in corso" + Alert d'errore, useIsAdmin(),
 *    useAdminPalette(), adminStatusInfo(), confirmAlert(), openInBrowser(), copyToClipboard().
 *
 * Tutti i testi sono in italiano; colori in base al tema chiaro/scuro (useTheme).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  TextInput,
  Modal,
  Image,
  KeyboardAvoidingView,
  Platform,
  Linking,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';

import { Avatar } from '../../../components/ui';
import { useAuth } from '../../../contexts/AuthContext';
import { useTheme } from '../../../contexts/ThemeContext';
import { theme } from '../../../theme';
import { isAdminEmail } from '../../../constants/admin';
import { adminWebUrl, errorMessage, isAbortError } from '../../../services/admin.service';

// ─────────────────────────────────────────────────────────────────────────────
// Tipi, palette, toni
// ─────────────────────────────────────────────────────────────────────────────

export type AdminIconName = keyof typeof Ionicons.glyphMap;

export type AdminTone = 'success' | 'warning' | 'error' | 'neutral' | 'info' | 'primary';

export const ADMIN_TONE_COLORS: Record<AdminTone, string> = {
  success: theme.colors.success,
  warning: theme.colors.warning,
  error: theme.colors.error,
  neutral: '#8E8E93',
  info: theme.colors.info,
  primary: theme.colors.primary.blue,
};

export interface AdminPalette {
  isDark: boolean;
  /** Sfondo della schermata */
  bg: string;
  /** Testo principale */
  text: string;
  /** Testo secondario */
  secondary: string;
  /** Testo terziario / segnaposto */
  tertiary: string;
  /** Sfondo delle card (traslucido, come il resto dell'app) */
  card: string;
  /** Bordi e separatori */
  border: string;
  /** Sfondo dei campi di input */
  inputBg: string;
  /** Sfondo dei modali / fogli */
  modalBg: string;
  /** Colore d'accento (brand) */
  accent: string;
}

/** Colori del pannello admin in base al tema (stessi valori delle altre schermate del profilo). */
export function useAdminPalette(): AdminPalette {
  const { isDark } = useTheme();
  return {
    isDark,
    bg: isDark ? theme.colors.dark.background : theme.colors.light.background,
    text: isDark ? theme.colors.dark.label : theme.colors.light.label,
    secondary: isDark ? 'rgba(235,235,245,0.7)' : 'rgba(60,60,67,0.75)',
    tertiary: isDark ? 'rgba(235,235,245,0.45)' : 'rgba(60,60,67,0.45)',
    card: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.04)',
    border: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
    inputBg: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(118,118,128,0.12)',
    modalBg: isDark ? theme.colors.dark.secondaryBackground : '#FFFFFF',
    accent: theme.colors.primary.blue,
  };
}

/** true se l'utente corrente è un admin del sito (stessa lista di lib/admin.ts del sito). */
export function useIsAdmin(): boolean {
  const { user } = useAuth();
  return isAdminEmail(user?.email);
}

/** Etichetta italiana + tono per gli stati più comuni delle API admin. */
export function adminStatusInfo(status?: string | null): { label: string; tone: AdminTone } {
  const raw = String(status ?? '').trim();
  const s = raw.toLowerCase().replace(/^email\./, '');
  switch (s) {
    case '':
      return { label: '—', tone: 'neutral' };
    case 'pending':
    case 'in_attesa':
    case 'waiting':
    case 'requested':
      return { label: 'In attesa', tone: 'warning' };
    case 'approved':
    case 'approvato':
      return { label: 'Approvato', tone: 'success' };
    case 'rejected':
    case 'declined':
    case 'rifiutato':
      return { label: 'Rifiutato', tone: 'error' };
    case 'open':
      return { label: 'Aperta', tone: 'info' };
    case 'closed':
    case 'resolved':
      return { label: 'Chiusa', tone: 'neutral' };
    case 'active':
    case 'enabled':
      return { label: 'Attivo', tone: 'success' };
    case 'inactive':
    case 'disabled':
      return { label: 'Non attivo', tone: 'neutral' };
    case 'accepted':
      return { label: 'Accettata', tone: 'info' };
    case 'in_progress':
    case 'processing':
      return { label: 'In corso', tone: 'info' };
    case 'completed':
    case 'done':
      return { label: 'Completata', tone: 'success' };
    case 'cancelled':
    case 'canceled':
      return { label: 'Annullata', tone: 'error' };
    case 'expired':
      return { label: 'Scaduta', tone: 'neutral' };
    case 'draft':
      return { label: 'Bozza', tone: 'neutral' };
    case 'published':
      return { label: 'Pubblicato', tone: 'success' };
    case 'standby':
      return { label: 'In standby', tone: 'neutral' };
    case 'paid':
      return { label: 'Pagata', tone: 'success' };
    case 'unpaid':
      return { label: 'Da pagare', tone: 'warning' };
    case 'revoked':
      return { label: 'Revocato', tone: 'error' };
    case 'verified':
      return { label: 'Verificato', tone: 'success' };
    case 'unverified':
      return { label: 'Non verificato', tone: 'neutral' };
    case 'sent':
      return { label: 'Inviata', tone: 'info' };
    case 'delivered':
      return { label: 'Consegnata', tone: 'success' };
    case 'delivery_delayed':
      return { label: 'Consegna in ritardo', tone: 'warning' };
    case 'opened':
      return { label: 'Aperta', tone: 'info' };
    case 'clicked':
      return { label: 'Cliccata', tone: 'primary' };
    case 'bounced':
      return { label: 'Rimbalzata', tone: 'error' };
    case 'complained':
      return { label: 'Segnalata come spam', tone: 'error' };
    case 'failed':
    case 'error':
      return { label: 'Fallita', tone: 'error' };
    default:
      return { label: raw, tone: 'neutral' };
  }
}

/** Alert di conferma standard (Annulla + azione). */
export function confirmAlert(
  title: string,
  message: string | undefined,
  onConfirm: () => void,
  options: { confirmLabel?: string; cancelLabel?: string; destructive?: boolean } = {}
): void {
  Alert.alert(title, message, [
    { text: options.cancelLabel ?? 'Annulla', style: 'cancel' },
    {
      text: options.confirmLabel ?? 'Conferma',
      style: options.destructive ? 'destructive' : 'default',
      onPress: onConfirm,
    },
  ]);
}

/** Apre un URL nel browser integrato (ripiego: browser di sistema). */
export async function openInBrowser(url: string): Promise<void> {
  if (!url) return;
  try {
    await WebBrowser.openBrowserAsync(url, {
      presentationStyle: WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
      dismissButtonStyle: 'close',
    });
  } catch {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Errore', 'Impossibile aprire il link.');
    }
  }
}

/** Copia negli appunti con vibrazione leggera. */
export async function copyToClipboard(value: string): Promise<void> {
  try {
    await Clipboard.setStringAsync(value);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  } catch {
    Alert.alert('Errore', 'Impossibile copiare negli appunti.');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Hook dati e azioni
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminListState<T> {
  /** Ultimo risultato del loader (null finché non arriva il primo) */
  data: T | null;
  /** true durante il primo caricamento (o dopo un cambio di deps) */
  loading: boolean;
  /** true durante il pull-to-refresh */
  refreshing: boolean;
  /** Messaggio d'errore in italiano (null se ok) */
  error: string | null;
  /** Ricarica senza indicatore di pull (es. dopo un'azione approva/rifiuta) */
  reload: () => Promise<void>;
  /** Ricarica con indicatore di pull-to-refresh (da passare ad AdminScreen.onRefresh) */
  refresh: () => Promise<void>;
  /** Aggiornamento locale/ottimistico dei dati (es. togliere un elemento approvato) */
  setData: React.Dispatch<React.SetStateAction<T | null>>;
}

export interface AdminListOptions {
  /** Ricarica in silenzio quando si torna sulla schermata (default true) */
  reloadOnFocus?: boolean;
}

/**
 * Carica i dati di una schermata admin.
 * - Primo caricamento al focus della schermata; ricarica silenziosa ai focus successivi.
 * - Se cambia un valore in `deps` (es. filtro di stato) i dati vengono azzerati e ricaricati.
 * - Se l'utente non è admin il loader NON viene chiamato.
 * - Le risposte arrivate fuori ordine vengono ignorate.
 */
export function useAdminList<T>(
  loader: () => Promise<T>,
  deps: ReadonlyArray<unknown> = [],
  options: AdminListOptions = {}
): AdminListState<T> {
  const isAdmin = useIsAdmin();
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(isAdmin);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sempre l'ultimo loader/opzioni (il chiamante può passare funzioni inline)
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const reloadOnFocusRef = useRef(options.reloadOnFocus !== false);
  reloadOnFocusRef.current = options.reloadOnFocus !== false;

  const requestId = useRef(0);
  const mounted = useRef(true);
  const hasData = useRef(false);
  const focusedOnce = useRef(false);
  const firstDepsRun = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (mode: 'initial' | 'silent' | 'refresh' | 'reset') => {
      if (!isAdmin) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const id = ++requestId.current;
      if (mode === 'reset') {
        hasData.current = false;
        setData(null);
        setError(null);
        setLoading(true);
      } else if (mode === 'refresh') {
        setRefreshing(true);
      } else if (!hasData.current) {
        setLoading(true);
      }
      try {
        const result = await loaderRef.current();
        if (!mounted.current || id !== requestId.current) return;
        hasData.current = true;
        setData(result);
        setError(null);
      } catch (err) {
        if (!mounted.current || id !== requestId.current || isAbortError(err)) return;
        console.warn('[admin] caricamento fallito:', (err as Error)?.message);
        setError(errorMessage(err, 'Impossibile caricare i dati.'));
      } finally {
        if (mounted.current && id === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [isAdmin]
  );

  const runRef = useRef(run);
  runRef.current = run;

  // Primo caricamento al focus, poi ricarica silenziosa a ogni ritorno sulla schermata
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        void runRef.current('initial');
        return;
      }
      if (reloadOnFocusRef.current) void runRef.current('silent');
    }, [])
  );

  // Cambio di deps (filtri) o di stato admin: azzera e ricarica (non al primo render)
  useEffect(() => {
    if (firstDepsRun.current) {
      firstDepsRun.current = false;
      return;
    }
    void run('reset');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, ...deps]);

  const reload = useCallback(() => runRef.current('silent'), []);
  const refresh = useCallback(() => runRef.current('refresh'), []);

  return { data, loading, refreshing, error, reload, refresh, setData };
}

export interface AdminActionRunOptions {
  /** Se presente, Alert di conferma a operazione riuscita */
  successTitle?: string;
  successMessage?: string;
  /** Titolo dell'Alert d'errore (default "Errore") */
  errorTitle?: string;
  /** Testo d'errore di ripiego */
  errorFallback?: string;
}

/**
 * Azioni con stato "in corso" per elemento: run('approve:<id>', () => adminPost(...)).
 * In caso d'errore mostra un Alert (errorMessage) e restituisce undefined.
 */
export function useAdminAction() {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async function runAction<R>(
    key: string,
    fn: () => Promise<R>,
    opts: AdminActionRunOptions = {}
  ): Promise<R | undefined> {
    setBusyKey(key);
    try {
      const result = await fn();
      if (opts.successTitle || opts.successMessage) {
        Alert.alert(opts.successTitle ?? 'Fatto', opts.successMessage);
      }
      return result;
    } catch (err) {
      if (!isAbortError(err)) {
        Alert.alert(opts.errorTitle ?? 'Errore', errorMessage(err, opts.errorFallback));
      }
      return undefined;
    } finally {
      if (mounted.current) setBusyKey((k) => (k === key ? null : k));
    }
  }, []);

  const isBusy = useCallback((key: string) => busyKey === key, [busyKey]);

  return { busyKey, isBusy, run, anyBusy: busyKey !== null };
}

// ─────────────────────────────────────────────────────────────────────────────
// Schermata e header
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminHeaderAction {
  icon: AdminIconName;
  onPress: () => void;
  /** Etichetta per l'accessibilità */
  label?: string;
  loading?: boolean;
  disabled?: boolean;
  color?: string;
}

export interface AdminHeaderProps {
  title: string;
  subtitle?: string;
  /** Default: navigation.goBack() */
  onBack?: () => void;
  hideBack?: boolean;
  /** Contenuto libero a destra (ha la precedenza su rightAction) */
  right?: React.ReactNode;
  /** Pulsante icona a destra */
  rightAction?: AdminHeaderAction;
}

export function AdminHeader({ title, subtitle, onBack, hideBack, right, rightAction }: AdminHeaderProps) {
  const p = useAdminPalette();
  const navigation = useNavigation();

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (navigation.canGoBack()) navigation.goBack();
  };

  let rightNode: React.ReactNode = right ?? null;
  if (!rightNode && rightAction) {
    rightNode = (
      <TouchableOpacity
        onPress={rightAction.onPress}
        disabled={rightAction.disabled || rightAction.loading}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        accessibilityRole="button"
        accessibilityLabel={rightAction.label}
        style={[styles.headerIconBtn, { backgroundColor: p.card }, rightAction.disabled && styles.disabled]}
      >
        {rightAction.loading ? (
          <ActivityIndicator size="small" color={rightAction.color ?? p.accent} />
        ) : (
          <Ionicons name={rightAction.icon} size={20} color={rightAction.color ?? p.text} />
        )}
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.header}>
      {!hideBack ? (
        <TouchableOpacity
          onPress={handleBack}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Indietro"
          style={[styles.headerIconBtn, { backgroundColor: p.card }]}
        >
          <Ionicons name="chevron-back" size={22} color={p.text} />
        </TouchableOpacity>
      ) : null}
      <View style={styles.headerTitles}>
        <Text style={[styles.headerTitle, { color: p.text }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.headerSubtitle, { color: p.secondary }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {rightNode ? <View style={styles.headerRight}>{rightNode}</View> : null}
    </View>
  );
}

/** Stato "accesso negato" mostrato da AdminScreen ai non admin. */
export function AdminAccessDenied() {
  const p = useAdminPalette();
  return (
    <View style={styles.denied}>
      <View style={[styles.deniedIcon, { backgroundColor: `${theme.colors.error}1A` }]}>
        <Ionicons name="lock-closed-outline" size={32} color={theme.colors.error} />
      </View>
      <Text style={[styles.deniedTitle, { color: p.text }]}>Accesso riservato agli admin</Text>
      <Text style={[styles.deniedText, { color: p.secondary }]}>
        Questa sezione è visibile solo agli account amministratore di Nomadiqe.
      </Text>
    </View>
  );
}

export interface AdminScreenProps extends AdminHeaderProps {
  /** Pull-to-refresh (solo con scroll=true; con liste proprie usare RefreshControl/FlatList) */
  onRefresh?: () => void | Promise<unknown>;
  refreshing?: boolean;
  /** Default true: contenuto in ScrollView. false per FlatList/chat a tutta altezza */
  scroll?: boolean;
  /** Contenuto fisso in basso (es. barra di composizione messaggio) */
  footer?: React.ReactNode;
  /** Sposta contenuto e footer sopra la tastiera (default: true se c'è un footer) */
  keyboardAvoiding?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

/**
 * Contenitore di ogni schermata admin: SafeAreaView + header + contenuto.
 * Se l'utente non è admin mostra "Accesso riservato agli admin" al posto dei children.
 */
export function AdminScreen({
  title,
  subtitle,
  onBack,
  hideBack,
  right,
  rightAction,
  onRefresh,
  refreshing,
  scroll = true,
  footer,
  keyboardAvoiding,
  contentContainerStyle,
  children,
}: AdminScreenProps) {
  const p = useAdminPalette();
  const isAdmin = useIsAdmin();

  if (!isAdmin) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <AdminHeader title={title} onBack={onBack} hideBack={hideBack} />
        <AdminAccessDenied />
      </SafeAreaView>
    );
  }

  const body = scroll ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.scrollContent, contentContainerStyle]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={!!refreshing}
            onRefresh={() => {
              void onRefresh();
            }}
            tintColor={theme.colors.primary.blue}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, contentContainerStyle]}>{children}</View>
  );

  const avoidKeyboard = keyboardAvoiding ?? !!footer;
  const content = (
    <>
      {body}
      {footer}
    </>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <AdminHeader
        title={title}
        subtitle={subtitle}
        onBack={onBack}
        hideBack={hideBack}
        right={right}
        rightAction={rightAction}
      />
      {avoidKeyboard ? (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Blocchi di contenuto
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminSectionProps {
  title?: string;
  subtitle?: string;
  icon?: AdminIconName;
  iconColor?: string;
  /** Contenuto a destra del titolo (es. AdminBadge, pulsante) */
  right?: React.ReactNode;
  /** Default true: padding interno. false per liste a tutta larghezza (AdminListItem) */
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

/** Card con titolo facoltativo. */
export function AdminSection({
  title,
  subtitle,
  icon,
  iconColor,
  right,
  padded = true,
  style,
  contentStyle,
  children,
}: AdminSectionProps) {
  const p = useAdminPalette();
  const hasHeader = !!(title || subtitle || right);
  return (
    <View style={[styles.section, { backgroundColor: p.card }, style]}>
      {hasHeader ? (
        <View style={[styles.sectionHeader, !padded && styles.sectionHeaderUnpadded]}>
          {icon ? (
            <Ionicons name={icon} size={18} color={iconColor ?? p.accent} style={styles.sectionHeaderIcon} />
          ) : null}
          <View style={styles.flex}>
            {title ? <Text style={[styles.sectionTitle, { color: p.text }]}>{title}</Text> : null}
            {subtitle ? <Text style={[styles.sectionSubtitle, { color: p.secondary }]}>{subtitle}</Text> : null}
          </View>
          {right ? <View style={styles.sectionHeaderRight}>{right}</View> : null}
        </View>
      ) : null}
      <View style={[padded ? styles.sectionBody : styles.sectionBodyUnpadded, !hasHeader && padded && styles.sectionBodyNoHeader, contentStyle]}>
        {children}
      </View>
    </View>
  );
}

/** Titolo di gruppo fuori dalle card (es. "Da approvare"). */
export function AdminGroupTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  const p = useAdminPalette();
  return (
    <View style={styles.groupTitleRow}>
      <Text style={[styles.groupTitle, { color: p.secondary }]}>{children}</Text>
      {right}
    </View>
  );
}

export interface AdminRowProps {
  label: string;
  /** Stringa/numero/booleano (Sì/No) o nodo; vuoto → "—" */
  value?: React.ReactNode;
  icon?: AdminIconName;
  /** Riga premibile (mostra la freccia) */
  onPress?: () => void;
  /** Mostra l'icona copia (copia copyValue o il valore testuale) */
  copyable?: boolean;
  copyValue?: string;
  /** Valore in carattere monospazio (id, codici, IBAN) */
  mono?: boolean;
  valueColor?: string;
  /** Etichetta sopra e valore sotto, su più righe (testi lunghi) */
  stacked?: boolean;
  /** Nasconde il separatore inferiore (ultima riga) */
  last?: boolean;
}

/** Riga etichetta / valore. */
export function AdminRow({
  label,
  value,
  icon,
  onPress,
  copyable,
  copyValue,
  mono,
  valueColor,
  stacked,
  last,
}: AdminRowProps) {
  const p = useAdminPalette();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const isEmpty = value === null || value === undefined || value === '';
  const textValue =
    typeof value === 'string' || typeof value === 'number'
      ? String(value)
      : typeof value === 'boolean'
        ? value
          ? 'Sì'
          : 'No'
        : null;
  const toCopy = copyValue ?? textValue ?? '';

  const handleCopy = async () => {
    if (!toCopy) return;
    await copyToClipboard(toCopy);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };

  const valueNode = isEmpty ? (
    <Text style={[stacked ? styles.rowValueStacked : styles.rowValue, { color: p.tertiary }]}>—</Text>
  ) : textValue !== null ? (
    <Text
      style={[
        stacked ? styles.rowValueStacked : styles.rowValue,
        mono && styles.mono,
        { color: valueColor ?? p.text },
      ]}
      selectable
    >
      {textValue}
    </Text>
  ) : (
    <View style={stacked ? undefined : styles.rowValueNode}>{value}</View>
  );

  const inner = (
    <View style={[styles.row, stacked && styles.rowStacked, !last && { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
      <View style={stacked ? styles.rowLabelStackedWrap : styles.rowLabelWrap}>
        {icon ? <Ionicons name={icon} size={16} color={p.secondary} style={styles.rowIcon} /> : null}
        <Text style={[styles.rowLabel, { color: p.secondary }]} numberOfLines={stacked ? undefined : 2}>
          {label}
        </Text>
      </View>
      <View style={stacked ? styles.rowValueStackedWrap : styles.rowValueWrap}>
        {valueNode}
        {copyable && toCopy ? (
          <TouchableOpacity
            onPress={handleCopy}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Copia"
            style={styles.rowCopyBtn}
          >
            <Ionicons
              name={copied ? 'checkmark' : 'copy-outline'}
              size={16}
              color={copied ? theme.colors.success : p.accent}
            />
          </TouchableOpacity>
        ) : null}
        {onPress ? <Ionicons name="chevron-forward" size={16} color={p.tertiary} style={styles.rowChevron} /> : null}
      </View>
    </View>
  );

  return onPress ? (
    <TouchableOpacity onPress={onPress} activeOpacity={0.6}>
      {inner}
    </TouchableOpacity>
  ) : (
    inner
  );
}

export interface AdminListItemProps {
  title: string;
  subtitle?: string | null;
  /** Terza riga piccola (date, email, ...) */
  meta?: string | null;
  icon?: AdminIconName;
  iconColor?: string;
  /** Avatar (al posto dell'icona) */
  avatarUri?: string | null;
  showAvatar?: boolean;
  /** Nodo accanto al titolo (es. AdminBadge) */
  badge?: React.ReactNode;
  /** Contatore rosso a destra (nascosto se 0) */
  count?: number;
  /** Nodo a destra (prima della freccia) */
  right?: React.ReactNode;
  onPress?: () => void;
  /** Default: true se onPress */
  chevron?: boolean;
  /** Nasconde il separatore inferiore */
  last?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Riga di lista con icona/avatar, titolo, sottotitolo e freccia. Da usare in AdminSection padded={false}. */
export function AdminListItem({
  title,
  subtitle,
  meta,
  icon,
  iconColor,
  avatarUri,
  showAvatar,
  badge,
  count,
  right,
  onPress,
  chevron,
  last,
  disabled,
  style,
}: AdminListItemProps) {
  const p = useAdminPalette();
  const tint = iconColor ?? p.accent;
  const showChevron = chevron ?? !!onPress;

  const content = (
    <View style={[styles.listItem, style]}>
      {showAvatar || avatarUri ? (
        <Avatar uri={avatarUri} size={40} />
      ) : icon ? (
        <View style={[styles.listItemIcon, { backgroundColor: `${tint}1F` }]}>
          <Ionicons name={icon} size={20} color={tint} />
        </View>
      ) : null}
      <View
        style={[
          styles.listItemBody,
          !last && { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth },
        ]}
      >
        <View style={styles.flex}>
          <View style={styles.listItemTitleRow}>
            <Text style={[styles.listItemTitle, { color: p.text }]} numberOfLines={2}>
              {title}
            </Text>
            {badge ? <View style={styles.listItemBadge}>{badge}</View> : null}
          </View>
          {subtitle ? (
            <Text style={[styles.listItemSubtitle, { color: p.secondary }]} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : null}
          {meta ? (
            <Text style={[styles.listItemMeta, { color: p.tertiary }]} numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
        </View>
        {right ? <View style={styles.listItemRight}>{right}</View> : null}
        {count !== undefined && count > 0 ? <AdminCountBadge count={count} /> : null}
        {showChevron ? <Ionicons name="chevron-forward" size={18} color={p.tertiary} style={styles.listItemChevron} /> : null}
      </View>
    </View>
  );

  return onPress ? (
    <TouchableOpacity onPress={onPress} activeOpacity={0.6} disabled={disabled} style={disabled && styles.disabled}>
      {content}
    </TouchableOpacity>
  ) : (
    content
  );
}

export function AdminEmpty({
  text = 'Nessun elemento da mostrare',
  hint,
  icon = 'file-tray-outline',
  style,
}: {
  text?: string;
  hint?: string;
  icon?: AdminIconName;
  style?: StyleProp<ViewStyle>;
}) {
  const p = useAdminPalette();
  return (
    <View style={[styles.empty, style]}>
      <View style={[styles.emptyIcon, { backgroundColor: p.card }]}>
        <Ionicons name={icon} size={30} color={p.tertiary} />
      </View>
      <Text style={[styles.emptyText, { color: p.text }]}>{text}</Text>
      {hint ? <Text style={[styles.emptyHint, { color: p.secondary }]}>{hint}</Text> : null}
    </View>
  );
}

export function AdminError({
  message,
  onRetry,
  title = 'Impossibile caricare i dati',
  style,
}: {
  message?: string | null;
  onRetry?: () => void;
  title?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const p = useAdminPalette();
  return (
    <View style={[styles.empty, style]}>
      <View style={[styles.emptyIcon, { backgroundColor: `${theme.colors.error}1A` }]}>
        <Ionicons name="cloud-offline-outline" size={30} color={theme.colors.error} />
      </View>
      <Text style={[styles.emptyText, { color: p.text }]}>{title}</Text>
      {message ? <Text style={[styles.emptyHint, { color: p.secondary }]}>{message}</Text> : null}
      {onRetry ? (
        <AdminButton label="Riprova" icon="refresh" variant="soft" tone="primary" onPress={onRetry} style={styles.retryBtn} />
      ) : null}
    </View>
  );
}

/**
 * Segnaposto di una sezione non ancora disponibile in app: messaggio + "Apri sul sito"
 * (pannello admin del sito, es. webPath '/admin-panel?tab=utenti').
 */
export function AdminPlaceholder({
  webPath,
  text = 'Sezione in preparazione',
  hint = 'Questa sezione sarà presto disponibile direttamente nell\'app. Nel frattempo puoi gestirla dal pannello del sito.',
}: {
  webPath?: string;
  text?: string;
  hint?: string;
}) {
  return (
    <View>
      <AdminEmpty icon="construct-outline" text={text} hint={hint} />
      <AdminButton
        label="Apri sul sito"
        icon="open-outline"
        variant="soft"
        tone="primary"
        onPress={() => {
          void openInBrowser(adminWebUrl(webPath));
        }}
        style={styles.placeholderBtn}
      />
    </View>
  );
}

export function AdminLoading({
  text,
  inline,
  style,
}: {
  text?: string;
  /** Piccolo, in riga (es. dentro una card) */
  inline?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const p = useAdminPalette();
  if (inline) {
    return (
      <View style={[styles.loadingInline, style]}>
        <ActivityIndicator size="small" color={p.accent} />
        {text ? <Text style={[styles.loadingInlineText, { color: p.secondary }]}>{text}</Text> : null}
      </View>
    );
  }
  return (
    <View style={[styles.loading, style]}>
      <ActivityIndicator size="large" color={p.accent} />
      {text ? <Text style={[styles.loadingText, { color: p.secondary }]}>{text}</Text> : null}
    </View>
  );
}

export function AdminNotice({
  tone = 'info',
  icon,
  title,
  children,
  style,
}: {
  tone?: AdminTone;
  icon?: AdminIconName;
  title?: string;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const p = useAdminPalette();
  const color = ADMIN_TONE_COLORS[tone];
  const defaultIcon: AdminIconName =
    tone === 'error' ? 'alert-circle-outline' : tone === 'warning' ? 'warning-outline' : 'information-circle-outline';
  return (
    <View style={[styles.notice, { backgroundColor: `${color}14`, borderColor: `${color}40` }, style]}>
      <Ionicons name={icon ?? defaultIcon} size={18} color={color} style={styles.noticeIcon} />
      <View style={styles.flex}>
        {title ? <Text style={[styles.noticeTitle, { color: p.text }]}>{title}</Text> : null}
        {typeof children === 'string' ? (
          <Text style={[styles.noticeText, { color: p.text }]}>{children}</Text>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Badge
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminBadgeProps {
  /** Testo (se assente e c'è `status`, si usa l'etichetta italiana dello stato) */
  label?: string;
  tone?: AdminTone;
  /** Stato grezzo dell'API (pending, approved, rejected, open, ...) */
  status?: string | null;
  icon?: AdminIconName;
  style?: StyleProp<ViewStyle>;
}

/** Pill di stato colorata. */
export function AdminBadge({ label, tone, status, icon, style }: AdminBadgeProps) {
  const info = status !== undefined ? adminStatusInfo(status) : null;
  const text = label ?? info?.label ?? '';
  const color = ADMIN_TONE_COLORS[tone ?? info?.tone ?? 'neutral'];
  return (
    <View style={[styles.badge, { backgroundColor: `${color}1F`, borderColor: `${color}55` }, style]}>
      {icon ? <Ionicons name={icon} size={11} color={color} style={styles.badgeIcon} /> : null}
      <Text style={[styles.badgeText, { color }]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

/** Contatore rosso (nascosto se count <= 0). */
export function AdminCountBadge({ count, tone = 'error', style }: { count: number; tone?: AdminTone; style?: StyleProp<ViewStyle> }) {
  if (!count || count <= 0) return null;
  return (
    <View style={[styles.countBadge, { backgroundColor: ADMIN_TONE_COLORS[tone] }, style]}>
      <Text style={styles.countBadgeText}>{count > 99 ? '99+' : count}</Text>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Pulsanti e azioni
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminButtonProps {
  label: string;
  onPress: () => void;
  icon?: AdminIconName;
  /** Colore (default primary) */
  tone?: AdminTone;
  /** solid = pieno, outline = bordo, soft = sfondo tenue */
  variant?: 'solid' | 'outline' | 'soft';
  size?: 'sm' | 'md';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function AdminButton({
  label,
  onPress,
  icon,
  tone = 'primary',
  variant = 'solid',
  size = 'md',
  loading,
  disabled,
  style,
}: AdminButtonProps) {
  const color = ADMIN_TONE_COLORS[tone];
  const isDisabled = !!disabled || !!loading;
  const fg = variant === 'solid' ? '#FFFFFF' : color;
  const containerStyle: StyleProp<ViewStyle> = [
    styles.button,
    size === 'sm' ? styles.buttonSm : styles.buttonMd,
    variant === 'solid' && { backgroundColor: color },
    variant === 'outline' && { borderWidth: 1, borderColor: `${color}AA`, backgroundColor: 'transparent' },
    variant === 'soft' && { backgroundColor: `${color}1F` },
    isDisabled && styles.disabled,
    style,
  ];
  return (
    <TouchableOpacity
      onPress={() => {
        if (isDisabled) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      disabled={isDisabled}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={containerStyle}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 15 : 17} color={fg} style={styles.buttonIcon} /> : null}
          <Text style={[size === 'sm' ? styles.buttonTextSm : styles.buttonText, { color: fg }]} numberOfLines={1}>
            {label}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export interface AdminRejectPrompt {
  title?: string;
  message?: string;
  placeholder?: string;
  /** Motivo obbligatorio */
  required?: boolean;
  maxLength?: number;
}

export interface AdminActionButtonsProps {
  onApprove: () => unknown;
  /** Riceve il motivo se è impostato rejectPrompt */
  onReject: (reason?: string) => unknown;
  approveLabel?: string;
  rejectLabel?: string;
  disabled?: boolean;
  /** Default true: Alert di conferma prima di eseguire */
  confirm?: boolean;
  approveConfirmTitle?: string;
  approveConfirmMessage?: string;
  rejectConfirmTitle?: string;
  rejectConfirmMessage?: string;
  /** Se presente, il rifiuto apre un modale con campo motivo (al posto dell'Alert) */
  rejectPrompt?: AdminRejectPrompt;
  hideApprove?: boolean;
  hideReject?: boolean;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
}

/**
 * Coppia Approva / Rifiuta con conferma e stato di caricamento.
 * Se onApprove/onReject restituiscono una Promise, il pulsante resta in caricamento fino
 * alla fine; se la Promise fallisce viene mostrato un Alert con errorMessage(err).
 */
export function AdminActionButtons({
  onApprove,
  onReject,
  approveLabel = 'Approva',
  rejectLabel = 'Rifiuta',
  disabled,
  confirm = true,
  approveConfirmTitle,
  approveConfirmMessage,
  rejectConfirmTitle,
  rejectConfirmMessage,
  rejectPrompt,
  hideApprove,
  hideReject,
  size = 'sm',
  style,
}: AdminActionButtonsProps) {
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [promptVisible, setPromptVisible] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const execute = async (kind: 'approve' | 'reject', reason?: string) => {
    setBusy(kind);
    try {
      await (kind === 'approve' ? onApprove() : onReject(reason));
      if (mounted.current) setPromptVisible(false);
    } catch (err) {
      if (!isAbortError(err)) Alert.alert('Errore', errorMessage(err));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const handleApprove = () => {
    if (!confirm) {
      void execute('approve');
      return;
    }
    confirmAlert(approveConfirmTitle ?? `${approveLabel}?`, approveConfirmMessage ?? 'Confermi l\'operazione?', () => {
      void execute('approve');
    }, { confirmLabel: approveLabel });
  };

  const handleReject = () => {
    if (rejectPrompt) {
      setPromptVisible(true);
      return;
    }
    if (!confirm) {
      void execute('reject');
      return;
    }
    confirmAlert(
      rejectConfirmTitle ?? `${rejectLabel}?`,
      rejectConfirmMessage ?? 'Confermi l\'operazione?',
      () => {
        void execute('reject');
      },
      { confirmLabel: rejectLabel, destructive: true }
    );
  };

  const isDisabled = !!disabled || busy !== null;

  return (
    <View style={[styles.actionsRow, style]}>
      {!hideReject ? (
        <AdminButton
          label={rejectLabel}
          icon="close"
          tone="error"
          variant="outline"
          size={size}
          loading={busy === 'reject' && !promptVisible}
          disabled={isDisabled}
          onPress={handleReject}
          style={styles.flex}
        />
      ) : null}
      {!hideApprove ? (
        <AdminButton
          label={approveLabel}
          icon="checkmark"
          tone="success"
          variant="solid"
          size={size}
          loading={busy === 'approve'}
          disabled={isDisabled}
          onPress={handleApprove}
          style={styles.flex}
        />
      ) : null}
      {rejectPrompt ? (
        <AdminPromptModal
          visible={promptVisible}
          title={rejectPrompt.title ?? rejectLabel}
          message={rejectPrompt.message}
          placeholder={rejectPrompt.placeholder ?? 'Motivo (facoltativo)'}
          required={rejectPrompt.required}
          maxLength={rejectPrompt.maxLength}
          confirmLabel={rejectLabel}
          destructive
          loading={busy === 'reject'}
          onCancel={() => setPromptVisible(false)}
          onConfirm={(reason) => {
            void execute('reject', reason || undefined);
          }}
        />
      ) : null}
    </View>
  );
}

export interface AdminPromptModalProps {
  visible: boolean;
  title: string;
  message?: string;
  placeholder?: string;
  /** Valore iniziale (reimpostato a ogni apertura) */
  initialValue?: string;
  /** Default true */
  multiline?: boolean;
  /** Il pulsante di conferma resta disattivato finché il campo è vuoto */
  required?: boolean;
  maxLength?: number;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  keyboardType?: TextInputProps['keyboardType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  onCancel: () => void;
  /** Riceve il testo già ripulito dagli spazi iniziali/finali */
  onConfirm: (value: string) => void;
}

/** Modale con campo di testo (motivo del rifiuto, disclaimer, email, importi...). */
export function AdminPromptModal({
  visible,
  title,
  message,
  placeholder,
  initialValue,
  multiline = true,
  required,
  maxLength,
  confirmLabel = 'Conferma',
  cancelLabel = 'Annulla',
  destructive,
  loading,
  keyboardType,
  autoCapitalize,
  onCancel,
  onConfirm,
}: AdminPromptModalProps) {
  const p = useAdminPalette();
  const [text, setText] = useState(initialValue ?? '');

  useEffect(() => {
    if (visible) setText(initialValue ?? '');
    // Reimposta il testo solo all'apertura del modale
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const trimmed = text.trim();
  const canConfirm = !loading && (!required || trimmed.length > 0);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.modalBox, { backgroundColor: p.modalBg }]}>
          <Text style={[styles.modalTitle, { color: p.text }]}>{title}</Text>
          {message ? <Text style={[styles.modalText, { color: p.secondary }]}>{message}</Text> : null}
          <TextInput
            value={text}
            onChangeText={(v) => setText(maxLength ? v.slice(0, maxLength) : v)}
            placeholder={placeholder}
            placeholderTextColor={p.tertiary}
            multiline={multiline}
            keyboardType={keyboardType}
            autoCapitalize={autoCapitalize ?? 'sentences'}
            autoFocus
            style={[
              styles.modalInput,
              multiline && styles.modalInputMultiline,
              { color: p.text, borderColor: p.border, backgroundColor: p.inputBg },
            ]}
          />
          {maxLength ? (
            <Text style={[styles.modalCounter, { color: p.tertiary }]}>
              {text.length}/{maxLength}
            </Text>
          ) : null}
          <View style={styles.actionsRow}>
            <AdminButton label={cancelLabel} variant="soft" tone="neutral" onPress={onCancel} disabled={loading} style={styles.flex} />
            <AdminButton
              label={confirmLabel}
              tone={destructive ? 'error' : 'primary'}
              onPress={() => onConfirm(trimmed)}
              loading={loading}
              disabled={!canConfirm}
              style={styles.flex}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Ricerca e filtri
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminSearchBarProps {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  autoFocus?: boolean;
  /** Mostra uno spinner al posto della lente */
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function AdminSearchBar({
  value,
  onChangeText,
  placeholder = 'Cerca…',
  onSubmit,
  autoFocus,
  loading,
  style,
}: AdminSearchBarProps) {
  const p = useAdminPalette();
  return (
    <View style={[styles.search, { backgroundColor: p.inputBg }, style]}>
      {loading ? (
        <ActivityIndicator size="small" color={p.secondary} style={styles.searchIcon} />
      ) : (
        <Ionicons name="search" size={18} color={p.secondary} style={styles.searchIcon} />
      )}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={p.tertiary}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        style={[styles.searchInput, { color: p.text }]}
      />
      {value ? (
        <TouchableOpacity onPress={() => onChangeText('')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Cancella ricerca">
          <Ionicons name="close-circle" size={18} color={p.tertiary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export interface AdminSegmentOption<T extends string> {
  value: T;
  label: string;
  /** Contatore facoltativo accanto all'etichetta */
  count?: number;
}

export interface AdminSegmentedProps<T extends string> {
  options: ReadonlyArray<AdminSegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  style?: StyleProp<ViewStyle>;
}

/** Filtri a "chip" scorrevoli (es. In attesa / Approvati / Rifiutati). */
export function AdminSegmented<T extends string>({ options, value, onChange, style }: AdminSegmentedProps<T>) {
  const p = useAdminPalette();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.segmentedScroll, style]}
      contentContainerStyle={styles.segmented}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <TouchableOpacity
            key={opt.value}
            onPress={() => {
              if (!active) {
                Haptics.selectionAsync().catch(() => {});
                onChange(opt.value);
              }
            }}
            activeOpacity={0.75}
            style={[styles.segment, { backgroundColor: active ? p.accent : p.card }]}
          >
            <Text style={[styles.segmentText, { color: active ? '#FFFFFF' : p.text }]} numberOfLines={1}>
              {opt.label}
              {opt.count !== undefined ? ` (${opt.count})` : ''}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Statistiche
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminStatItem {
  label: string;
  value: string | number;
  tone?: AdminTone;
  icon?: AdminIconName;
}

export function AdminStat({ label, value, tone, icon, style }: AdminStatItem & { style?: StyleProp<ViewStyle> }) {
  const p = useAdminPalette();
  const color = tone ? ADMIN_TONE_COLORS[tone] : p.text;
  return (
    <View style={[styles.stat, { backgroundColor: p.card }, style]}>
      <View style={styles.statTop}>
        {icon ? <Ionicons name={icon} size={15} color={tone ? color : p.secondary} style={styles.statIcon} /> : null}
        <Text style={[styles.statLabel, { color: p.secondary }]} numberOfLines={2}>
          {label}
        </Text>
      </View>
      <Text style={[styles.statValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

/** Griglia di statistiche a 2 colonne. */
export function AdminStatGrid({ items, style }: { items: ReadonlyArray<AdminStatItem>; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.statGrid, style]}>
      {items.map((it, i) => (
        <AdminStat key={`${it.label}-${i}`} {...it} style={styles.statCell} />
      ))}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Immagini
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminImageViewerProps {
  visible: boolean;
  images: ReadonlyArray<string>;
  initialIndex?: number;
  onClose: () => void;
}

/** Viewer a schermo intero: scorrimento orizzontale tra le immagini e zoom con le dita. */
export function AdminImageViewer({ visible, images, initialIndex = 0, onClose }: AdminImageViewerProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const startIndex = Math.min(Math.max(initialIndex, 0), Math.max(images.length - 1, 0));
  const [index, setIndex] = useState(startIndex);

  useEffect(() => {
    if (visible) setIndex(startIndex);
  }, [visible, startIndex]);

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={styles.viewer}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: startIndex * width, y: 0 }}
          onMomentumScrollEnd={(e) => {
            const next = Math.round(e.nativeEvent.contentOffset.x / Math.max(width, 1));
            setIndex(Math.min(Math.max(next, 0), images.length - 1));
          }}
        >
          {images.map((uri, i) => (
            <ScrollView
              key={`${uri}-${i}`}
              style={{ width, height }}
              contentContainerStyle={styles.viewerPage}
              maximumZoomScale={4}
              minimumZoomScale={1}
              centerContent
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
            >
              <Image source={{ uri }} style={{ width, height }} resizeMode="contain" />
            </ScrollView>
          ))}
        </ScrollView>
        <View style={[styles.viewerTopBar, { top: insets.top + 8 }]}>
          <Text style={styles.viewerCounter}>{images.length > 1 ? `${index + 1} / ${images.length}` : ''}</Text>
          <View style={styles.viewerTopActions}>
            {images[index] ? (
              <TouchableOpacity
                onPress={() => {
                  void openInBrowser(images[index]);
                }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityLabel="Apri nel browser"
                style={styles.viewerBtn}
              >
                <Ionicons name="open-outline" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel="Chiudi"
              style={styles.viewerBtn}
            >
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export interface AdminImageProps {
  uri?: string | null;
  /** Galleria da aprire nel viewer (default [uri]) */
  images?: ReadonlyArray<string>;
  /** Indice iniziale nel viewer (default: posizione di uri in images, altrimenti 0) */
  index?: number;
  /** Lato della miniatura quadrata (default 72); ignorato se width/height sono impostati */
  size?: number;
  width?: ViewStyle['width'];
  height?: ViewStyle['height'];
  aspectRatio?: number;
  radius?: number;
  /** Sovrascrive l'apertura del viewer (es. video → openInBrowser) */
  onPress?: () => void;
  disableViewer?: boolean;
  /** Nodo sovrapposto (es. icona play per i video, badge di stato) */
  overlay?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Miniatura che al tocco apre il viewer a schermo intero (con zoom). */
export function AdminImage({
  uri,
  images,
  index,
  size = 72,
  width,
  height,
  aspectRatio,
  radius = theme.borderRadius.lg,
  onPress,
  disableViewer,
  overlay,
  style,
}: AdminImageProps) {
  const p = useAdminPalette();
  const [viewerOpen, setViewerOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  const gallery: ReadonlyArray<string> = images && images.length > 0 ? images : uri ? [uri] : [];
  const startIndex = index ?? (uri ? Math.max(gallery.indexOf(uri), 0) : 0);

  const boxStyle: StyleProp<ViewStyle> = [
    styles.imageBox,
    { borderRadius: radius, backgroundColor: p.card },
    width !== undefined || height !== undefined || aspectRatio !== undefined
      ? { width: width ?? '100%', height, aspectRatio }
      : { width: size, height: size },
    style,
  ];

  const handlePress = () => {
    if (onPress) {
      onPress();
      return;
    }
    if (!disableViewer && gallery.length > 0) setViewerOpen(true);
  };

  return (
    <>
      <TouchableOpacity
        onPress={handlePress}
        activeOpacity={0.85}
        disabled={!onPress && (disableViewer || gallery.length === 0)}
        style={boxStyle}
        accessibilityRole="imagebutton"
        accessibilityLabel="Apri immagine"
      >
        {uri && !failed ? (
          <Image source={{ uri }} style={styles.imageFill} resizeMode="cover" onError={() => setFailed(true)} />
        ) : (
          <View style={styles.imagePlaceholder}>
            <Ionicons name="image-outline" size={22} color={p.tertiary} />
          </View>
        )}
        {overlay ? <View style={styles.imageOverlay} pointerEvents="none">{overlay}</View> : null}
      </TouchableOpacity>
      {!onPress && !disableViewer && gallery.length > 0 ? (
        <AdminImageViewer
          visible={viewerOpen}
          images={gallery}
          initialIndex={startIndex}
          onClose={() => setViewerOpen(false)}
        />
      ) : null}
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Stili
// ─────────────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1 },
  disabled: { opacity: 0.5 },
  mono: { fontFamily: theme.typography.fontFamily.monospace, fontSize: 13 },
  scrollContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.xs,
    paddingBottom: 48,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.md,
    gap: theme.spacing.md,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitles: { flex: 1, minWidth: 0 },
  headerTitle: { ...theme.typography.headline, fontSize: 18, fontWeight: '700' },
  headerSubtitle: { ...theme.typography.caption1, marginTop: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },

  // Accesso negato
  denied: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing['3xl'],
    paddingBottom: 80,
  },
  deniedIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.lg,
  },
  deniedTitle: { ...theme.typography.title3, fontWeight: '700', textAlign: 'center' },
  deniedText: { ...theme.typography.subheadline, textAlign: 'center', marginTop: theme.spacing.sm },

  // Sezione
  section: {
    borderRadius: theme.borderRadius['2xl'],
    marginBottom: theme.spacing.md,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.xs,
  },
  sectionHeaderUnpadded: { paddingBottom: theme.spacing.sm },
  sectionHeaderIcon: { marginRight: theme.spacing.sm },
  sectionHeaderRight: { marginLeft: theme.spacing.sm },
  sectionTitle: { ...theme.typography.headline, fontWeight: '700' },
  sectionSubtitle: { ...theme.typography.caption1, marginTop: 2 },
  sectionBody: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    paddingTop: theme.spacing.xs,
  },
  sectionBodyNoHeader: { paddingTop: theme.spacing.md },
  sectionBodyUnpadded: {},

  groupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: theme.spacing.lg,
    marginBottom: theme.spacing.sm,
    paddingHorizontal: theme.spacing.xs,
  },
  groupTitle: {
    ...theme.typography.footnote,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },

  // Riga etichetta/valore
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: theme.spacing.md,
  },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 4 },
  rowLabelWrap: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, maxWidth: '45%' },
  rowLabelStackedWrap: { flexDirection: 'row', alignItems: 'center' },
  rowIcon: { marginRight: 6 },
  rowLabel: { ...theme.typography.subheadline },
  rowValueWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  rowValueStackedWrap: { flexDirection: 'row', alignItems: 'flex-start' },
  rowValue: { ...theme.typography.subheadline, fontWeight: '500', textAlign: 'right', flexShrink: 1 },
  rowValueStacked: { ...theme.typography.subheadline, flex: 1 },
  rowValueNode: { flexShrink: 1, alignItems: 'flex-end' },
  rowCopyBtn: { marginLeft: theme.spacing.sm },
  rowChevron: { marginLeft: 4 },

  // Riga di lista
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  listItemIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listItemBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
    paddingRight: theme.spacing.md,
    minHeight: 56,
  },
  listItemTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  listItemTitle: { ...theme.typography.subheadline, fontWeight: '600', flexShrink: 1 },
  listItemBadge: {},
  listItemSubtitle: { ...theme.typography.footnote, marginTop: 2 },
  listItemMeta: { ...theme.typography.caption1, marginTop: 2 },
  listItemRight: { marginLeft: theme.spacing.sm },
  listItemChevron: { marginLeft: 6 },

  // Vuoto / errore / caricamento
  empty: {
    alignItems: 'center',
    paddingVertical: theme.spacing['3xl'],
    paddingHorizontal: theme.spacing.xl,
  },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: { ...theme.typography.headline, marginTop: theme.spacing.md, textAlign: 'center' },
  emptyHint: { ...theme.typography.footnote, marginTop: theme.spacing.xs, textAlign: 'center' },
  retryBtn: { marginTop: theme.spacing.lg, minWidth: 140 },
  placeholderBtn: { alignSelf: 'center', minWidth: 180 },
  loading: { alignItems: 'center', justifyContent: 'center', paddingVertical: theme.spacing['5xl'] },
  loadingText: { ...theme.typography.footnote, marginTop: theme.spacing.md },
  loadingInline: { flexDirection: 'row', alignItems: 'center', paddingVertical: theme.spacing.sm, gap: theme.spacing.sm },
  loadingInlineText: { ...theme.typography.footnote },

  // Avviso
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  noticeIcon: { marginRight: theme.spacing.sm, marginTop: 1 },
  noticeTitle: { ...theme.typography.subheadline, fontWeight: '700', marginBottom: 2 },
  noticeText: { ...theme.typography.footnote },

  // Badge
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: theme.borderRadius.full,
    borderWidth: 1,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
  },
  badgeIcon: { marginRight: 3 },
  badgeText: { ...theme.typography.caption1, fontWeight: '600' },
  countBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: theme.spacing.sm,
  },
  countBadgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },

  // Pulsanti
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.borderRadius.button,
  },
  buttonSm: { height: 36, paddingHorizontal: theme.spacing.md },
  buttonMd: { height: 44, paddingHorizontal: theme.spacing.lg },
  buttonIcon: { marginRight: 6 },
  buttonText: { ...theme.typography.subheadline, fontWeight: '600' },
  buttonTextSm: { ...theme.typography.footnote, fontWeight: '600' },
  actionsRow: { flexDirection: 'row', gap: theme.spacing.sm, marginTop: theme.spacing.md },

  // Modale
  modalOverlay: {
    flex: 1,
    backgroundColor: theme.colors.overlay,
    justifyContent: 'center',
    padding: theme.spacing.xl,
  },
  modalBox: { borderRadius: theme.borderRadius.modal, padding: theme.spacing.xl },
  modalTitle: { ...theme.typography.headline, marginBottom: theme.spacing.sm },
  modalText: { ...theme.typography.footnote, marginBottom: theme.spacing.md },
  modalInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: theme.borderRadius.lg,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    ...theme.typography.body,
  },
  modalInputMultiline: { minHeight: 96, maxHeight: 200, textAlignVertical: 'top' },
  modalCounter: { ...theme.typography.caption2, textAlign: 'right', marginTop: 4 },

  // Ricerca
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.borderRadius.xl,
    paddingHorizontal: theme.spacing.md,
    height: 40,
    marginBottom: theme.spacing.md,
  },
  searchIcon: { marginRight: theme.spacing.sm },
  searchInput: { flex: 1, ...theme.typography.body, paddingVertical: 0 },

  // Filtri
  segmentedScroll: { flexGrow: 0, marginBottom: theme.spacing.md },
  segmented: { gap: theme.spacing.sm, paddingRight: theme.spacing.sm },
  segment: {
    height: 32,
    paddingHorizontal: theme.spacing.md,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: { ...theme.typography.footnote, fontWeight: '600' },

  // Statistiche
  stat: {
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.md,
  },
  statTop: { flexDirection: 'row', alignItems: 'center' },
  statIcon: { marginRight: 4 },
  statLabel: { ...theme.typography.caption1, flexShrink: 1 },
  statValue: { ...theme.typography.title2, fontWeight: '700', marginTop: 4 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: theme.spacing.md },
  statCell: { width: '48.5%', marginBottom: theme.spacing.sm },

  // Immagini
  imageBox: { overflow: 'hidden' },
  imageFill: { width: '100%', height: '100%' },
  imagePlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  imageOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewer: { flex: 1, backgroundColor: '#000000' },
  viewerPage: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  viewerTopBar: {
    position: 'absolute',
    left: theme.spacing.lg,
    right: theme.spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  viewerCounter: { color: '#FFFFFF', ...theme.typography.subheadline, fontWeight: '600' },
  viewerTopActions: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  viewerBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
