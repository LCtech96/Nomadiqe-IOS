/**
 * Jolly Dashboard Screen (sola lettura)
 * - "Richieste di servizio": GET /api/service-requests/mine (richieste ricevute dal jolly, con stato).
 * - "Prenotazioni servizi" e "Collaborazioni": GET /api/jolly/inbox. La route usa requireFeatureApi
 *   senza Bearer: finché non accetta il login dell'app risponde 401 e la sezione rimanda al sito.
 * La gestione dei servizi (creazione, modifica, prezzi) resta sul sito: pulsante che apre la dashboard web.
 */

import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, ActivityIndicator, Linking, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';

import { Button } from '../../components/ui';
import { theme } from '../../theme';
import {
  BookingsService,
  formatDateIt,
  formatEuro,
  type JollyInboxResult,
  type ServiceRequest,
} from '../../services/bookings.service';
import type { ProfileScreenProps } from '../../types/navigation';
import {
  EmptyState,
  Notice,
  ScreenHeader,
  SectionTitle,
  StatusPill,
  bookingStyles,
  genericStatusInfo,
  useBookingPalette,
} from '../bookings/bookingUi';

const DIRECTION_LABELS: Record<string, string> = {
  h2j: 'Host → te',
  j2h: 'Tu → host',
  c2j: 'Creator → te',
  j2c: 'Tu → creator',
  j2j: 'Tra jolly',
};

export default function JollyDashboardScreen({ navigation }: ProfileScreenProps<'JollyDashboard'>) {
  const p = useBookingPalette();
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [requestsError, setRequestsError] = useState(false);
  const [inbox, setInbox] = useState<JollyInboxResult | null>(null);
  const [inboxError, setInboxError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const loadedOnce = useRef(false);

  const load = useCallback(async () => {
    const [reqRes, inboxRes] = await Promise.allSettled([
      BookingsService.getMyServiceRequests(),
      BookingsService.getJollyInbox(),
    ]);
    if (reqRes.status === 'fulfilled') {
      setRequests(reqRes.value);
      setRequestsError(false);
    } else {
      console.warn('[jolly-dashboard] richieste non caricate:', (reqRes.reason as Error)?.message);
      setRequestsError(true);
    }
    if (inboxRes.status === 'fulfilled') {
      setInbox(inboxRes.value);
      setInboxError(false);
    } else {
      console.warn('[jolly-dashboard] inbox non caricata:', (inboxRes.reason as Error)?.message);
      setInboxError(true);
    }
    loadedOnce.current = true;
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const openWebsite = () => {
    Linking.openURL(BookingsService.jollyWebsiteUrl()).catch(() =>
      Alert.alert('Errore', 'Impossibile aprire il sito. Riprova più tardi.')
    );
  };

  if (loading && !loadedOnce.current) {
    return (
      <View style={[bookingStyles.centered, { backgroundColor: p.bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  const ok = inbox?.status === 'ok' ? inbox.inbox : null;
  const pendingRequests = requests.filter((r) => r.status === 'pending').length;

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Dashboard jolly" onBack={() => navigation.goBack()} />
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />}
      >
        {/* Riepilogo */}
        <View style={styles.statsRow}>
          <Stat label="Richieste" value={requests.length} />
          <Stat label="In attesa" value={pendingRequests} />
          {ok ? <Stat label="Prenotazioni" value={ok.stats.bookings_total} /> : null}
          {ok ? <Stat label="Collaborazioni" value={ok.stats.collaborations_total} /> : null}
        </View>

        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <Text style={[styles.manageTitle, { color: p.text }]}>Gestisci i tuoi servizi</Text>
          <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>
            Creazione e modifica dei servizi, prezzi, disponibilità e risposte alle richieste si fanno dalla dashboard del sito.
          </Text>
          <Button variant="outline" onPress={openWebsite} style={styles.manageBtn}>
            Apri la dashboard sul sito
          </Button>
        </View>

        {/* Richieste di servizio */}
        <SectionTitle>Richieste di servizio</SectionTitle>
        {requestsError ? (
          <Notice icon="cloud-offline-outline" tone="error">
            Impossibile caricare le richieste. Trascina verso il basso per riprovare.
          </Notice>
        ) : requests.length === 0 ? (
          <EmptyState icon="file-tray-outline" text="Nessuna richiesta ricevuta" hint="Le richieste degli host per i tuoi servizi compariranno qui." />
        ) : (
          requests.slice(0, 50).map((r) => {
            const status = genericStatusInfo(r.status);
            const hostName = r.host?.full_name || r.host?.username || 'Host';
            return (
              <View key={r.id} style={[bookingStyles.card, { backgroundColor: p.card }]}>
                <View style={bookingStyles.cardTopRow}>
                  <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={1}>
                    {hostName}
                  </Text>
                  <StatusPill label={status.label} tone={status.tone} />
                </View>
                {r.description ? (
                  <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={3}>
                    {r.description}
                  </Text>
                ) : null}
                <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
                  {r.requested_date ? `Data: ${formatDateIt(r.requested_date)}` : `Ricevuta il ${formatDateIt(r.created_at.slice(0, 10))}`}
                  {r.price != null ? ` · ${formatEuro(r.price)}` : ''}
                </Text>
              </View>
            );
          })
        )}

        {/* Prenotazioni servizi + collaborazioni (inbox) */}
        <SectionTitle>Prenotazioni dei servizi</SectionTitle>
        {inboxError ? (
          <Notice icon="cloud-offline-outline" tone="error">
            Impossibile caricare le prenotazioni. Trascina verso il basso per riprovare.
          </Notice>
        ) : inbox?.status === 'unavailable' ? (
          <Notice icon="globe-outline" tone="info">
            {inbox.message}
          </Notice>
        ) : ok && ok.bookings.length === 0 ? (
          <EmptyState icon="calendar-outline" text="Nessuna prenotazione" hint="Le prenotazioni pagate e le richieste dei viaggiatori compariranno qui." />
        ) : ok ? (
          ok.bookings.slice(0, 50).map((b) => {
            const status = genericStatusInfo(b.payment_status === 'paid' ? 'paid' : b.status);
            const date = b.requested_start_date ? formatDateIt(b.requested_start_date) : formatDateIt(b.created_at.slice(0, 10));
            return (
              <View key={`b-${b.id}`} style={[bookingStyles.card, { backgroundColor: p.card }]}>
                <View style={bookingStyles.cardTopRow}>
                  <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={1}>
                    {b.service_label || 'Servizio'}
                  </Text>
                  <StatusPill label={status.label} tone={status.tone} />
                </View>
                <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
                  {b.customer_name} · {date}
                </Text>
                {b.amount != null ? (
                  <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>{formatEuro(b.amount)}</Text>
                ) : null}
              </View>
            );
          })
        ) : null}

        {ok ? (
          <>
            <SectionTitle>Collaborazioni</SectionTitle>
            {ok.collaborations.length === 0 ? (
              <EmptyState icon="people-outline" text="Nessuna collaborazione" />
            ) : (
              ok.collaborations.slice(0, 50).map((c) => {
                const status = genericStatusInfo(c.status);
                const direction = c.direction ? DIRECTION_LABELS[c.direction] : null;
                return (
                  <View key={`c-${c.id}`} style={[bookingStyles.card, { backgroundColor: p.card }]}>
                    <View style={bookingStyles.cardTopRow}>
                      <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={1}>
                        {c.counterpart_name}
                      </Text>
                      <StatusPill label={status.label} tone={status.tone} />
                    </View>
                    <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={2}>
                      {[direction, c.goal, formatDateIt(c.created_at.slice(0, 10))].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                );
              })
            )}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  const p = useBookingPalette();
  return (
    <View style={[styles.stat, { backgroundColor: p.card }]}>
      <Text style={[styles.statValue, { color: p.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: p.secondary }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginBottom: theme.spacing.md },
  stat: {
    flexGrow: 1,
    flexBasis: '22%',
    borderRadius: theme.borderRadius.xl,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.sm,
    alignItems: 'center',
  },
  statValue: { ...theme.typography.title2, fontWeight: '700' },
  statLabel: { ...theme.typography.caption1, marginTop: 2 },
  manageTitle: { ...theme.typography.headline },
  manageBtn: { marginTop: theme.spacing.md },
});
