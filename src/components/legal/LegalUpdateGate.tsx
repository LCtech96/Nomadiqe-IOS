/**
 * Nuova accettazione dei documenti legali aggiornati (P10, SPEC §9.4 "One gate").
 *
 * Unico punto dell'app che chiede di riaccettare i termini: legge GET /api/legal/status
 * (services/legal.service.ts → getLegalStatus) e, se ci sono documenti aggiornati da
 * accettare per il ruolo dell'utente, mostra un foglio con l'elenco. Ogni documento si apre
 * nel browser in-app in modalità app (?embed=app). «Accetto» → acceptDocuments (la versione
 * la decide il server); «Più tardi» nasconde il foglio fino al prossimo avvio dell'app.
 *
 * Senza props: P11 lo monta una volta in RootNavigator (dentro ThemeProvider, AuthProvider e
 * I18nProvider). Legge lo stato quando c'è un utente collegato e quando l'app torna in primo
 * piano (al massimo ogni 5 minuti). Silenzioso su 401, errori di rete e timeout: nessun
 * avviso, si riprova al prossimo ritorno in primo piano. Finché il preavviso legale non
 * aggiorna le versioni, il server risponde con un elenco vuoto e il foglio non compare.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type AppStateStatus,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';

import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { Button } from '../ui/Button';
import { useRevenueT, type RevenueKey } from '../../i18n/revenue';
import {
  acceptDocuments,
  getLegalStatus,
  withEmbedParam,
  type LegalDocumentType,
  type LegalRequiredDocument,
} from '../../services/legal.service';

/** Intervallo minimo tra due letture dello stato al ritorno in primo piano. */
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

const STATUS_TIMEOUT_MS = 15000;

const DOCUMENT_TITLE_KEYS: Readonly<Record<LegalDocumentType, RevenueKey>> = {
  terms: 'legal.docTerms',
  privacy: 'legal.docPrivacy',
  host_terms: 'legal.docHostTerms',
  cancellation: 'legal.docCancellation',
  creator_terms: 'legal.docCreatorTerms',
  jolly_terms: 'legal.docJollyTerms',
  shuttle_terms: 'legal.docShuttleTerms',
  community_rules: 'legal.docCommunityRules',
};

/** «Più tardi» vale per tutta la sessione dell'app (anche se il componente viene rimontato). */
let dismissedForSession: string | null = null;

function signatureOf(userId: string, docs: readonly LegalRequiredDocument[]): string {
  return `${userId}:${docs.map((doc) => `${doc.documentType}@${doc.version}`).join('|')}`;
}

export function LegalUpdateGate() {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const t = useRevenueT();
  const userId = user?.id ?? null;

  const [required, setRequired] = useState<LegalRequiredDocument[]>([]);
  const [dismissed, setDismissed] = useState<string | null>(dismissedForSession);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const mountedRef = useRef(true);
  const userIdRef = useRef<string | null>(userId);
  const lastFetchRef = useRef(0);
  const inFlightRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      inFlightRef.current?.abort();
      inFlightRef.current = null;
    };
  }, []);

  const refresh = useCallback(async (force: boolean) => {
    const forUser = userIdRef.current;
    if (!forUser) return;
    const now = Date.now();
    if (!force && now - lastFetchRef.current < REFRESH_INTERVAL_MS) return;
    if (inFlightRef.current) return;
    lastFetchRef.current = now;
    const controller = new AbortController();
    inFlightRef.current = controller;
    try {
      const docs = await getLegalStatus({ signal: controller.signal, timeoutMs: STATUS_TIMEOUT_MS });
      if (!mountedRef.current || userIdRef.current !== forUser) return;
      setRequired(docs);
    } catch {
      // 401 (sessione scaduta), rete assente, timeout o errore del sito: nessun avviso.
      // Il prossimo ritorno in primo piano riprova senza attendere l'intervallo.
      lastFetchRef.current = 0;
    } finally {
      if (inFlightRef.current === controller) inFlightRef.current = null;
    }
  }, []);

  // Cambio utente (accesso, uscita, altro account): stato azzerato e nuova lettura.
  useEffect(() => {
    userIdRef.current = userId;
    inFlightRef.current?.abort();
    inFlightRef.current = null;
    lastFetchRef.current = 0;
    setRequired([]);
    setError(null);
    setDone(false);
    setSubmitting(false);
    if (userId) void refresh(true);
  }, [userId, refresh]);

  // Ritorno in primo piano.
  useEffect(() => {
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') void refresh(false);
    };
    const subscription = AppState.addEventListener('change', onChange);
    return () => subscription.remove();
  }, [refresh]);

  const signature = userId ? signatureOf(userId, required) : '';
  const pending = required.length > 0 && dismissed !== signature;
  const visible = Boolean(userId) && (pending || done);

  const openDocument = useCallback(
    async (doc: LegalRequiredDocument) => {
      const target = withEmbedParam(doc.url);
      try {
        await WebBrowser.openBrowserAsync(target);
      } catch {
        Linking.openURL(target).catch(() => {
          if (mountedRef.current) setError(t('legal.gateOpenError'));
        });
      }
    },
    [t]
  );

  const onLater = useCallback(() => {
    if (submitting) return;
    if (done) {
      setDone(false);
      return;
    }
    dismissedForSession = signature;
    setDismissed(signature);
    setError(null);
  }, [done, signature, submitting]);

  const onAccept = useCallback(async () => {
    if (submitting || required.length === 0) return;
    const forUser = userIdRef.current;
    setSubmitting(true);
    setError(null);
    try {
      await acceptDocuments(required.map((doc) => doc.documentType));
      if (!mountedRef.current || userIdRef.current !== forUser) return;
      setRequired([]);
      setDone(true);
    } catch {
      if (mountedRef.current) setError(t('legal.gateError'));
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  }, [required, submitting, t]);

  if (!visible) return null;

  const bg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const accent = isDark ? theme.colors.primary.light : theme.colors.primary.blue;

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onLater}>
      <View style={styles.overlay}>
        <View style={styles.backdrop} />
        <View style={[styles.sheet, { backgroundColor: bg }]} accessibilityViewIsModal>
          {done ? (
            <View style={styles.doneBox}>
              <Ionicons name="checkmark-circle" size={44} color={theme.colors.success} />
              <Text style={[styles.doneText, { color: textColor }]}>{t('legal.gateDone')}</Text>
              <Button variant="secondary" onPress={() => setDone(false)} style={styles.fullButton}>
                {t('legal.gateClose')}
              </Button>
            </View>
          ) : (
            <>
              <View style={styles.header}>
                <Ionicons name="document-text-outline" size={24} color={accent} />
                <Text style={[styles.title, { color: textColor }]} accessibilityRole="header">
                  {t('legal.gateTitle')}
                </Text>
              </View>
              <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
                <Text style={[styles.body, { color: secondary }]}>{t('legal.gateBody')}</Text>
                <Text style={[styles.sectionLabel, { color: secondary }]}>{t('legal.gateDocuments')}</Text>
                {required.map((doc) => (
                  <TouchableOpacity
                    key={doc.documentType}
                    style={styles.docRow}
                    onPress={() => void openDocument(doc)}
                    accessibilityRole="link"
                    accessibilityLabel={t(DOCUMENT_TITLE_KEYS[doc.documentType])}
                  >
                    <View style={styles.docText}>
                      <Text style={[styles.docTitle, { color: accent }]}>
                        {t(DOCUMENT_TITLE_KEYS[doc.documentType])}
                      </Text>
                      <Text style={[styles.docVersion, { color: secondary }]}>
                        {t('legal.gateVersion', { version: doc.version })}
                      </Text>
                    </View>
                    <Ionicons name="open-outline" size={18} color={accent} />
                  </TouchableOpacity>
                ))}
                <Text style={[styles.confirm, { color: secondary }]}>{t('legal.gateConfirm')}</Text>
                {error ? (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
                    <Text style={[styles.errorText, { color: theme.colors.error }]}>{error}</Text>
                  </View>
                ) : null}
              </ScrollView>
              <Button onPress={() => void onAccept()} loading={submitting} disabled={submitting} style={styles.fullButton}>
                {t('legal.gateAccept')}
              </Button>
              <Button
                variant="ghost"
                onPress={onLater}
                disabled={submitting}
                style={[styles.fullButton, { marginTop: theme.spacing.sm }]}
              >
                {t('legal.gateLater')}
              </Button>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    borderTopLeftRadius: theme.borderRadius.xl,
    borderTopRightRadius: theme.borderRadius.xl,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
    maxHeight: '90%',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginBottom: theme.spacing.md },
  title: { ...theme.typography.title3, fontWeight: '700', flex: 1 },
  scroll: { flexGrow: 0 },
  body: { ...theme.typography.subheadline, marginBottom: theme.spacing.md },
  sectionLabel: { ...theme.typography.footnote, fontWeight: '600', marginBottom: theme.spacing.xs },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.35)',
  },
  docText: { flex: 1 },
  docTitle: { ...theme.typography.body, fontWeight: '600' },
  docVersion: { ...theme.typography.footnote, marginTop: 2 },
  confirm: { ...theme.typography.footnote, marginTop: theme.spacing.md },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: theme.spacing.sm,
    borderRadius: theme.borderRadius.md,
    backgroundColor: 'rgba(255,59,48,0.1)',
    marginTop: theme.spacing.md,
  },
  errorText: { ...theme.typography.footnote, flex: 1 },
  fullButton: { marginTop: theme.spacing.lg, alignSelf: 'stretch' },
  doneBox: { alignItems: 'center', paddingVertical: theme.spacing.xl },
  doneText: { ...theme.typography.body, textAlign: 'center', marginTop: theme.spacing.md },
});

export default LegalUpdateGate;
