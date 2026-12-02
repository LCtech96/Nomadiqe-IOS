/**
 * Posizione della struttura sulla mappa (ProfileStack 'HostPropertyLocation', params { propertyId }).
 * Versione nativa del dialog "Riposiziona sulla mappa" del form del sito:
 * - pin trascinabile, oppure tocco sulla mappa per spostarlo
 * - "Cerca" geocodifica l'indirizzo scritto (GET /api/geocode/autocomplete via OnboardingService.geocode)
 * - "Salva posizione" → POST /api/properties/update-location (solo proprietario: aggiorna latitude,
 *   longitude e le coordinate in location_data)
 * Posizione iniziale: coordinate salvate, altrimenti l'indirizzo geocodificato, altrimenti l'Italia.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import MapView, { Marker } from 'react-native-maps';

import { Button } from '../../components/ui';
import { theme } from '../../theme';
import {
  PropertiesService,
  hasValidCoordinates,
  propertyDisplayName,
} from '../../services/properties.service';
import { OnboardingService } from '../../services/onboarding.service';
import type { ProfileScreenProps } from '../../types/navigation';
import { ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

interface LatLng {
  latitude: number;
  longitude: number;
}

/** Centro dell'Italia, vista ampia (nessuna posizione nota) */
const ITALY_REGION = { latitude: 41.9, longitude: 12.5, latitudeDelta: 8, longitudeDelta: 8 };
const CLOSE_DELTA = 0.01;

type LoadState = 'loading' | 'ready' | 'error';

function errorMessage(e: unknown, fallback: string): string {
  const msg = (e as { message?: unknown })?.message;
  return typeof msg === 'string' && msg.trim() ? msg.trim() : fallback;
}

export default function HostPropertyLocationScreen({ navigation, route }: ProfileScreenProps<'HostPropertyLocation'>) {
  const { propertyId } = route.params;
  const p = useBookingPalette();
  const mapRef = useRef<MapView | null>(null);

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [initialRegion, setInitialRegion] = useState(ITALY_REGION);
  const [savedPin, setSavedPin] = useState<LatLng | null>(null);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadState('loading');
    const property = await PropertiesService.getProperty(propertyId);
    if (!property) {
      setLoadState('error');
      return;
    }
    const fullAddress = [property.address, property.city, property.country]
      .map((s) => String(s ?? '').trim())
      .filter(Boolean)
      .join(', ');
    setName(propertyDisplayName(property));
    setQuery(fullAddress);

    if (hasValidCoordinates(property.latitude, property.longitude)) {
      const coords = { latitude: Number(property.latitude), longitude: Number(property.longitude) };
      setSavedPin(coords);
      setPin(coords);
      setInitialRegion({ ...coords, latitudeDelta: CLOSE_DELTA, longitudeDelta: CLOSE_DELTA });
    } else {
      setSavedPin(null);
      // Nessun pin salvato: proposta dall'indirizzo (da confermare con "Salva posizione")
      const coords = fullAddress ? await OnboardingService.geocode(fullAddress) : null;
      if (coords) {
        setPin(coords);
        setInitialRegion({ ...coords, latitudeDelta: CLOSE_DELTA, longitudeDelta: CLOSE_DELTA });
      } else {
        setPin(null);
        setInitialRegion(ITALY_REGION);
      }
    }
    setLoadState('ready');
  }, [propertyId]);

  useEffect(() => {
    load();
  }, [load]);

  const moveTo = (coords: LatLng) => {
    setPin(coords);
    mapRef.current?.animateToRegion({ ...coords, latitudeDelta: CLOSE_DELTA, longitudeDelta: CLOSE_DELTA }, 350);
  };

  const handleSearch = async () => {
    const q = query.trim();
    if (q.length < 3) {
      Alert.alert('Indirizzo mancante', 'Scrivi via, numero civico e città da cercare.');
      return;
    }
    Keyboard.dismiss();
    setSearching(true);
    try {
      const coords = await OnboardingService.geocode(q);
      if (!coords) {
        Alert.alert('Indirizzo non trovato', 'Prova a scriverlo in un altro modo, oppure tocca la mappa per posizionare il pin.');
        return;
      }
      moveTo(coords);
    } finally {
      setSearching(false);
    }
  };

  const handleSave = async () => {
    if (!pin) return;
    setSaving(true);
    try {
      await PropertiesService.updatePropertyLocation(propertyId, pin.latitude, pin.longitude);
      setSavedPin(pin);
      Alert.alert('Posizione aggiornata', 'La struttura ora appare in questo punto della mappa.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (e) {
      Alert.alert('Errore', errorMessage(e, 'Impossibile salvare la posizione.'));
    } finally {
      setSaving(false);
    }
  };

  if (loadState !== 'ready') {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <ScreenHeader title="Posizione sulla mappa" onBack={() => navigation.goBack()} />
        <View style={bookingStyles.centered}>
          {loadState === 'loading' ? (
            <ActivityIndicator size="large" color={theme.colors.primary.blue} />
          ) : (
            <>
              <Ionicons name="alert-circle-outline" size={44} color={p.secondary} />
              <Text style={[bookingStyles.errorText, { color: p.text }]}>
                Impossibile caricare la struttura. Controlla la connessione e riprova.
              </Text>
              <Button variant="outline" onPress={load} style={styles.retry}>
                Riprova
              </Button>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const changed =
    !!pin && (!savedPin || pin.latitude !== savedPin.latitude || pin.longitude !== savedPin.longitude);

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={name || 'Posizione sulla mappa'} onBack={() => navigation.goBack()} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.mapWrap}>
          <MapView
            ref={mapRef}
            style={StyleSheet.absoluteFill}
            initialRegion={initialRegion}
            onPress={(e) => setPin(e.nativeEvent.coordinate)}
            showsUserLocation={false}
            toolbarEnabled={false}
          >
            {pin ? (
              <Marker
                coordinate={pin}
                draggable
                onDragEnd={(e) => setPin(e.nativeEvent.coordinate)}
                pinColor={theme.colors.primary.blue}
              />
            ) : null}
          </MapView>
          {!pin ? (
            <View style={styles.mapHint} pointerEvents="none">
              <Ionicons name="location-outline" size={16} color="#fff" />
              <Text style={styles.mapHintText}>Tocca la mappa per posizionare la struttura</Text>
            </View>
          ) : null}
        </View>

        <View style={[styles.panel, { backgroundColor: p.bg, borderTopColor: p.border }]}>
          <View style={styles.searchRow}>
            <TextInput
              style={[styles.searchInput, { backgroundColor: p.card, color: p.text }]}
              value={query}
              onChangeText={setQuery}
              placeholder="Via, numero civico, città"
              placeholderTextColor={p.secondary}
              returnKeyType="search"
              onSubmitEditing={handleSearch}
              autoCorrect={false}
              accessibilityLabel="Indirizzo da cercare"
            />
            <TouchableOpacity
              style={[styles.searchBtn, searching && styles.disabled]}
              onPress={handleSearch}
              disabled={searching}
              accessibilityLabel="Cerca indirizzo"
            >
              {searching ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="search-outline" size={20} color="#fff" />
              )}
            </TouchableOpacity>
          </View>
          <Text style={[styles.hint, { color: p.secondary }]}>
            {pin
              ? `Pin: ${pin.latitude.toFixed(5)}, ${pin.longitude.toFixed(5)} · trascinalo o tocca la mappa per spostarlo.`
              : 'Cerca l\'indirizzo o tocca la mappa.'}
          </Text>
          <Button onPress={handleSave} disabled={!pin || !changed || saving} loading={saving} style={styles.saveBtn}>
            {savedPin && !changed ? 'Posizione salvata' : 'Salva posizione'}
          </Button>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  retry: { marginTop: theme.spacing.lg },
  mapWrap: { flex: 1, overflow: 'hidden' },
  mapHint: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  mapHintText: { ...theme.typography.caption1, color: '#fff', fontWeight: '600' },
  panel: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: {
    flex: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...theme.typography.subheadline,
  },
  searchBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: theme.colors.primary.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.5 },
  hint: { ...theme.typography.caption1, marginTop: 8 },
  saveBtn: { marginTop: 12 },
});
