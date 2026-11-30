/**
 * Booking Request Screen
 * Prenotazione di una struttura: date dal calendario (notti chiuse dall'host bloccate),
 * ospiti (≤ max_guests), preventivo dai prezzi per data, accettazione dei termini.
 *
 * Come il sito (app/properties/[id]/page.tsx):
 * - host con booking_type 'request' → "Richiedi prenotazione": messaggio con booking_request_data
 *   (POST /api/messages) + email (POST /api/booking/notify-request). L'host accetta/rifiuta.
 * - altrimenti → "Paga e prenota": POST /api/booking/guest-checkout (terms_accepted, terms_version)
 *   e pagamento su Stripe Checkout nel browser di sistema (soggiorno fisico: consentito da App Store 3.1.1).
 *   Chiuso il browser si collega la prenotazione all'account (POST /api/booking/link-guest).
 * - struttura propria, host nascosto o struttura non attiva → prenotazione non disponibile.
 * Il totale effettivo lo ricalcola sempre il server.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';

import { Button } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { PropertiesService, propertyDisplayName, type ProductionProperty } from '../../services/properties.service';
import {
  BookingsService,
  BOOKING_LEGAL_URLS,
  bookingErrorMessage,
  computeStayQuote,
  countNights,
  formatDateIt,
  formatEuro,
  todayIso,
  type BookingHost,
  type DailyPriceItem,
} from '../../services/bookings.service';
import { isApiError } from '../../services/api';
import type { ExploreScreenProps } from '../../types/navigation';
import { BookingCalendar, calendarMaxDate } from './BookingCalendar';
import { Notice, ScreenHeader, bookingStyles, useBookingPalette } from './bookingUi';

type SubmitPhase = 'idle' | 'sending' | 'checkout' | 'linking';

export default function BookingRequestScreen({ navigation, route }: ExploreScreenProps<'BookingRequest'>) {
  const { propertyId } = route.params;
  const { user } = useAuth();
  const p = useBookingPalette();

  const minDate = useMemo(() => todayIso(), []);
  const maxDate = useMemo(() => calendarMaxDate(minDate), [minDate]);

  const [property, setProperty] = useState<ProductionProperty | null>(null);
  const [host, setHost] = useState<BookingHost | null>(null);
  const [pricingByDate, setPricingByDate] = useState<Record<string, DailyPriceItem>>({});
  const [pricingAvailable, setPricingAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [checkIn, setCheckIn] = useState<string | null>(null);
  const [checkOut, setCheckOut] = useState<string | null>(null);
  const [guests, setGuests] = useState(1);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [phase, setPhase] = useState<SubmitPhase>('idle');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const prop = await PropertiesService.getProperty(propertyId);
      if (!prop) {
        setLoadError('Struttura non trovata o non più disponibile.');
        return;
      }
      setProperty(prop);
      const [hostRes, pricingRes] = await Promise.allSettled([
        prop.owner_id ? BookingsService.getBookingHost(prop.owner_id) : Promise.resolve(null),
        BookingsService.getDailyPricing(propertyId, minDate, maxDate),
      ]);
      if (hostRes.status === 'fulfilled') setHost(hostRes.value);
      else console.warn('[booking] host non caricato:', (hostRes.reason as Error)?.message);
      if (pricingRes.status === 'fulfilled') {
        const map: Record<string, DailyPriceItem> = {};
        pricingRes.value.forEach((item) => {
          map[item.date] = item;
        });
        setPricingByDate(map);
        setPricingAvailable(true);
      } else {
        console.warn('[booking] prezzi per data non caricati:', (pricingRes.reason as Error)?.message);
        setPricingAvailable(false);
      }
    } catch (err) {
      setLoadError(bookingErrorMessage(err, 'Impossibile caricare la struttura.'));
    } finally {
      setLoading(false);
    }
  }, [propertyId, minDate, maxDate]);

  useEffect(() => {
    load();
  }, [load]);

  const maxGuests = Math.max(1, Number(property?.max_guests) || 4);
  useEffect(() => {
    setGuests((g) => Math.min(Math.max(1, g), maxGuests));
  }, [maxGuests]);

  const basePrice = Number(property?.price_per_night ?? property?.base_price_per_night) || 0;
  const nights = checkIn && checkOut ? countNights(checkIn, checkOut) : 0;
  const quote = useMemo(
    () => (checkIn && checkOut ? computeStayQuote(checkIn, checkOut, basePrice, pricingByDate) : null),
    [checkIn, checkOut, basePrice, pricingByDate]
  );
  const totalEur = quote ? quote.totalCents / 100 : 0;
  const bookingType = host?.booking_type ?? 'immediate';
  const propertyName = propertyDisplayName(property) || 'Struttura';

  /** Motivo per cui la struttura non è prenotabile dall'utente (null = prenotabile). */
  const unavailableReason = useMemo(() => {
    if (!property) return null;
    if (!user?.id) return 'Accedi per prenotare questa struttura.';
    if (property.owner_id && property.owner_id === user.id) return 'Non puoi prenotare la tua struttura.';
    if (!property.owner_id) return 'Impossibile trovare il proprietario della struttura.';
    if (property.is_active === false) return 'La struttura al momento non accetta prenotazioni.';
    if (host?.profile_hidden) return 'Questa struttura è solo informativa: la prenotazione non è disponibile.';
    if (basePrice <= 0 && !Object.values(pricingByDate).some((d) => (d.price_cents ?? 0) > 0)) {
      return 'Prezzo non disponibile: contatta l\'host per prenotare.';
    }
    return null;
  }, [property, user?.id, host?.profile_hidden, basePrice, pricingByDate]);

  const busy = phase !== 'idle';
  // Date e termini si verificano al tocco (handleSubmit) per mostrare il motivo all'utente
  const canSubmit = !unavailableReason && !busy;

  const goToMyBookings = () => {
    navigation.goBack();
    navigation.getParent()?.navigate('ProfileTab', { screen: 'MyBookings', initial: false });
  };

  const openLegal = (url: string) => {
    WebBrowser.openBrowserAsync(url).catch(() =>
      Alert.alert('Errore', 'Impossibile aprire la pagina. Riprova più tardi.')
    );
  };

  const sendRequest = async () => {
    if (!property?.owner_id || !checkIn || !checkOut) return;
    setPhase('sending');
    try {
      await BookingsService.sendBookingRequest({
        ownerId: property.owner_id,
        propertyId: property.id,
        propertyName,
        checkIn,
        checkOut,
        guests,
        totalPrice: totalEur,
      });
      Alert.alert(
        'Richiesta inviata',
        'L\'host riceverà la tua richiesta e ti risponderà nei messaggi. Se la accetta, riceverai il link per completare il pagamento.',
        [
          { text: 'Le mie prenotazioni', onPress: goToMyBookings },
          { text: 'OK', onPress: () => navigation.goBack() },
        ]
      );
    } catch (err) {
      Alert.alert('Errore', bookingErrorMessage(err, 'Impossibile inviare la richiesta di prenotazione.'));
    } finally {
      setPhase('idle');
    }
  };

  const payAndBook = async () => {
    if (!property || !checkIn || !checkOut) return;
    setPhase('checkout');
    let url: string;
    try {
      url = await BookingsService.createCheckout({ propertyId: property.id, checkIn, checkOut, guests });
    } catch (err) {
      setPhase('idle');
      const message = bookingErrorMessage(err, 'Impossibile avviare il pagamento.');
      // Host senza pagamenti attivi (400): come sul sito per gli utenti registrati, si può inviare una richiesta
      if (isApiError(err) && err.status === 400 && property.owner_id) {
        Alert.alert('Pagamento non disponibile', `${message}\n\nPuoi inviare invece una richiesta di prenotazione all'host.`, [
          { text: 'Annulla', style: 'cancel' },
          { text: 'Invia richiesta', onPress: () => void sendRequest() },
        ]);
      } else {
        Alert.alert('Errore', message);
      }
      return;
    }

    try {
      await WebBrowser.openBrowserAsync(url, {
        dismissButtonStyle: 'close',
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
      });
    } catch {
      setPhase('idle');
      Alert.alert('Errore', 'Impossibile aprire la pagina di pagamento. Riprova.');
      return;
    }

    // Browser chiuso: collega il pagamento all'account e mostra le prenotazioni
    setPhase('linking');
    const linked = await BookingsService.linkGuestBookings();
    setPhase('idle');
    if (linked > 0) {
      Alert.alert('Prenotazione confermata', 'Il pagamento è andato a buon fine. Trovi la prenotazione in "Le mie prenotazioni".', [
        { text: 'Vedi prenotazione', onPress: goToMyBookings },
      ]);
    } else {
      Alert.alert(
        'Pagamento completato?',
        'Se hai pagato, riceverai una email di conferma e la prenotazione comparirà in "Le mie prenotazioni" (se nel pagamento hai usato l\'email del tuo account). Puoi aggiornare la lista trascinandola verso il basso.',
        [
          { text: 'Chiudi', style: 'cancel' },
          { text: 'Le mie prenotazioni', onPress: goToMyBookings },
        ]
      );
    }
  };

  const handleSubmit = () => {
    if (!checkIn || !checkOut || nights <= 0) {
      setHint('Seleziona le date di check-in e check-out.');
      return;
    }
    if (totalEur <= 0) {
      setHint('Prezzo non disponibile per le date scelte: contatta l\'host.');
      return;
    }
    if (!termsAccepted) {
      setHint('Devi accettare Termini e condizioni e Politica di cancellazione per procedere.');
      return;
    }
    if (bookingType === 'request') void sendRequest();
    else void payAndBook();
  };

  if (loading) {
    return (
      <View style={[bookingStyles.centered, { backgroundColor: p.bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  if (loadError || !property) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <ScreenHeader title="Prenota" onBack={() => navigation.goBack()} />
        <View style={bookingStyles.centered}>
          <Ionicons name="alert-circle-outline" size={44} color={p.secondary} />
          <Text style={[bookingStyles.errorText, { color: p.text }]}>{loadError || 'Struttura non trovata.'}</Text>
          <Button variant="outline" onPress={load} style={styles.retryBtn}>
            Riprova
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  const cover = (property.images ?? [])[0];
  const avgPerNight = quote && nights > 0 ? totalEur / nights : basePrice;
  const ctaLabel = bookingType === 'request' ? 'Richiedi prenotazione' : 'Paga e prenota';
  const phaseLabel =
    phase === 'sending'
      ? 'Invio della richiesta…'
      : phase === 'checkout'
      ? 'Apertura del pagamento…'
      : phase === 'linking'
      ? 'Verifica della prenotazione…'
      : null;

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Prenota" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={bookingStyles.scroll} keyboardShouldPersistTaps="handled">
        {/* Struttura */}
        <View style={[bookingStyles.card, bookingStyles.cardRow, { backgroundColor: p.card }]}>
          {cover ? (
            <Image source={{ uri: cover }} style={bookingStyles.thumb} />
          ) : (
            <View style={[bookingStyles.thumb, bookingStyles.thumbPlaceholder]}>
              <Ionicons name="home-outline" size={24} color={p.secondary} />
            </View>
          )}
          <View style={bookingStyles.cardBody}>
            <Text style={[bookingStyles.cardTitle, { color: p.text }]} numberOfLines={2}>
              {propertyName}
            </Text>
            {property.city ? (
              <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
                {property.city}
                {property.country ? `, ${property.country}` : ''}
              </Text>
            ) : null}
            {basePrice > 0 ? (
              <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>da {formatEuro(basePrice)} / notte</Text>
            ) : null}
          </View>
        </View>

        {unavailableReason ? (
          <Notice icon="lock-closed-outline" tone="warning">
            {unavailableReason}
          </Notice>
        ) : null}

        {/* Date */}
        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <Text style={[styles.blockTitle, { color: p.text }]}>Date del soggiorno</Text>
          <View style={styles.datesRow}>
            <View style={[styles.dateBox, { borderColor: p.border }]}>
              <Text style={[styles.dateLabel, { color: p.secondary }]}>Check-in</Text>
              <Text style={[styles.dateValue, { color: p.text }]}>{checkIn ? formatDateIt(checkIn) : '—'}</Text>
            </View>
            <View style={[styles.dateBox, { borderColor: p.border }]}>
              <Text style={[styles.dateLabel, { color: p.secondary }]}>Check-out</Text>
              <Text style={[styles.dateValue, { color: p.text }]}>{checkOut ? formatDateIt(checkOut) : '—'}</Text>
            </View>
          </View>
          <Text style={[styles.calendarHelp, { color: p.secondary }]}>
            {!checkIn ? 'Tocca il giorno di arrivo.' : !checkOut ? 'Ora tocca il giorno di partenza.' : `${nights} ${nights === 1 ? 'notte' : 'notti'}`}
          </Text>
          <BookingCalendar
            minDate={minDate}
            maxDate={maxDate}
            pricingByDate={pricingByDate}
            basePriceEur={basePrice}
            checkIn={checkIn}
            checkOut={checkOut}
            onChange={(ci, co) => {
              setCheckIn(ci);
              setCheckOut(co);
            }}
            onHint={setHint}
          />
          {checkIn ? (
            <TouchableOpacity
              onPress={() => {
                setCheckIn(null);
                setCheckOut(null);
                setHint(null);
              }}
              style={styles.clearBtn}
            >
              <Text style={bookingStyles.linkText}>Cancella date</Text>
            </TouchableOpacity>
          ) : null}
          {!pricingAvailable ? (
            <Text style={[styles.smallNote, { color: p.secondary }]}>
              Calendario dell'host non disponibile: le date chiuse potrebbero non essere indicate e il prezzo è stimato con la tariffa base.
            </Text>
          ) : null}
        </View>

        {/* Ospiti */}
        <View style={[bookingStyles.card, styles.guestsCard, { backgroundColor: p.card }]}>
          <View>
            <Text style={[styles.blockTitle, { color: p.text, marginBottom: 0 }]}>Ospiti</Text>
            <Text style={[styles.smallNote, { color: p.secondary, marginTop: 2 }]}>Massimo {maxGuests}</Text>
          </View>
          <View style={styles.stepper}>
            <TouchableOpacity
              onPress={() => setGuests((g) => Math.max(1, g - 1))}
              disabled={guests <= 1}
              style={[styles.stepBtn, { borderColor: p.border }, guests <= 1 && styles.stepDisabled]}
              accessibilityLabel="Meno ospiti"
            >
              <Ionicons name="remove" size={20} color={p.text} />
            </TouchableOpacity>
            <Text style={[styles.stepValue, { color: p.text }]}>{guests}</Text>
            <TouchableOpacity
              onPress={() => setGuests((g) => Math.min(maxGuests, g + 1))}
              disabled={guests >= maxGuests}
              style={[styles.stepBtn, { borderColor: p.border }, guests >= maxGuests && styles.stepDisabled]}
              accessibilityLabel="Più ospiti"
            >
              <Ionicons name="add" size={20} color={p.text} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Preventivo */}
        {quote && nights > 0 ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <Text style={[styles.blockTitle, { color: p.text }]}>Riepilogo prezzo</Text>
            <View style={styles.priceRow}>
              <Text style={[styles.priceLabel, { color: p.text }]}>
                {formatEuro(avgPerNight)} × {nights} {nights === 1 ? 'notte' : 'notti'}
              </Text>
              <Text style={[styles.priceLabel, { color: p.text }]}>{formatEuro(totalEur)}</Text>
            </View>
            {quote.hasOverrides ? (
              <Text style={[styles.smallNote, { color: p.secondary }]}>
                Include i prezzi speciali impostati dall'host per alcune notti (media per notte).
              </Text>
            ) : null}
            <View style={[styles.divider, { backgroundColor: p.border }]} />
            <View style={styles.priceRow}>
              <Text style={[styles.totalLabel, { color: p.text }]}>Totale</Text>
              <Text style={[styles.totalLabel, { color: p.text }]}>{formatEuro(totalEur)}</Text>
            </View>
          </View>
        ) : null}

        {/* Termini */}
        <TouchableOpacity
          style={styles.termsRow}
          onPress={() => {
            setTermsAccepted((v) => !v);
            setHint(null);
          }}
          activeOpacity={0.7}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: termsAccepted }}
        >
          <Ionicons
            name={termsAccepted ? 'checkbox' : 'square-outline'}
            size={24}
            color={termsAccepted ? theme.colors.primary.blue : p.secondary}
          />
          <Text style={[styles.termsText, { color: p.text }]}>
            Accetto i{' '}
            <Text style={bookingStyles.linkText} onPress={() => openLegal(BOOKING_LEGAL_URLS.terms)}>
              Termini e condizioni
            </Text>{' '}
            e la{' '}
            <Text style={bookingStyles.linkText} onPress={() => openLegal(BOOKING_LEGAL_URLS.cancellation)}>
              Politica di cancellazione
            </Text>
            .
          </Text>
        </TouchableOpacity>

        {hint ? (
          <Notice icon="alert-circle-outline" tone="warning">
            {hint}
          </Notice>
        ) : null}

        <Button onPress={handleSubmit} disabled={!canSubmit} loading={busy} size="lg" style={styles.cta}>
          {ctaLabel}
        </Button>
        {phaseLabel ? <Text style={[styles.ctaNote, { color: p.secondary }]}>{phaseLabel}</Text> : null}
        <Text style={[styles.ctaNote, { color: p.secondary }]}>
          {bookingType === 'request'
            ? 'Nessun addebito ora: l\'host deve prima accettare la richiesta. Il totale finale viene confermato dal server.'
            : 'Il pagamento avviene in modo sicuro su Stripe, nel browser. Il totale finale viene calcolato dal server.'}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  retryBtn: { marginTop: theme.spacing.lg },
  blockTitle: { ...theme.typography.headline, marginBottom: theme.spacing.md },
  datesRow: { flexDirection: 'row', gap: theme.spacing.sm },
  dateBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
  },
  dateLabel: { ...theme.typography.caption1 },
  dateValue: { ...theme.typography.headline, marginTop: 2 },
  calendarHelp: { ...theme.typography.footnote, marginVertical: theme.spacing.md },
  clearBtn: { alignSelf: 'flex-start', marginTop: theme.spacing.md },
  smallNote: { ...theme.typography.caption1, marginTop: theme.spacing.sm },
  guestsCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDisabled: { opacity: 0.35 },
  stepValue: { ...theme.typography.headline, minWidth: 24, textAlign: 'center' },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  priceLabel: { ...theme.typography.subheadline },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: theme.spacing.sm },
  totalLabel: { ...theme.typography.headline, fontWeight: '700' },
  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm, marginVertical: theme.spacing.md },
  termsText: { ...theme.typography.subheadline, flex: 1 },
  cta: { marginTop: theme.spacing.sm },
  ctaNote: { ...theme.typography.caption1, textAlign: 'center', marginTop: theme.spacing.sm },
});
