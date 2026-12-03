/**
 * Card "Pagamenti" (Stripe Connect) di host e jolly (SPEC §0.6 "Connect onboarding", §11 P4).
 * - Stato: GET /api/stripe/connect-status (approvazione, account, cache Stripe sincronizzata).
 * - "Configura pagamenti": scelta del paese (PayoutCountrySheet, solo per un nuovo account) →
 *   POST /api/stripe/create-connect-account { country, appReturnUrl: buildAppReturnUrl('payouts/return') }
 *   → foglio openAuthSessionAsync (sessione effimera) che si chiude da solo al ritorno
 *   (status=success | refresh); con refresh il link si ricrea una volta. Poi connect-status?fresh=1.
 * - Cosa manca per incassare: PayoutGateNotice.
 * Nessun acquisto in-app: è l'incasso dei pagamenti dei clienti per servizi fisici.
 *
 * Props e onStatusChange({ hasAccount, onboardingComplete }) invariati (HostBookingsScreen,
 * PayoutsScreen, JollyPayoutsCard).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '../ui';
import { theme } from '../../theme';
import { isApiError } from '../../services/api';
import {
  getConnectStatus,
  payoutsErrorCode,
  runPayoutsOnboarding,
  toLegacyPayoutStatus,
  type ConnectStatus,
  type LegacyPayoutStatus,
} from '../../services/payouts.service';
import { useRevenueT } from '../../i18n/revenue';
import { Notice, bookingStyles, useBookingPalette } from '../../screens/bookings/bookingUi';
import { PayoutGateNotice } from './PayoutGateNotice';
import { PayoutCountrySheet, payoutCountryName } from './PayoutCountrySheet';

export interface StripePayoutsCardProps {
  /** Cambiandolo si ricarica lo stato (es. pull-to-refresh della schermata). */
  refreshKey?: number;
  /** Descrizione sotto il titolo (default generico). */
  description?: string;
  /** Avvia subito la configurazione se l'account non è ancora collegato (deep link "Pagamenti approvati"). */
  autoStart?: boolean;
  /** Chiamata dopo ogni lettura dello stato (es. per aggiornare il profilo della schermata). */
  onStatusChange?: (status: LegacyPayoutStatus) => void;
  /** Stato completo di connect-status dopo ogni lettura. */
  onConnectStatus?: (status: ConnectStatus) => void;
}

type CardNotice = { tone: 'warning' | 'info' | 'success'; text: string } | null;

function errorText(err: unknown, fallback: string): string {
  if (isApiError(err)) {
    if (err.status === 0) return 'Connessione assente o lenta. Riprova.';
    if (err.status === 401) return 'Sessione scaduta: esci e accedi di nuovo.';
    return err.message || fallback;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function StripePayoutsCard({
  refreshKey,
  description,
  autoStart,
  onStatusChange,
  onConnectStatus,
}: StripePayoutsCardProps) {
  const p = useBookingPalette();
  const t = useRevenueT();
  const [status, setStatus] = useState<ConnectStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [notice, setNotice] = useState<CardNotice>(null);
  const [countrySheet, setCountrySheet] = useState(false);
  const [country, setCountry] = useState<string | null>(null);
  const autoStartedRef = useRef(false);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const onConnectStatusRef = useRef(onConnectStatus);
  onConnectStatusRef.current = onConnectStatus;

  const applyStatus = useCallback((next: ConnectStatus) => {
    setStatus(next);
    setError(false);
    setCountry((prev) => {
      if (prev && next.allowedCountries.includes(prev)) return prev;
      return next.country ?? next.defaultCountry;
    });
    onStatusChangeRef.current?.(toLegacyPayoutStatus(next));
    onConnectStatusRef.current?.(next);
  }, []);

  const load = useCallback(
    async (fresh: boolean) => {
      try {
        applyStatus(await getConnectStatus({ fresh }));
      } catch {
        setError(true);
      } finally {
        setLoading(false);
      }
    },
    [applyStatus]
  );

  useEffect(() => {
    void load(typeof refreshKey === 'number' && refreshKey > 0);
  }, [load, refreshKey]);

  const startOnboarding = useCallback(
    async (chosenCountry: string | null) => {
      if (connecting) return;
      setConnecting(true);
      setNotice(null);
      try {
        const { outcome, status: next } = await runPayoutsOnboarding({ country: chosenCountry });
        if (next) applyStatus(next);
        else await load(true);
        if (outcome === 'refresh') {
          setNotice({ tone: 'warning', text: t('payouts.refreshExpired') });
        } else if (outcome === 'success') {
          if (next?.ready || next?.onboardingComplete) {
            Alert.alert(t('payouts.activeTitle'), t('payouts.activeBody'));
          } else {
            setNotice({ tone: 'info', text: t('payouts.submittedBody') });
          }
        }
      } catch (err) {
        const code = payoutsErrorCode(err);
        if (code === 'payout_not_ready' || code === 'STRIPE_ACCOUNT_INVALID') {
          if (code === 'STRIPE_ACCOUNT_INVALID') {
            setNotice({ tone: 'warning', text: errorText(err, t('payouts.startError')) });
          }
          await load(true);
        } else if (isApiError(err) && err.status === 503) {
          // Stripe Connect non attivo / responsabilità da accettare: problema della piattaforma, non dell'utente
          setNotice({ tone: 'warning', text: t('payouts.platformInactive') });
        } else {
          Alert.alert(t('payouts.errorTitle'), errorText(err, t('payouts.startError')));
        }
      } finally {
        setConnecting(false);
      }
    },
    [connecting, applyStatus, load, t]
  );

  const needsApproval = !!status && status.missing.includes('approval') && !status.hasAccount;
  const canStart = !!status && (status.eligible || status.hasAccount) && !needsApproval;
  const needsCountry = !!status && !status.hasAccount && status.allowedCountries.length > 1;
  const connected = !!status && status.hasAccount && (status.onboardingComplete || status.ready);

  const onPressConnect = useCallback(() => {
    if (!status || connecting) return;
    if (needsCountry) {
      setCountrySheet(true);
      return;
    }
    const only = !status.hasAccount ? status.allowedCountries[0] ?? status.defaultCountry : null;
    void startOnboarding(only);
  }, [status, connecting, needsCountry, startOnboarding]);

  const onSelectCountry = useCallback(
    (code: string) => {
      setCountry(code);
      setCountrySheet(false);
      void startOnboarding(code);
    },
    [startOnboarding]
  );

  // Deep link "Pagamenti approvati" (/profile?stripe=setup sul sito): una sola volta, solo se da configurare
  useEffect(() => {
    if (!autoStart || autoStartedRef.current || loading || error || !status || connected || !canStart) return;
    autoStartedRef.current = true;
    onPressConnect();
  }, [autoStart, loading, error, status, connected, canStart, onPressConnect]);

  const renderBody = () => {
    if (loading) return <ActivityIndicator color={theme.colors.primary.blue} style={styles.loader} />;
    if (error || !status) {
      return (
        <View style={styles.actions}>
          <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>{t('payouts.loadError')}</Text>
          <Button
            variant="outline"
            size="sm"
            onPress={() => {
              setLoading(true);
              void load(true);
            }}
            style={styles.btn}
          >
            {t('payouts.retry')}
          </Button>
        </View>
      );
    }
    if (connected) {
      return (
        <View>
          <View style={styles.connectedRow}>
            <Ionicons
              name={status.ready ? 'checkmark-circle' : 'alert-circle'}
              size={20}
              color={status.ready ? theme.colors.success : theme.colors.warning}
            />
            <Text style={[styles.connectedText, { color: p.text }]}>
              {status.ready ? t('payouts.ready') : t('payouts.connected')}
            </Text>
          </View>
          {!status.ready ? (
            // Dati inviati ma Stripe chiede altro (charges/payouts non attivi): "Riprendi"
            // riapre l'onboarding dell'account esistente (niente scelta del paese).
            <PayoutGateNotice
              missing={status.missing}
              approvalStatus={status.approvalStatus}
              title={null}
              {...(!status.missing.includes('approval')
                ? { actionLabel: t('payouts.resume'), onAction: onPressConnect }
                : {})}
            />
          ) : null}
        </View>
      );
    }
    if (!status.eligible && !status.hasAccount) {
      return (
        <Text style={[bookingStyles.cardMeta, styles.actions, { color: p.secondary }]}>
          {status.role === 'creator' ? t('payouts.creatorSoon') : t('payouts.notAvailableHint')}
        </Text>
      );
    }
    if (needsApproval) {
      return <PayoutGateNotice missing={status.missing} approvalStatus={status.approvalStatus} />;
    }
    return (
      <View style={styles.actions}>
        {status.hasAccount ? (
          <Text style={[bookingStyles.cardMeta, { color: theme.colors.warning }]}>{t('payouts.pendingSetup')}</Text>
        ) : null}
        {needsCountry && country ? (
          <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
            {`${t('payouts.countryLabel')}: ${payoutCountryName(t, country)}`}
          </Text>
        ) : null}
        <Button onPress={onPressConnect} loading={connecting} disabled={connecting || !canStart} style={styles.btn}>
          {status.hasAccount ? t('payouts.resume') : t('payouts.connect')}
        </Button>
        <Text style={[styles.hint, { color: p.secondary }]}>{t('payouts.hint')}</Text>
      </View>
    );
  };

  return (
    <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
      <View style={styles.titleRow}>
        <Ionicons name="card-outline" size={20} color={p.text} />
        <Text style={[bookingStyles.cardTitle, { color: p.text }]}>{t('payouts.payoutsTitle')}</Text>
      </View>
      <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>{description || t('payouts.cardDesc')}</Text>
      {notice ? (
        <View style={styles.notice}>
          <Notice tone={notice.tone}>{notice.text}</Notice>
        </View>
      ) : null}
      {renderBody()}
      {status ? (
        <PayoutCountrySheet
          visible={countrySheet}
          countries={status.allowedCountries}
          selected={country}
          onSelect={onSelectCountry}
          onClose={() => setCountrySheet(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  notice: { marginTop: theme.spacing.md },
  loader: { marginTop: theme.spacing.md },
  actions: { marginTop: theme.spacing.md },
  btn: { marginTop: theme.spacing.sm },
  connectedRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginTop: theme.spacing.md },
  connectedText: { ...theme.typography.subheadline, fontWeight: '600' },
  hint: { ...theme.typography.caption1, marginTop: theme.spacing.sm },
});
