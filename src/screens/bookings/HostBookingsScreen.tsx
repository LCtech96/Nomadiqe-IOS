/**
 * Host Bookings Screen (host)
 * Come /dashboard/host/booking-requests del sito:
 * - "Richieste in attesa": GET /api/messages?view=booking-requests, con Accetta / Rifiuta
 *   (POST /api/bookings/accept | /api/bookings/reject).
 *   Accetta con Stripe Connect attivo → il sito invia all'ospite il link di pagamento;
 *   senza Stripe → IBAN facoltativo nel messaggio di conferma (la prenotazione viene creata subito)
 *   e la card "Pagamenti" (Stripe Connect) per collegare l'account direttamente nell'app.
 *   Rifiuta → motivo facoltativo (inviato via email all'ospite).
 * - "Prenotazioni": righe di `bookings` delle strutture dell'host (RLS proprietario).
 * - "Richieste gestite": ultime 20 accettate/rifiutate.
 * P3 (inserimento minimo coordinato, SPEC §5.6): "Accetta" apre HostAcceptSheet (carta o bonifico,
 * IBAN obbligatorio per il bonifico, avviso pagamenti non attivi); HostDuesCard in cima
 * (commissioni da saldare → AccountHostDues); stato con pagamento (stayStatusInfo).
 */

import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';

import { Button } from '../../components/ui';
import { StripePayoutsCard } from '../../components/payments/StripePayoutsCard';
import { HostAcceptSheet } from '../../components/bookings/HostAcceptSheet';
import { HostDuesCard } from '../../components/bookings/HostDuesCard';
import { formatEuroCents, useRevenueI18n } from '../../i18n/revenue';
import { stayStatusInfo } from './stayUi';
import { useAuth } from '../../contexts/AuthContext';
import type { PayoutStatus } from '../../services/jollyServices.service';
import { theme } from '../../theme';
import {
  BookingsService,
  bookingErrorMessage,
  bookingGuestTotalCents,
  countNights,
  formatDateIt,
  requestGuestTotalCents,
  todayIso,
  type Booking,
  type BookingRequestMessage,
} from '../../services/bookings.service';
import type { ProfileScreenProps } from '../../types/navigation';
import {
  EmptyState,
  Notice,
  ScreenHeader,
  SectionTitle,
  StatusPill,
  bookingStatusInfo,
  bookingStyles,
  requestStatusInfo,
  useBookingPalette,
} from './bookingUi';

type PromptState = { kind: 'iban' | 'reject'; request: BookingRequestMessage } | null;

function senderName(r: BookingRequestMessage): string {
  return r.sender?.full_name || r.sender?.username || 'Ospite';
}

export default function HostBookingsScreen({ navigation }: ProfileScreenProps<'HostBookings'>) {
  const { user, profile, refreshProfile } = useAuth();
  const p = useBookingPalette();
  const [requests, setRequests] = useState<BookingRequestMessage[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requestsError, setRequestsError] = useState(false);
  const [bookingsError, setBookingsError] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<PromptState>(null);
  const [promptText, setPromptText] = useState('');
  const loadedOnce = useRef(false);
  const { locale, t } = useRevenueI18n();
  const [acceptFor, setAcceptFor] = useState<BookingRequestMessage | null>(null);
  const [duesKey, setDuesKey] = useState(0);

  // Stripe Connect pronto (stesso controllo del sito; /api/profile/me restituisce anche stripe_account_id)
  const stripeAccountId = String((profile as { stripe_account_id?: string | null } | null)?.stripe_account_id ?? '');
  const stripeReady = stripeAccountId.startsWith('acct_') && profile?.stripe_onboarding_complete === true;
  // Card pagamenti: ricaricata con il pull-to-refresh; a configurazione completata si aggiorna il profilo
  // (stripeReady → "Accetta e invia link" e niente avviso)
  const [payoutsKey, setPayoutsKey] = useState(0);
  const onPayoutStatus = useCallback(
    (s: PayoutStatus) => {
      if (s.hasAccount && s.onboardingComplete && !stripeReady) refreshProfile().catch(() => {});
    },
    [stripeReady, refreshProfile]
  );

  const load = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    const [reqRes, bookRes] = await Promise.allSettled([
      BookingsService.getReceivedRequests(),
      BookingsService.getHostBookings(user.id),
    ]);
    if (reqRes.status === 'fulfilled') {
      setRequests(reqRes.value);
      setRequestsError(false);
    } else {
      console.warn('[host-bookings] richieste non caricate:', (reqRes.reason as Error)?.message);
      setRequestsError(true);
    }
    if (bookRes.status === 'fulfilled') {
      setBookings(bookRes.value);
      setBookingsError(false);
    } else {
      console.warn('[host-bookings] prenotazioni non caricate:', (bookRes.reason as Error)?.message);
      setBookingsError(true);
    }
    loadedOnce.current = true;
    setLoading(false);
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    if (!stripeReady) setPayoutsKey((k) => k + 1);
    setDuesKey((k) => k + 1);
    await load();
    setRefreshing(false);
  };

  const doAccept = async (r: BookingRequestMessage, iban?: string) => {
    setProcessingId(r.id);
    try {
      const { paymentFlow } = await BookingsService.acceptRequest(r.id, iban);
      Alert.alert(
        'Richiesta accettata',
        paymentFlow === 'stripe'
          ? 'L\'ospite ha ricevuto il link per pagare. La prenotazione sarà confermata dopo il pagamento.'
          : 'La prenotazione è confermata. L\'ospite ha ricevuto i dettagli per il pagamento.'
      );
      setPrompt(null);
      setPromptText('');
      await load();
    } catch (err) {
      Alert.alert('Errore', bookingErrorMessage(err, 'Impossibile accettare la richiesta.'));
    } finally {
      setProcessingId(null);
    }
  };

  const doReject = async (r: BookingRequestMessage, reason?: string) => {
    setProcessingId(r.id);
    try {
      await BookingsService.rejectRequest(r.id, reason);
      Alert.alert('Richiesta rifiutata', 'L\'ospite è stato avvisato.');
      setPrompt(null);
      setPromptText('');
      await load();
    } catch (err) {
      Alert.alert('Errore', bookingErrorMessage(err, 'Impossibile rifiutare la richiesta.'));
    } finally {
      setProcessingId(null);
    }
  };

  // P3: metodo (carta / bonifico), IBAN e avviso pagamenti nel foglio dedicato
  const handleAccept = (r: BookingRequestMessage) => {
    setAcceptFor(r);
  };

  const handleReject = (r: BookingRequestMessage) => {
    setPromptText('');
    setPrompt({ kind: 'reject', request: r });
  };

  const confirmPrompt = () => {
    if (!prompt) return;
    const text = promptText.trim();
    if (prompt.kind === 'iban') void doAccept(prompt.request, text || undefined);
    else void doReject(prompt.request, text || undefined);
  };

  const openConversation = (r: BookingRequestMessage) => {
    if (!r.sender_id) return;
    navigation.navigate('Conversation', { recipientId: r.sender_id, recipientName: senderName(r) });
  };

  if (loading && !loadedOnce.current) {
    return (
      <View style={[bookingStyles.centered, { backgroundColor: p.bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  const today = todayIso();
  const pending = requests.filter((r) => r.status === 'pending');
  const handled = requests.filter((r) => r.status !== 'pending').slice(0, 20);
  const upcoming = bookings.filter((b) => b.check_out >= today);
  const past = bookings.filter((b) => b.check_out < today).slice(0, 30);

  const renderBooking = (b: Booking) => {
    const status = b.payment_status !== null ? stayStatusInfo(b, t) : bookingStatusInfo(b.status, b.check_out < today);
    const guestName = b.traveler?.full_name || b.traveler?.username || 'Ospite';
    const nights = countNights(b.check_in, b.check_out);
    return (
      <TouchableOpacity
        key={b.id}
        style={[bookingStyles.card, { backgroundColor: p.card }]}
        onPress={() => navigation.navigate('BookingDetail', { bookingId: b.id })}
        activeOpacity={0.75}
      >
        <View style={bookingStyles.cardTopRow}>
          <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={1}>
            {b.property?.name || 'Struttura'}
          </Text>
          <StatusPill label={status.label} tone={status.tone} />
        </View>
        <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
          {guestName} · {b.guests} {b.guests === 1 ? 'ospite' : 'ospiti'}
        </Text>
        <Text style={[bookingStyles.cardMeta, { color: p.secondary }]} numberOfLines={1}>
          {formatDateIt(b.check_in)} → {formatDateIt(b.check_out)} · {nights} {nights === 1 ? 'notte' : 'notti'} ·{' '}
          {formatEuroCents(bookingGuestTotalCents(b), locale)}
        </Text>
      </TouchableOpacity>
    );
  };

  const nothing =
    !requestsError && !bookingsError && pending.length === 0 && handled.length === 0 && bookings.length === 0;

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Prenotazioni ricevute" onBack={() => navigation.goBack()} />
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />}
      >
        <HostDuesCard refreshKey={duesKey} onOpen={() => navigation.navigate('AccountHostDues')} />

        {!stripeReady ? (
          <>
            <Notice icon="card-outline" tone="warning">
              Pagamenti online non attivi: puoi accettare le richieste con bonifico indicando il tuo IBAN (l'ospite
              paga a te direttamente). Configura i pagamenti qui sotto per incassare online con carta.
            </Notice>
            {/* Stessa card della dashboard host del sito (Stripe Connect), direttamente nell'app */}
            <StripePayoutsCard
              refreshKey={payoutsKey}
              description="Collega un account Stripe: accettando una richiesta l'ospite riceverà il link per pagare online."
              onStatusChange={onPayoutStatus}
            />
          </>
        ) : null}

        {requestsError ? (
          <Notice icon="cloud-offline-outline" tone="error">
            Impossibile caricare le richieste. Trascina verso il basso per riprovare.
          </Notice>
        ) : null}

        {pending.length > 0 ? (
          <>
            <SectionTitle>Richieste in attesa ({pending.length})</SectionTitle>
            {pending.map((r) => {
              const busy = processingId === r.id;
              const nights = r.data.nights ?? countNights(r.data.check_in, r.data.check_out);
              return (
                <View key={r.id} style={[bookingStyles.card, { backgroundColor: p.card }]}>
                  <Text style={[bookingStyles.cardTitle, { color: p.text }]} numberOfLines={1}>
                    {r.data.property_name || 'Struttura'}
                  </Text>
                  <TouchableOpacity onPress={() => openConversation(r)} disabled={!r.sender_id}>
                    <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>
                      Da <Text style={styles.strong}>{senderName(r)}</Text> · {formatDateIt(r.created_at.slice(0, 10))}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.detailsGrid}>
                    <Detail label="Check-in" value={formatDateIt(r.data.check_in)} />
                    <Detail label="Check-out" value={formatDateIt(r.data.check_out)} />
                    <Detail label="Ospiti" value={String(r.data.guests)} />
                    <Detail
                      label={`Totale (${nights} ${nights === 1 ? 'notte' : 'notti'})`}
                      value={formatEuroCents(requestGuestTotalCents(r.data), locale)}
                    />
                  </View>
                  <View style={bookingStyles.actionsRow}>
                    <Button
                      size="sm"
                      onPress={() => handleAccept(r)}
                      disabled={busy || !!processingId}
                      loading={busy}
                      style={bookingStyles.flex1}
                    >
                      Accetta
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => handleReject(r)}
                      disabled={busy || !!processingId}
                      style={bookingStyles.flex1}
                    >
                      Rifiuta
                    </Button>
                  </View>
                </View>
              );
            })}
          </>
        ) : null}

        {bookingsError ? (
          <Notice icon="cloud-offline-outline" tone="error">
            Impossibile caricare le prenotazioni. Trascina verso il basso per riprovare.
          </Notice>
        ) : null}

        {upcoming.length > 0 ? (
          <>
            <SectionTitle>Prossime prenotazioni</SectionTitle>
            {upcoming.map(renderBooking)}
          </>
        ) : null}

        {past.length > 0 ? (
          <>
            <SectionTitle>Prenotazioni passate</SectionTitle>
            {past.map(renderBooking)}
          </>
        ) : null}

        {handled.length > 0 ? (
          <>
            <SectionTitle>Richieste gestite</SectionTitle>
            {handled.map((r) => {
              const status = requestStatusInfo(r.status);
              return (
                <View key={r.id} style={[bookingStyles.card, styles.handledCard, { backgroundColor: p.card }]}>
                  <View style={bookingStyles.flex1}>
                    <Text style={[styles.handledTitle, { color: p.text }]} numberOfLines={1}>
                      {r.data.property_name || 'Struttura'}
                    </Text>
                    <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
                      {senderName(r)} · {formatDateIt(r.data.check_in)} → {formatDateIt(r.data.check_out)}
                    </Text>
                  </View>
                  <StatusPill label={status.label} tone={status.tone} />
                </View>
              );
            })}
          </>
        ) : null}

        {nothing ? (
          <EmptyState
            icon="file-tray-outline"
            text="Nessuna richiesta di prenotazione"
            hint="Quando un viaggiatore prenota o chiede di prenotare una tua struttura, la trovi qui."
          />
        ) : null}
      </ScrollView>

      {/* IBAN (accetta senza Stripe) / motivo del rifiuto */}
      <Modal visible={!!prompt} transparent animationType="fade" onRequestClose={() => setPrompt(null)}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.modalBox, { backgroundColor: p.isDark ? theme.colors.dark.secondaryBackground : '#fff' }]}>
            <Text style={[styles.modalTitle, { color: p.text }]}>
              {prompt?.kind === 'iban' ? 'Accetta la richiesta' : 'Rifiuta la richiesta'}
            </Text>
            <Text style={[styles.modalText, { color: p.secondary }]}>
              {prompt?.kind === 'iban'
                ? 'Facoltativo: indica l\'IBAN per il bonifico. Lo riceverà l\'ospite nel messaggio di conferma.'
                : 'Facoltativo: spiega all\'ospite il motivo (gli arriverà via email).'}
            </Text>
            <TextInput
              value={promptText}
              onChangeText={(v) => setPromptText(prompt?.kind === 'reject' ? v.slice(0, 500) : v.slice(0, 64))}
              placeholder={prompt?.kind === 'iban' ? 'IT60 X054 2811 1010 0000 0123 456' : 'Es. date non disponibili'}
              placeholderTextColor={p.secondary}
              autoCapitalize={prompt?.kind === 'iban' ? 'characters' : 'sentences'}
              autoCorrect={prompt?.kind !== 'iban'}
              multiline={prompt?.kind === 'reject'}
              style={[
                styles.modalInput,
                prompt?.kind === 'reject' && styles.modalInputMultiline,
                { color: p.text, borderColor: p.border },
              ]}
            />
            <View style={bookingStyles.actionsRow}>
              <Button variant="outline" size="sm" onPress={() => setPrompt(null)} disabled={!!processingId} style={bookingStyles.flex1}>
                Annulla
              </Button>
              <Button
                size="sm"
                variant={prompt?.kind === 'reject' ? 'destructive' : 'primary'}
                onPress={confirmPrompt}
                loading={!!processingId}
                disabled={!!processingId}
                style={bookingStyles.flex1}
              >
                {prompt?.kind === 'iban' ? 'Conferma' : 'Rifiuta'}
              </Button>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* P3: accettazione con scelta del metodo (carta / bonifico) */}
      <HostAcceptSheet
        visible={!!acceptFor}
        request={acceptFor}
        guestName={acceptFor ? senderName(acceptFor) : null}
        onClose={() => setAcceptFor(null)}
        onDone={() => {
          setAcceptFor(null);
          void load();
        }}
        onOpenPayouts={() => {
          setAcceptFor(null);
          navigation.navigate('AccountPayouts');
        }}
      />
    </SafeAreaView>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  const p = useBookingPalette();
  return (
    <View style={styles.detail}>
      <Text style={[styles.detailLabel, { color: p.secondary }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: p.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: '700' },
  detailsGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: theme.spacing.md },
  detail: { width: '50%', marginBottom: theme.spacing.sm },
  detailLabel: { ...theme.typography.caption1 },
  detailValue: { ...theme.typography.subheadline, fontWeight: '600', marginTop: 2 },
  handledCard: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, paddingVertical: theme.spacing.md },
  handledTitle: { ...theme.typography.subheadline, fontWeight: '600' },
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
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    ...theme.typography.body,
  },
  modalInputMultiline: { minHeight: 80, textAlignVertical: 'top' },
});
