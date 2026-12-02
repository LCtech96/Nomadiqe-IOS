/**
 * Il tuo piano (ProfileStack 'AccountSubscription'), aperto da Impostazioni → Abbonamento e dal
 * blocco dell'eliminazione account. Sostituisce "Gestisci abbonamento sul sito".
 *
 * App Store 3.1.1: SOLO visualizzazione e disdetta. Mai acquisti, prezzi, upgrade o link al
 * checkout (/api/payment-plan/checkout resta sul sito).
 *
 * Fonti:
 *  - GET  /api/payment-plan/pro → { active, admin?, granted?, expiresAt, cancelAtPeriodEnd }
 *  - POST /api/payment-plan/pro → disdetta a fine periodo (Stripe cancel_at_period_end, nessun
 *    rimborso parziale), stessa azione del bottone "Disdici" del profilo sul sito
 *  - profilo (/api/profile/me, refreshProfile): payment_plan, payment_subscription_status,
 *    payment_subscription_expires_at
 *
 * Casi:
 *  (a) Pro incluso (admin / attivato da Nomadiqe) → nessuna azione
 *  (b) Account Pro con abbonamento → rinnovo o fine, "Disdici abbonamento" con conferma
 *  (c) piano annuale → scadenza; il sito non ha un'API per disdirlo: richiesta all'assistenza (email)
 *  (d) Pro con pagamento non riuscito / stato non verificabile → assistenza
 *  (e) piano storico gratuito → nessun addebito
 *  (f) nessun abbonamento
 */

import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert, Linking, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';

import { Button } from '../../../components/ui';
import { useAuth } from '../../../contexts/AuthContext';
import { theme } from '../../../theme';
import { isApiError } from '../../../services/api';
import {
  ACCOUNT_SUPPORT_EMAIL,
  AccountService,
  PRO_SUPPORT_WHATSAPP_URL,
  getSubscriptionSummary,
  type ProSubscriptionState,
  type SubscriptionKind,
} from '../../../services/account.service';
import { formatDate } from '../../../utils/formatters';
import type { ProfileScreenProps } from '../../../types/navigation';
import { Notice, ScreenHeader, StatusPill, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

const TEXTS = {
  title: 'Il tuo piano',
  loading: 'Caricamento…',
  proTitle: 'Account Pro',
  proActive: 'Attivo',
  proCancelled: 'Disdetto',
  proIncludedAdmin: "Incluso per l'admin, senza abbonamento.",
  proIncludedGranted: 'Attivato da Nomadiqe, senza abbonamento: nessun addebito.',
  renewsOn: (date: string) => `Si rinnova il ${date}.`,
  renewsUnknown: 'Si rinnova automaticamente ogni mese.',
  endsOn: (date: string) => `Disdetto: resta attivo fino al ${date}, poi non verrà rinnovato.`,
  endsUnknown: 'Disdetto: resta attivo fino alla fine del periodo già pagato, poi non verrà rinnovato.',
  cancelHint: 'Puoi disdire quando vuoi: resta attivo fino alla fine del periodo già pagato. Non sono previsti rimborsi per il periodo in corso.',
  cancelButton: 'Disdici abbonamento',
  confirmTitle: "Disdire l'Account Pro?",
  confirmMessage: (date: string | null) =>
    date
      ? `Non verrà più rinnovato: resta attivo fino al ${date}, poi torni all'Account Base. Non sono previsti rimborsi per il periodo in corso.`
      : "Non verrà più rinnovato: resta attivo fino alla fine del periodo già pagato, poi torni all'Account Base. Non sono previsti rimborsi per il periodo in corso.",
  keep: 'Mantieni Pro',
  confirmCancel: 'Disdici',
  cancelledTitle: 'Abbonamento disdetto',
  cancelledMessage: (date: string | null) =>
    date ? `Resta attivo fino al ${date}. Non riceverai altri addebiti.` : 'Resta attivo fino alla fine del periodo. Non riceverai altri addebiti.',
  cancelErrorTitle: 'Disdetta non riuscita',
  cancelErrorFallback: 'Controlla la connessione e riprova.',
  whatsapp: 'Assistenza WhatsApp Pro',
  annualTitle: 'Piano annuale',
  annualValidUntil: (date: string) => `Valido fino al ${date}.`,
  annualNoDate: 'Piano attivo.',
  annualCancelInfo:
    "La disdetta del piano annuale si richiede all'assistenza: scrivici e ti confermiamo via email che non verrà rinnovato.",
  annualCancelButton: 'Richiedi la disdetta',
  paymentFailedTitle: 'Pagamento non riuscito',
  paymentFailedBody:
    "L'ultimo pagamento dell'abbonamento non è andato a buon fine. Scrivi all'assistenza per sistemarlo o per disdire.",
  proUnverifiedBody:
    "Non riusciamo a leggere lo stato del tuo Account Pro. Riprova tra poco; se il problema continua scrivi all'assistenza.",
  proLoadError: "Impossibile verificare l'Account Pro.",
  retry: 'Riprova',
  writeSupport: "Scrivi all'assistenza",
  grandfatheredTitle: 'Piano storico',
  grandfatheredBody: 'Piano storico incluso: nessun addebito.',
  otherTitle: 'Abbonamento attivo',
  otherBody: "Per informazioni o per disdire il tuo abbonamento scrivi all'assistenza.",
  noneTitle: 'Nessun abbonamento attivo',
  noneBody: 'Al momento non hai abbonamenti a pagamento: nessun addebito.',
  openError: 'Impossibile aprire il link. Scrivici a',
} as const;

/** Data leggibile in italiano (null se assente o non valida). */
function formatPlanDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  try {
    return formatDate(d, 'd MMMM yyyy', 'it');
  } catch {
    return null;
  }
}

export default function SubscriptionScreen({ navigation }: ProfileScreenProps<'AccountSubscription'>) {
  const { profile, refreshProfile } = useAuth();
  const p = useBookingPalette();

  const [pro, setPro] = useState<ProSubscriptionState | null>(null);
  const [proError, setProError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const loadSeqRef = useRef(0);

  const load = useCallback(
    async (mode: 'focus' | 'refresh') => {
      const seq = ++loadSeqRef.current;
      if (mode === 'refresh') setRefreshing(true);
      const [, proResult] = await Promise.all([
        refreshProfile().catch(() => null),
        AccountService.getProSubscription().then(
          (state) => ({ ok: true as const, state }),
          (err: unknown) => ({
            ok: false as const,
            message: isApiError(err) || err instanceof Error ? err.message : TEXTS.proLoadError,
          })
        ),
      ]);
      if (seq !== loadSeqRef.current) return;
      if (proResult.ok) {
        setPro(proResult.state);
        setProError(null);
      } else {
        setProError(proResult.message || TEXTS.proLoadError);
      }
      setLoading(false);
      setRefreshing(false);
    },
    [refreshProfile]
  );

  useFocusEffect(
    useCallback(() => {
      load('focus');
    }, [load])
  );

  const openLink = (url: string) => {
    Linking.openURL(url).catch(() => Alert.alert(TEXTS.openError, ACCOUNT_SUPPORT_EMAIL));
  };

  const summary = getSubscriptionSummary(profile);

  const writeSupport = (kind: SubscriptionKind) => {
    openLink(AccountService.supportSubscriptionMailto(profile?.username, kind));
  };

  const doCancel = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      const next = await AccountService.cancelProSubscription();
      setPro(next);
      setProError(null);
      refreshProfile().catch(() => null);
      Alert.alert(TEXTS.cancelledTitle, TEXTS.cancelledMessage(formatPlanDate(next.expiresAt)));
    } catch (err) {
      const message = isApiError(err) || err instanceof Error ? err.message : '';
      Alert.alert(TEXTS.cancelErrorTitle, message || TEXTS.cancelErrorFallback);
    } finally {
      setCancelling(false);
    }
  };

  const confirmCancel = () => {
    if (cancelling) return;
    Alert.alert(TEXTS.confirmTitle, TEXTS.confirmMessage(formatPlanDate(pro?.expiresAt)), [
      { text: TEXTS.keep, style: 'cancel' },
      { text: TEXTS.confirmCancel, style: 'destructive', onPress: () => void doCancel() },
    ]);
  };

  // ── Blocchi della schermata ────────────────────────────────────────────────

  const card = (children: React.ReactNode) => (
    <View style={[bookingStyles.card, { backgroundColor: p.card }]}>{children}</View>
  );

  const cardHeader = (
    icon: keyof typeof Ionicons.glyphMap,
    title: string,
    pill?: { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' | 'info' }
  ) => (
    <View style={styles.cardHeader}>
      <Ionicons name={icon} size={26} color={theme.colors.primary.blue} />
      <Text style={[styles.cardTitle, { color: p.text }]}>{title}</Text>
      {pill ? <StatusPill label={pill.label} tone={pill.tone} /> : null}
    </View>
  );

  const whatsappRow = (
    <Button variant="outline" onPress={() => openLink(PRO_SUPPORT_WHATSAPP_URL)} style={styles.actionButton}>
      {TEXTS.whatsapp}
    </Button>
  );

  const renderContent = () => {
    // (a) Pro incluso (admin / attivato da Nomadiqe): nessun abbonamento da gestire
    if (pro?.active && (pro.admin || pro.granted)) {
      return card(
        <>
          {cardHeader('diamond-outline', TEXTS.proTitle, { label: TEXTS.proActive, tone: 'success' })}
          <Text style={[styles.body, { color: p.secondary }]}>
            {pro.admin ? TEXTS.proIncludedAdmin : TEXTS.proIncludedGranted}
          </Text>
          {whatsappRow}
        </>
      );
    }

    // (b) Account Pro con abbonamento Stripe
    if (pro?.active) {
      const date = formatPlanDate(pro.expiresAt);
      const cancelled = pro.cancelAtPeriodEnd === true;
      return card(
        <>
          {cardHeader(
            'diamond-outline',
            TEXTS.proTitle,
            cancelled ? { label: TEXTS.proCancelled, tone: 'warning' } : { label: TEXTS.proActive, tone: 'success' }
          )}
          <Text style={[styles.body, { color: p.text }]}>
            {cancelled
              ? date
                ? TEXTS.endsOn(date)
                : TEXTS.endsUnknown
              : date
                ? TEXTS.renewsOn(date)
                : TEXTS.renewsUnknown}
          </Text>
          {!cancelled ? <Text style={[styles.body, { color: p.secondary }]}>{TEXTS.cancelHint}</Text> : null}
          {whatsappRow}
          {!cancelled ? (
            <Button
              variant="destructive"
              onPress={confirmCancel}
              loading={cancelling}
              disabled={cancelling}
              style={styles.actionButton}
            >
              {TEXTS.cancelButton}
            </Button>
          ) : null}
        </>
      );
    }

    // Pro nel profilo ma GET non riuscito: errore con "Riprova" (mai un'azione alla cieca)
    if (summary.kind === 'pro' && summary.live && proError) {
      return card(
        <>
          {cardHeader('diamond-outline', TEXTS.proTitle)}
          <Notice icon="cloud-offline-outline" tone="warning">
            {`${TEXTS.proLoadError} ${proError}`}
          </Notice>
          <Button onPress={() => load('refresh')} style={styles.actionButton}>
            {TEXTS.retry}
          </Button>
          <Button variant="outline" onPress={() => writeSupport('pro')} style={styles.actionButton}>
            {TEXTS.writeSupport}
          </Button>
        </>
      );
    }

    // (c) Piano annuale: nessuna API di disdetta sul sito → assistenza
    if (summary.kind === 'annual' && summary.live) {
      const date = formatPlanDate(summary.expiresAt);
      return card(
        <>
          {cardHeader(
            'card-outline',
            TEXTS.annualTitle,
            summary.paymentFailed
              ? { label: TEXTS.paymentFailedTitle, tone: 'error' }
              : { label: TEXTS.proActive, tone: 'success' }
          )}
          <Text style={[styles.body, { color: p.text }]}>{date ? TEXTS.annualValidUntil(date) : TEXTS.annualNoDate}</Text>
          {summary.paymentFailed ? (
            <Notice icon="alert-circle-outline" tone="error">
              {TEXTS.paymentFailedBody}
            </Notice>
          ) : null}
          <Text style={[styles.body, { color: p.secondary }]}>{TEXTS.annualCancelInfo}</Text>
          <Button variant="outline" onPress={() => writeSupport('annual')} style={styles.actionButton}>
            {TEXTS.annualCancelButton}
          </Button>
        </>
      );
    }

    // (d) Pro con pagamento non riuscito, oppure stato "vivo" non confermato dal server
    if (summary.kind === 'pro' && summary.live) {
      return card(
        <>
          {cardHeader(
            'diamond-outline',
            TEXTS.proTitle,
            summary.paymentFailed ? { label: TEXTS.paymentFailedTitle, tone: 'error' } : undefined
          )}
          <Notice icon="alert-circle-outline" tone={summary.paymentFailed ? 'error' : 'warning'}>
            {summary.paymentFailed ? TEXTS.paymentFailedBody : TEXTS.proUnverifiedBody}
          </Notice>
          <Button variant="outline" onPress={() => writeSupport('pro')} style={styles.actionButton}>
            {TEXTS.writeSupport}
          </Button>
        </>
      );
    }

    // (e) Piano storico gratuito
    if (summary.kind === 'grandfathered') {
      return card(
        <>
          {cardHeader('ribbon-outline', TEXTS.grandfatheredTitle, { label: TEXTS.proActive, tone: 'success' })}
          <Text style={[styles.body, { color: p.secondary }]}>{TEXTS.grandfatheredBody}</Text>
        </>
      );
    }

    // Stato Stripe "vivo" con piano non riconosciuto
    if (summary.kind === 'other') {
      return card(
        <>
          {cardHeader('card-outline', TEXTS.otherTitle)}
          <Text style={[styles.body, { color: p.secondary }]}>{TEXTS.otherBody}</Text>
          <Button variant="outline" onPress={() => writeSupport('other')} style={styles.actionButton}>
            {TEXTS.writeSupport}
          </Button>
        </>
      );
    }

    // (f) Nessun abbonamento (nessuna offerta d'acquisto: App Store 3.1.1)
    return card(
      <>
        {cardHeader('checkmark-circle', TEXTS.noneTitle)}
        <Text style={[styles.body, { color: p.secondary }]}>{TEXTS.noneBody}</Text>
      </>
    );
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} />
      {loading ? (
        <View style={bookingStyles.centered}>
          <ActivityIndicator color={theme.colors.primary.blue} />
          <Text style={[styles.loadingText, { color: p.secondary }]}>{TEXTS.loading}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={bookingStyles.scroll}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load('refresh')}
              tintColor={theme.colors.primary.blue}
            />
          }
        >
          {renderContent()}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingText: { ...theme.typography.footnote, marginTop: theme.spacing.md },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  cardTitle: { ...theme.typography.headline, fontWeight: '700', flex: 1 },
  body: { ...theme.typography.callout, marginBottom: theme.spacing.md },
  actionButton: { marginTop: theme.spacing.sm },
});
