/**
 * Card "Pagamenti" della dashboard jolly (porting di components/stripe-connect-card.tsx del sito).
 * - Stato: GET /api/profile/me (stripe_account_id, stripe_onboarding_complete).
 * - "Configura pagamenti": POST /api/stripe/create-connect-account → pagina di onboarding di Stripe
 *   (sito di terze parti) nel browser in-app; alla chiusura POST /api/stripe/check-onboarding
 *   riverifica lo stato con Stripe. Nessun acquisto in-app: è l'incasso dei pagamenti dei clienti.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';

import { Button } from '../../../components/ui';
import { theme } from '../../../theme';
import { isApiError } from '../../../services/api';
import { JollyServicesService, jollyErrorMessage, type PayoutStatus } from '../../../services/jollyServices.service';
import { Notice, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

const TEXTS = {
  title: 'Pagamenti',
  desc: 'Collega un account Stripe per ricevere i pagamenti delle prenotazioni dei tuoi servizi.',
  connected: 'Account di pagamento collegato',
  pendingSetup: 'Configurazione Stripe da completare',
  connect: 'Configura pagamenti',
  resume: 'Completa la configurazione',
  hint: 'Si apre la pagina sicura di Stripe: al termine chiudila per tornare all\'app.',
  loadError: 'Stato dei pagamenti non disponibile.',
  retry: 'Riprova',
  platformInactive: 'I pagamenti non sono ancora attivi sulla piattaforma: riprova più tardi.',
};

export function JollyPayoutsCard({ refreshKey }: { refreshKey?: number }) {
  const p = useBookingPalette();
  const [status, setStatus] = useState<PayoutStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [platformNotice, setPlatformNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await JollyServicesService.getPayoutStatus());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const connect = async () => {
    if (connecting) return;
    setConnecting(true);
    setPlatformNotice(null);
    try {
      const url = await JollyServicesService.createPayoutOnboardingLink();
      await WebBrowser.openBrowserAsync(url, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      });
      // Browser chiuso: riverifica con Stripe e aggiorna lo stato
      try {
        const complete = await JollyServicesService.checkPayoutOnboarding();
        if (complete) Alert.alert('Pagamenti attivi', 'Il tuo account Stripe è collegato: puoi ricevere i pagamenti.');
      } catch {
        // la verifica può essere ripetuta tirando giù la dashboard
      }
      await load();
    } catch (err) {
      if (isApiError(err) && err.status === 503) {
        // Stripe Connect non attivo / responsabilità da accettare: problema della piattaforma, non del jolly
        setPlatformNotice(TEXTS.platformInactive);
      } else {
        Alert.alert('Errore', jollyErrorMessage(err, 'Impossibile avviare la configurazione dei pagamenti.'));
      }
    } finally {
      setConnecting(false);
    }
  };

  const connected = !!status?.hasAccount && !!status?.onboardingComplete;

  return (
    <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
      <View style={styles.titleRow}>
        <Ionicons name="card-outline" size={20} color={p.text} />
        <Text style={[bookingStyles.cardTitle, { color: p.text }]}>{TEXTS.title}</Text>
      </View>
      <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>{TEXTS.desc}</Text>
      {platformNotice ? (
        <View style={styles.notice}>
          <Notice tone="warning">{platformNotice}</Notice>
        </View>
      ) : null}
      {loading ? (
        <ActivityIndicator color={theme.colors.primary.blue} style={styles.loader} />
      ) : error ? (
        <View style={styles.actions}>
          <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>{TEXTS.loadError}</Text>
          <Button
            variant="outline"
            size="sm"
            onPress={() => {
              setLoading(true);
              void load();
            }}
            style={styles.btn}
          >
            {TEXTS.retry}
          </Button>
        </View>
      ) : connected ? (
        <View style={styles.connectedRow}>
          <Ionicons name="checkmark-circle" size={20} color={theme.colors.success} />
          <Text style={[styles.connectedText, { color: p.text }]}>{TEXTS.connected}</Text>
        </View>
      ) : (
        <View style={styles.actions}>
          {status?.hasAccount ? (
            <Text style={[bookingStyles.cardMeta, { color: theme.colors.warning }]}>{TEXTS.pendingSetup}</Text>
          ) : null}
          <Button onPress={() => void connect()} loading={connecting} disabled={connecting} style={styles.btn}>
            {status?.hasAccount ? TEXTS.resume : TEXTS.connect}
          </Button>
          <Text style={[styles.hint, { color: p.secondary }]}>{TEXTS.hint}</Text>
        </View>
      )}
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
