/**
 * Edit Structure Screen
 * Modifica dei dati della struttura con gli stessi campi del form del sito
 * (app/dashboard/host/properties/[id]/page.tsx):
 * - nome, descrizione (max 1000), tipo (enum del DB), struttura intera / camere con spazi in comune
 * - indirizzo (via e numero civico), città, provincia / regione, CAP, paese, aeroporto più vicino (IATA)
 * - ospiti, camere, bagni; camere e posti letto (rooms); zone in comune (solo camere in comune)
 * - servizi: properties.amenities contiene le etichette del sito ("WiFi", "Cucina", ...), convertite
 *   con AMENITY_DB_VALUES; i valori senza equivalente nell'app si vedono come "Altri servizi" e si
 *   possono togliere o aggiungere
 * - animali (ammessi + supplemento), pulizie (spese + frequenza), prezzo a notte, struttura attiva
 * - posizione sulla mappa → HostPropertyLocation (POST /api/properties/update-location)
 *
 * Salvataggio: POST /api/properties/update (PropertiesService.updateProperty reinvia anche i campi
 * non modificati perché la route li sovrascrive). Come il sito aggiorna anche location_data
 * (via, civico, città, regione, CAP, paese), così il form web mostra l'indirizzo nuovo.
 * Coordinate: se la struttura non ha ancora un pin si geocodifica l'indirizzo (come il sito);
 * altrimenti restano quelle salvate e si spostano dalla mappa.
 * Non modificabili nell'app (restano i valori salvati): video (upload disattivato anche sul sito,
 * HOST_VIDEO_UPLOAD_ENABLED = false) e documento legale PDF (la route lo scrive solo se inviato).
 * Eliminazione: DELETE /api/properties/delete, con conferma.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  Switch,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';

import { Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { theme } from '../../theme';
import {
  PropertiesService,
  hasValidCoordinates,
  parseStreetAddress,
  propertyDisplayName,
  resolveStructureKind,
  type ProductionProperty,
  type PropertyUpdateChanges,
  type StructureKind,
} from '../../services/properties.service';
import { OnboardingService } from '../../services/onboarding.service';
import {
  AMENITIES_REQUESTED,
  AMENITIES_INTEREST,
  AMENITIES_SECURITY,
  AMENITY_DB_VALUES,
  PROPERTY_TYPE_DB_VALUES,
  amenitiesToDbValues,
  type AmenityKey,
} from '../../constants/propertyOnboarding';
import type { ProfileScreenProps } from '../../types/navigation';
import {
  PropertyTypePicker,
  RoomsEditor,
  SharedZonesPicker,
  StructureKindPicker,
  draftsToRooms,
  parseOptionalAmount,
  roomsAreValid,
  roomsToDrafts,
  useHostFieldColors,
  type RoomDraft,
} from './HostPropertyFields';

function formatCount(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value).replace('.', ',');
}

function StepperRow({
  label,
  value,
  onChange,
  min,
  max,
  textColor,
  secondary,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  textColor: string;
  secondary: string;
}) {
  // Valori con la virgola salvati dal sito (es. 1,5 bagni): restano invariati finché non si toccano,
  // poi il contatore passa all'intero vicino
  const dec = Math.max(min, Number.isInteger(value) ? value - 1 : Math.floor(value));
  const inc = Math.min(max, Number.isInteger(value) ? value + 1 : Math.ceil(value));
  return (
    <View style={styles.stepperRow}>
      <Text style={[styles.stepperLabel, { color: textColor }]}>{label}</Text>
      <View style={styles.stepperControls}>
        <TouchableOpacity
          style={styles.stepperBtn}
          onPress={() => onChange(dec)}
          disabled={value <= min}
          accessibilityLabel={`Diminuisci ${label}`}
        >
          <Ionicons name="remove" size={24} color={secondary} />
        </TouchableOpacity>
        <Text style={[styles.stepperValue, { color: textColor }]}>{formatCount(value)}</Text>
        <TouchableOpacity
          style={styles.stepperBtn}
          onPress={() => onChange(inc)}
          disabled={value >= max}
          accessibilityLabel={`Aumenta ${label}`}
        >
          <Ionicons name="add" size={24} color={secondary} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function AmenityChip({
  label,
  selected,
  onToggle,
  textColor,
  cardBg,
}: {
  label: string;
  selected: boolean;
  onToggle: () => void;
  textColor: string;
  cardBg: string;
}) {
  return (
    <TouchableOpacity
      style={[
        styles.amenityChip,
        {
          backgroundColor: selected ? theme.colors.primary.blue : cardBg,
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? theme.colors.primary.blue : 'transparent',
        },
      ]}
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text style={[styles.amenityChipText, { color: selected ? '#fff' : textColor }]} numberOfLines={2}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const ALL_AMENITIES: AmenityKey[] = [...AMENITIES_REQUESTED, ...AMENITIES_INTEREST, ...AMENITIES_SECURITY];
const DESCRIPTION_MAX = 1000; // PROPERTY_DESCRIPTION_MAX del sito
const CUSTOM_AMENITY_MAX = 60;
const IATA_RE = /^[A-Za-z]{3}$/;

/** Valori DB → chiavi dell'app selezionate (accetta anche le chiavi legacy salvate dall'app). */
function amenityKeysFromDb(values: readonly string[]): AmenityKey[] {
  const lower = new Set(values.map((v) => v.trim().toLowerCase()));
  return ALL_AMENITIES.filter(
    (key) => lower.has(AMENITY_DB_VALUES[key].toLowerCase()) || lower.has(key.toLowerCase())
  );
}

/** Valori DB che non corrispondono a nessuna chiave dell'app (servizi impostati dal sito). */
function unmappedAmenities(values: readonly string[]): string[] {
  const known = new Set<string>();
  ALL_AMENITIES.forEach((key) => {
    known.add(AMENITY_DB_VALUES[key].toLowerCase());
    known.add(key.toLowerCase());
  });
  const seen = new Set<string>();
  return values
    .map((v) => v.trim())
    .filter((v) => {
      const k = v.toLowerCase();
      if (!v || known.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/** Unisce liste di servizi senza doppioni (confronto senza maiuscole). */
function mergeAmenities(...lists: string[][]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  lists.flat().forEach((v) => {
    const k = v.trim().toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(v.trim());
  });
  return out;
}

/**
 * Le strutture create dalle versioni precedenti dell'app hanno address = "via, città, paese":
 * nel campo via si mostra solo la via (come salva il sito).
 */
function stripLocalitySuffix(address: string, city: string, country: string): string {
  let out = address.trim();
  for (const part of [country, city]) {
    const suffix = `, ${part.trim().toLowerCase()}`;
    if (part.trim() && out.toLowerCase().endsWith(suffix)) {
      out = out.slice(0, out.length - suffix.length).trim();
    }
  }
  return out || address.trim();
}

function locationString(loc: Record<string, unknown>, key: string): string {
  const v = loc[key];
  return typeof v === 'string' ? v.trim() : '';
}

type LoadState = 'loading' | 'ready' | 'error';

export default function EditStructureScreen({
  navigation,
  route,
}: ProfileScreenProps<'EditStructure'>) {
  const { propertyId } = route.params;
  const { isDark } = useTheme();
  const { t } = useI18n();
  const fieldColors = useHostFieldColors();
  const [property, setProperty] = useState<ProductionProperty | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [saving, setSaving] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const loadedOnce = useRef(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [propertyType, setPropertyType] = useState<string>('other');
  const [structureKind, setStructureKind] = useState<StructureKind>('entire');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [region, setRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('');
  const [airport, setAirport] = useState('');
  const [maxGuests, setMaxGuests] = useState(1);
  const [bedrooms, setBedrooms] = useState(1);
  const [bathrooms, setBathrooms] = useState(1);
  const [rooms, setRooms] = useState<RoomDraft[]>([]);
  const [sharedZones, setSharedZones] = useState<string[]>([]);
  const [amenities, setAmenities] = useState<AmenityKey[]>([]);
  const [customAmenities, setCustomAmenities] = useState<string[]>([]);
  const [newAmenity, setNewAmenity] = useState('');
  const [petAllowed, setPetAllowed] = useState(false);
  const [petPrice, setPetPrice] = useState('');
  const [cleaningFee, setCleaningFee] = useState('');
  const [cleaningDays, setCleaningDays] = useState('');
  const [price, setPrice] = useState('');
  const [isActive, setIsActive] = useState(true);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';

  const applyProperty = (p: ProductionProperty) => {
    const loc =
      p.location_data && typeof p.location_data === 'object' ? (p.location_data as Record<string, unknown>) : {};
    const cityValue = (p.city ?? '').trim() || locationString(loc, 'city');
    const countryValue = (p.country ?? '').trim() || locationString(loc, 'country');
    let addressValue = (p.address ?? '').trim();
    if (!addressValue && locationString(loc, 'street')) {
      addressValue = [locationString(loc, 'street'), locationString(loc, 'street_number')].filter(Boolean).join(' ');
    }
    const type = String(p.property_type ?? '').trim();

    setProperty(p);
    setHasPin(hasValidCoordinates(p.latitude, p.longitude));
    setName(propertyDisplayName(p));
    setDescription((p.description ?? '').slice(0, DESCRIPTION_MAX));
    setPropertyType((PROPERTY_TYPE_DB_VALUES as readonly string[]).includes(type) ? type : 'other');
    setStructureKind(resolveStructureKind(p));
    setAddress(stripLocalitySuffix(addressValue, cityValue, countryValue));
    setCity(cityValue);
    setRegion(locationString(loc, 'region'));
    setPostalCode(locationString(loc, 'postal_code'));
    setCountry(countryValue);
    setAirport(typeof p.nearest_airport_iata === 'string' ? p.nearest_airport_iata.toUpperCase().slice(0, 3) : '');
    setMaxGuests(p.max_guests || 1);
    setBedrooms(p.bedrooms ?? 1);
    const baths = Number(p.bathrooms);
    setBathrooms(Number.isFinite(baths) && baths >= 0 ? baths : 1);
    setRooms(roomsToDrafts(p.rooms));
    setSharedZones(Array.isArray(p.shared_zones) ? p.shared_zones.filter((z) => typeof z === 'string') : []);
    setAmenities(amenityKeysFromDb(p.amenities ?? []));
    setCustomAmenities(unmappedAmenities(p.amenities ?? []));
    setPetAllowed(p.pet_allowed === true);
    setPetPrice(p.pet_price != null ? String(p.pet_price).replace('.', ',') : '');
    setCleaningFee(p.cleaning_fee != null ? String(p.cleaning_fee).replace('.', ',') : '');
    setCleaningDays(p.cleaning_frequency_days != null ? String(p.cleaning_frequency_days) : '');
    const current = p.price_per_night ?? p.base_price_per_night;
    setPrice(current ? String(current) : '');
    setIsActive(p.is_active !== false);
  };

  const load = useCallback(async () => {
    setLoadState('loading');
    const p = await PropertiesService.getProperty(propertyId);
    if (!p) {
      setLoadState('error');
      return;
    }
    applyProperty(p);
    loadedOnce.current = true;
    setLoadState('ready');
    // applyProperty usa solo setter di stato
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);

  useEffect(() => {
    load();
  }, [load]);

  // Ritorno dalla mappa: aggiorna solo lo stato del pin, senza toccare i campi in modifica
  useFocusEffect(
    useCallback(() => {
      if (!loadedOnce.current) return;
      let cancelled = false;
      PropertiesService.getProperty(propertyId)
        .then((p) => {
          if (!cancelled && p) setHasPin(hasValidCoordinates(p.latitude, p.longitude));
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [propertyId])
  );

  const toggleAmenity = (key: AmenityKey) => {
    setAmenities((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handlePropertyTypeChange = (type: string) => {
    setPropertyType(type);
    // Come il sito: B&B / hotel → camere in comune, appartamento / casa → struttura intera
    if (type === 'b&b' || type === 'hotel') setStructureKind('rooms_shared');
    else if (type === 'apartment' || type === 'house') setStructureKind('entire');
  };

  const addCustomAmenity = () => {
    const value = newAmenity.trim().replace(/\s+/g, ' ');
    if (!value) return;
    const lower = value.toLowerCase();
    // Se corrisponde a un servizio dell'app lo seleziona invece di duplicarlo
    const knownKey = ALL_AMENITIES.find(
      (key) => AMENITY_DB_VALUES[key].toLowerCase() === lower || key.toLowerCase() === lower
    );
    if (knownKey) {
      setAmenities((prev) => (prev.includes(knownKey) ? prev : [...prev, knownKey]));
    } else if (!customAmenities.some((a) => a.toLowerCase() === lower)) {
      setCustomAmenities((prev) => [...prev, value]);
    }
    setNewAmenity('');
  };

  const removeCustomAmenity = (value: string) => {
    setCustomAmenities((prev) => prev.filter((a) => a !== value));
  };

  const handleSave = async () => {
    if (!property?.id) return;
    const priceValue = parseFloat(price.replace(',', '.'));
    if (Number.isNaN(priceValue) || priceValue <= 0) {
      Alert.alert('Errore', 'Inserisci un prezzo a notte valido.');
      return;
    }
    if (name.trim().length < 2 || !address.trim() || !city.trim() || !country.trim()) {
      Alert.alert('Errore', 'Nome, indirizzo, città e paese sono obbligatori.');
      return;
    }
    const airportValue = airport.trim();
    if (airportValue && !IATA_RE.test(airportValue)) {
      Alert.alert('Errore', 'Il codice dell\'aeroporto deve avere 3 lettere (es. FCO) oppure restare vuoto.');
      return;
    }
    if (!roomsAreValid(rooms)) {
      Alert.alert('Errore', 'Dai un nome a ogni camera (o rimuovi quelle che non servono).');
      return;
    }
    const petPriceValue = parseOptionalAmount(petPrice);
    if (petAllowed && petPriceValue === undefined) {
      Alert.alert('Errore', 'Inserisci un supplemento per animale valido (es. 20) oppure lascia il campo vuoto.');
      return;
    }
    const cleaningFeeValue = parseOptionalAmount(cleaningFee);
    if (cleaningFeeValue === undefined) {
      Alert.alert('Errore', 'Inserisci spese di pulizia valide (es. 50) oppure lascia il campo vuoto.');
      return;
    }
    const daysRaw = cleaningDays.trim();
    const daysValue = daysRaw ? Number(daysRaw) : null;
    if (daysValue !== null && (!Number.isInteger(daysValue) || daysValue < 1 || daysValue > 365)) {
      Alert.alert('Errore', 'Indica ogni quanti giorni si fanno le pulizie (numero da 1 a 365) oppure lascia il campo vuoto.');
      return;
    }

    setSaving(true);
    try {
      const streetAddress = address.trim();
      const cityValue = city.trim();
      const countryValue = country.trim();
      const { street, street_number } = parseStreetAddress(streetAddress);

      const changes: PropertyUpdateChanges = {
        name: name.trim(),
        description: description.trim() || null,
        property_type: propertyType,
        structure_kind: structureKind,
        shared_zones: structureKind === 'rooms_shared' ? sharedZones : [],
        rooms: draftsToRooms(rooms),
        address: streetAddress,
        city: cityValue,
        country: countryValue,
        nearest_airport_iata: airportValue ? airportValue.toUpperCase() : null,
        location_data: {
          street,
          street_number: street_number || null,
          city: cityValue,
          region: region.trim() || null,
          postal_code: postalCode.trim() || null,
          country: countryValue,
        },
        price_per_night: priceValue,
        max_guests: maxGuests,
        bedrooms,
        bathrooms,
        amenities: mergeAmenities(customAmenities, amenitiesToDbValues(amenities)),
        is_active: isActive,
        pet_allowed: petAllowed,
        pet_price: petPriceValue ?? null,
        cleaning_fee: cleaningFeeValue,
        cleaning_frequency_days: daysValue,
      };

      // Nessun pin salvato (riletto: potrebbe essere appena stato impostato dalla mappa):
      // coordinate dall'indirizzo, come il sito. Con un pin esistente non si sovrascrive.
      const fresh = await PropertiesService.getProperty(property.id);
      if (!hasValidCoordinates(fresh?.latitude, fresh?.longitude)) {
        const coords =
          (await OnboardingService.geocode(`${streetAddress}, ${cityValue}, ${countryValue}`)) ??
          (await OnboardingService.geocode(`${cityValue}, ${countryValue}`));
        if (coords) {
          changes.latitude = coords.latitude;
          changes.longitude = coords.longitude;
        }
      }

      await PropertiesService.updateProperty(property.id, changes);
      Alert.alert('Salvato', 'Modifiche salvate.');
      navigation.goBack();
    } catch (e) {
      const msg = (e as { message?: unknown })?.message;
      Alert.alert('Errore', typeof msg === 'string' && msg.trim() ? msg : 'Impossibile salvare.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!property?.id) return;
    const id = property.id;
    Alert.alert(
      'Elimina struttura',
      'Sei sicuro? Questa azione non si può annullare. Verranno eliminati anche foto, calendario e dati collegati.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: async () => {
            try {
              await PropertiesService.deleteProperty(id);
              navigation.navigate('Profile');
            } catch (e) {
              const msg = (e as { message?: unknown })?.message;
              Alert.alert('Errore', typeof msg === 'string' && msg.trim() ? msg : 'Impossibile eliminare la struttura.');
            }
          },
        },
      ]
    );
  };

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Indietro">
        <Ionicons name="arrow-back" size={24} color={textColor} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, { color: textColor }]}>Modifica struttura</Text>
      <View style={styles.headerRight} />
    </View>
  );

  if (loadState === 'loading') {
    return (
      <View style={[styles.centered, { backgroundColor: bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  if (loadState === 'error' || !property) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
        {header}
        <View style={styles.centered}>
          <Ionicons name="alert-circle-outline" size={44} color={secondary} />
          <Text style={[styles.notFound, { color: secondary }]}>
            Impossibile caricare la struttura. Controlla la connessione e riprova.
          </Text>
          <Button variant="outline" onPress={load} style={styles.retryBtn}>
            Riprova
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      {header}

      <KeyboardAvoidingView style={styles.scroll} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Informazioni */}
          <Text style={[styles.label, { color: secondary }]}>{t('propertyOnboarding.step2PropertyName')}</Text>
          <TextInput
            style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
            placeholder={t('propertyOnboarding.step2PropertyNamePlaceholder')}
            placeholderTextColor={secondary}
            value={name}
            onChangeText={setName}
            maxLength={120}
          />

          <View style={styles.labelRow}>
            <Text style={[styles.label, { color: secondary }]}>Descrizione</Text>
            <Text style={[styles.counter, { color: secondary }]}>
              {description.length}/{DESCRIPTION_MAX}
            </Text>
          </View>
          <TextInput
            style={[styles.input, styles.inputMultiline, { backgroundColor: cardBg, color: textColor }]}
            placeholder="Descrivi la struttura"
            placeholderTextColor={secondary}
            value={description}
            onChangeText={setDescription}
            maxLength={DESCRIPTION_MAX}
            multiline
          />

          {/* Tipo */}
          <Text style={[styles.sectionTitle, { color: textColor }]}>Tipo di struttura</Text>
          <PropertyTypePicker value={propertyType} onChange={handlePropertyTypeChange} colors={fieldColors} />
          <Text style={[styles.subTitle, { color: textColor }]}>Com'è la struttura?</Text>
          <StructureKindPicker value={structureKind} onChange={setStructureKind} colors={fieldColors} />

          {/* Indirizzo */}
          <Text style={[styles.sectionTitle, { color: textColor }]}>Indirizzo</Text>
          <Text style={[styles.label, { color: secondary }]}>
            {t('propertyOnboarding.step2Address', { defaultValue: 'Indirizzo (via e numero civico)' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
            placeholder={t('propertyOnboarding.step2AddressPlaceholder', { defaultValue: 'Es. Via Roma 10' })}
            placeholderTextColor={secondary}
            value={address}
            onChangeText={setAddress}
            maxLength={200}
          />

          <Text style={[styles.label, { color: secondary }]}>{t('propertyOnboarding.step2City')}</Text>
          <TextInput
            style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
            placeholder={t('propertyOnboarding.step2CityPlaceholder')}
            placeholderTextColor={secondary}
            value={city}
            onChangeText={setCity}
            autoCapitalize="words"
            maxLength={120}
          />

          <View style={styles.twoCols}>
            <View style={styles.colWide}>
              <Text style={[styles.label, { color: secondary }]}>Provincia / Regione</Text>
              <TextInput
                style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
                placeholder="Es. Lazio"
                placeholderTextColor={secondary}
                value={region}
                onChangeText={setRegion}
                autoCapitalize="words"
                maxLength={120}
              />
            </View>
            <View style={styles.colNarrow}>
              <Text style={[styles.label, { color: secondary }]}>CAP</Text>
              <TextInput
                style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
                placeholder="00100"
                placeholderTextColor={secondary}
                value={postalCode}
                onChangeText={setPostalCode}
                autoCapitalize="characters"
                maxLength={12}
              />
            </View>
          </View>

          <Text style={[styles.label, { color: secondary }]}>
            {t('propertyOnboarding.step2CountryName', { defaultValue: 'Paese' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
            placeholder="Italia"
            placeholderTextColor={secondary}
            value={country}
            onChangeText={setCountry}
            autoCapitalize="words"
            maxLength={120}
          />

          <Text style={[styles.label, { color: secondary }]}>Aeroporto più vicino (IATA)</Text>
          <TextInput
            style={[styles.input, styles.iataInput, { backgroundColor: cardBg, color: textColor }]}
            placeholder="Es. FCO, MXP, CTA"
            placeholderTextColor={secondary}
            value={airport}
            onChangeText={(v) => setAirport(v.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase())}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={3}
          />
          <Text style={[styles.hint, { color: secondary, marginTop: 6 }]}>
            Codice di 3 lettere: serve ai creator KOL&BED per trovare voli diretti verso la tua struttura.
          </Text>

          <TouchableOpacity
            style={[styles.linkRow, { backgroundColor: cardBg }]}
            onPress={() => navigation.navigate('HostPropertyLocation', { propertyId: property.id })}
            accessibilityRole="button"
          >
            <Ionicons name="map-outline" size={22} color={theme.colors.primary.blue} />
            <View style={styles.linkRowText}>
              <Text style={[styles.linkRowTitle, { color: theme.colors.primary.blue }]}>Posizione sulla mappa</Text>
              <Text style={[styles.hint, { color: secondary, marginBottom: 0 }]}>
                {hasPin ? 'Pin impostato: toccalo per spostarlo.' : 'Pin non ancora impostato.'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={secondary} />
          </TouchableOpacity>

          {/* Capienza */}
          <Text style={[styles.sectionTitle, { color: textColor }]}>Capienza</Text>
          <StepperRow
            label={t('propertyOnboarding.guests')}
            value={maxGuests}
            onChange={setMaxGuests}
            min={1}
            max={30}
            textColor={textColor}
            secondary={secondary}
          />
          <StepperRow
            label={t('propertyOnboarding.bedrooms')}
            value={bedrooms}
            onChange={setBedrooms}
            min={0}
            max={20}
            textColor={textColor}
            secondary={secondary}
          />
          <StepperRow
            label={t('propertyOnboarding.bathrooms')}
            value={bathrooms}
            onChange={setBathrooms}
            min={0}
            max={20}
            textColor={textColor}
            secondary={secondary}
          />

          {/* Camere e posti letto */}
          <Text style={[styles.sectionTitle, { color: textColor }]}>Camere e posti letto</Text>
          <Text style={[styles.hint, { color: secondary }]}>
            Aggiungi le camere con il numero di posti letto. Utile per ville, hotel o B&B.
          </Text>
          <RoomsEditor rooms={rooms} onChange={setRooms} colors={fieldColors} />

          {structureKind === 'rooms_shared' && (
            <>
              <Text style={[styles.sectionTitle, { color: textColor }]}>Zone in comune</Text>
              <Text style={[styles.hint, { color: secondary }]}>
                Indica le aree in comune con altri ospiti o camere.
              </Text>
              <SharedZonesPicker value={sharedZones} onChange={setSharedZones} colors={fieldColors} />
            </>
          )}

          {/* Servizi */}
          <Text style={[styles.sectionTitle, { color: textColor }]}>Servizi</Text>
          <View style={styles.amenityGrid}>
            {ALL_AMENITIES.map((key) => (
              <AmenityChip
                key={key}
                label={t(`amenity.${key}`)}
                selected={amenities.includes(key)}
                onToggle={() => toggleAmenity(key)}
                textColor={textColor}
                cardBg={cardBg}
              />
            ))}
          </View>
          <Text style={[styles.subTitle, { color: textColor }]}>Altri servizi</Text>
          {customAmenities.length > 0 ? (
            <View style={styles.amenityGrid}>
              {customAmenities.map((value) => (
                <TouchableOpacity
                  key={value}
                  style={[styles.customChip, { backgroundColor: theme.colors.primary.blue }]}
                  onPress={() => removeCustomAmenity(value)}
                  accessibilityRole="button"
                  accessibilityLabel={`Rimuovi ${value}`}
                >
                  <Text style={styles.customChipText} numberOfLines={1}>
                    {value}
                  </Text>
                  <Ionicons name="close-circle" size={16} color="#fff" />
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <Text style={[styles.hint, { color: secondary }]}>Nessun altro servizio.</Text>
          )}
          <View style={styles.addAmenityRow}>
            <TextInput
              style={[styles.input, styles.addAmenityInput, { backgroundColor: cardBg, color: textColor }]}
              placeholder="Aggiungi servizio (es. Riscaldamento)"
              placeholderTextColor={secondary}
              value={newAmenity}
              onChangeText={setNewAmenity}
              onSubmitEditing={addCustomAmenity}
              returnKeyType="done"
              maxLength={CUSTOM_AMENITY_MAX}
            />
            <TouchableOpacity
              style={[styles.addAmenityBtn, !newAmenity.trim() && styles.disabled]}
              onPress={addCustomAmenity}
              disabled={!newAmenity.trim()}
              accessibilityLabel="Aggiungi servizio"
            >
              <Ionicons name="add" size={24} color="#fff" />
            </TouchableOpacity>
          </View>

          {/* Animali */}
          <Text style={[styles.sectionTitle, { color: textColor }]}>Animali domestici</Text>
          <View style={[styles.switchRow, styles.switchRowTight, { backgroundColor: cardBg }]}>
            <Ionicons name="paw-outline" size={20} color={theme.colors.primary.blue} />
            <Text style={[styles.switchLabel, styles.switchText, { color: textColor }]}>Animali ammessi</Text>
            <Switch value={petAllowed} onValueChange={setPetAllowed} />
          </View>
          {petAllowed && (
            <>
              <Text style={[styles.label, { color: secondary }]}>Supplemento per animale (€, facoltativo)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
                placeholder="Es. 20"
                placeholderTextColor={secondary}
                value={petPrice}
                onChangeText={(v) => setPetPrice(v.replace(/[^0-9,.]/g, ''))}
                keyboardType="decimal-pad"
              />
            </>
          )}

          {/* Pulizie */}
          <Text style={[styles.sectionTitle, { color: textColor }]}>Pulizie</Text>
          <View style={styles.twoCols}>
            <View style={styles.colHalf}>
              <Text style={[styles.label, { color: secondary }]}>Spese di pulizia (€)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
                placeholder="Es. 50"
                placeholderTextColor={secondary}
                value={cleaningFee}
                onChangeText={(v) => setCleaningFee(v.replace(/[^0-9,.]/g, ''))}
                keyboardType="decimal-pad"
              />
            </View>
            <View style={styles.colHalf}>
              <Text style={[styles.label, { color: secondary }]}>Ogni quanti giorni</Text>
              <TextInput
                style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
                placeholder="Es. 7"
                placeholderTextColor={secondary}
                value={cleaningDays}
                onChangeText={(v) => setCleaningDays(v.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                maxLength={3}
              />
            </View>
          </View>

          {/* Prezzo */}
          <Text style={[styles.sectionTitle, { color: textColor }]}>Prezzo</Text>
          <Text style={[styles.label, { color: secondary }]}>Prezzo a notte (€)</Text>
          <TextInput
            style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
            placeholder="Es. 120"
            placeholderTextColor={secondary}
            value={price}
            onChangeText={(v) => setPrice(v.replace(/[^0-9,.]/g, ''))}
            keyboardType="decimal-pad"
          />

          <View style={[styles.switchRow, { backgroundColor: cardBg }]}>
            <View style={styles.switchText}>
              <Text style={[styles.switchLabel, { color: textColor }]}>Struttura attiva</Text>
              <Text style={[styles.hint, { color: secondary }]}>
                Se disattivata non è visibile a viaggiatori e creator.
              </Text>
            </View>
            <Switch value={isActive} onValueChange={setIsActive} />
          </View>

          <Text style={[styles.hint, { color: secondary, marginTop: 16 }]}>
            Foto, calendario e prezzi per data si gestiscono dalla schermata della struttura.
          </Text>

          <Button onPress={handleSave} disabled={saving} style={styles.saveBtn}>
            {saving ? <ActivityIndicator size="small" color="#fff" /> : t('common.save')}
          </Button>

          <TouchableOpacity style={styles.deleteBtn} onPress={handleDelete} disabled={saving}>
            <Ionicons name="trash-outline" size={22} color={theme.colors.error} />
            <Text style={[styles.deleteBtnText, { color: theme.colors.error }]}>Elimina struttura</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing.xl },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.3)',
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700' },
  headerRight: { width: 24 },
  scroll: { flex: 1 },
  scrollContent: { padding: theme.spacing.screenPadding, paddingBottom: 40 },
  label: { ...theme.typography.caption1, marginBottom: 6, marginTop: 12 },
  labelRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  counter: { ...theme.typography.caption1, marginBottom: 6 },
  input: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...theme.typography.body,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  iataInput: { letterSpacing: 4, fontWeight: '600' },
  sectionTitle: { ...theme.typography.headline, fontWeight: '600', marginTop: 28, marginBottom: 12 },
  subTitle: { ...theme.typography.subheadline, fontWeight: '600', marginTop: 16, marginBottom: 10 },
  twoCols: { flexDirection: 'row', gap: 12 },
  colWide: { flex: 2 },
  colNarrow: { flex: 1 },
  colHalf: { flex: 1 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 10,
    marginTop: 16,
  },
  linkRowText: { flex: 1 },
  linkRowTitle: { ...theme.typography.subheadline, fontWeight: '600', marginBottom: 2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, padding: 14, marginTop: 20, gap: 12 },
  switchRowTight: { marginTop: 0 },
  switchText: { flex: 1 },
  switchLabel: { ...theme.typography.body, fontWeight: '600' },
  hint: { ...theme.typography.caption1, marginBottom: 8 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  stepperLabel: { ...theme.typography.body },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepperBtn: { padding: 4 },
  stepperValue: { ...theme.typography.title2, fontWeight: '700', minWidth: 32, textAlign: 'center' },
  amenityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  amenityChip: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10 },
  amenityChipText: { ...theme.typography.caption1 },
  customChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    maxWidth: '100%',
  },
  customChipText: { ...theme.typography.caption1, color: '#fff', fontWeight: '600', flexShrink: 1 },
  addAmenityRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  addAmenityInput: { flex: 1 },
  addAmenityBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: theme.colors.primary.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.5 },
  saveBtn: { marginTop: 24 },
  retryBtn: { marginTop: 16 },
  deleteBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 32, paddingVertical: 16 },
  deleteBtnText: { ...theme.typography.headline, fontWeight: '600' },
  notFound: { ...theme.typography.body, textAlign: 'center', marginTop: 12 },
});
