/**
 * New Property Onboarding Screen
 * Wizard per aggiungere una struttura (host già registrato).
 *
 * Passi (STEP_SEQUENCE): tipo struttura → info base (nome, descrizione, indirizzo, capienza)
 * → servizi → camere e posti letto (struttura intera / camere in comune, zone in comune, camere,
 * animali) → foto → prezzo. I dati restano in memoria (PropertyOnboardingContext + stato locale)
 * e la struttura viene creata UNA sola volta alla fine con POST /api/properties/create
 * (PropertiesService.createProperty: solo ruolo host; il sito può richiedere l'accesso
 * dashboard), con gli stessi campi del form del sito (app/dashboard/host/properties/new):
 * address = via e civico, location_data { street, street_number, city, country, coordinate },
 * structure_kind, shared_zones, rooms, pet_allowed, pet_price.
 * Le foto vanno su Cloudinary tramite il sito (/api/upload/cloudinary) e con foto il server mette
 * la struttura in approvazione admin.
 * Prezzi diversi per singole date o per il weekend si impostano poi dal calendario della struttura
 * (HostPricingCalendar). Modalità di collaborazione, "chi ospitare" e programma KOL&BED non sono
 * campi della struttura (non esistono né nel database né sul sito): non fanno parte del wizard.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  TextInput,
  Image,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import { Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useI18n } from '../../contexts/I18nContext';
import { usePropertyOnboarding, PropertyOnboardingProvider } from '../../contexts/PropertyOnboardingContext';
import { theme } from '../../theme';
import {
  PropertiesService,
  parseStreetAddress,
  type StructureKind,
} from '../../services/properties.service';
import { OnboardingService } from '../../services/onboarding.service';
import {
  STRUCTURE_TYPES,
  AMENITIES_REQUESTED,
  AMENITIES_INTEREST,
  AMENITIES_SECURITY,
  amenitiesToDbValues,
  structureTypeToApiPropertyType,
  type AmenityKey,
} from '../../constants/propertyOnboarding';
import type { ProfileScreenProps } from '../../types/navigation';
import {
  RoomsEditor,
  SharedZonesPicker,
  StructureKindPicker,
  draftsToRooms,
  parseOptionalAmount,
  roomsAreValid,
  useHostFieldColors,
  type RoomDraft,
} from './HostPropertyFields';

/**
 * Passi raggiungibili, in ordine (il contesto accetta i numeri 1–8): 1 tipo, 2 info base,
 * 3 servizi, 5 camere e posti letto, 4 foto, 7 prezzo.
 */
const STEP_SEQUENCE = [1, 2, 3, 5, 4, 7] as const;

const DESCRIPTION_MAX = 1000; // PROPERTY_DESCRIPTION_MAX del sito

/** Tipi dell'app che sono camere con spazi in comune (default del passo camere). */
const ROOMS_SHARED_TYPES = new Set<string>(['bnb', 'hotel', 'pensione', 'ryokan', 'riad', 'minsu', 'kezhan']);

// Map structure type to icon name (Ionicons)
const STRUCTURE_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  casa: 'home',
  appartamento: 'business',
  fienile: 'storefront',
  bnb: 'cafe',
  barca: 'boat',
  baita: 'home-outline',
  camper_roulotte: 'car',
  casa_particular: 'home',
  castello: 'business',
  grotta: 'ellipse',
  container: 'cube',
  casa_cicladica: 'square',
  dammuso: 'home',
  cupola: 'ellipse',
  casa_organica: 'leaf',
  fattoria: 'leaf',
  pensione: 'business',
  hotel: 'business',
  casa_galleggiante: 'water',
  kezhan: 'business',
  minsu: 'business',
  riad: 'business',
  ryokan: 'business',
  capanna: 'home',
  tenda: 'bonfire',
  minicasa: 'home',
  torre: 'cellular',
  casa_sull_albero: 'leaf',
  trullo: 'home',
  mulino: 'snow',
  iurta: 'ellipse',
};

function NewPropertyOnboardingScreenInner({
  navigation,
}: ProfileScreenProps<'NewPropertyOnboarding'>) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const { t } = useI18n();
  const fieldColors = useHostFieldColors();
  const { state, setStep, setStructureType, setPropertyTitle, setAddress, setLocation, setBasicInfo, toggleAmenity, setImages, setCoverIndex, setBasePriceWeekday, reset } = usePropertyOnboarding();

  const [loading, setLoading] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  // Campi non presenti nel contesto condiviso con l'onboarding host
  const [description, setDescription] = useState('');
  const [kindOverride, setKindOverride] = useState<StructureKind | null>(null);
  const [sharedZones, setSharedZones] = useState<string[]>([]);
  const [rooms, setRooms] = useState<RoomDraft[]>([]);
  const [petAllowed, setPetAllowed] = useState(false);
  const [petPrice, setPetPrice] = useState('');

  // Il sito salva il nome del paese ("Italia"), non il codice: default del contesto 'IT' → 'Italia'
  useEffect(() => {
    if (state.country === 'IT') setLocation(state.city, 'Italia');
    // eseguito solo all'apertura del wizard
  }, []);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';

  // Struttura intera / camere in comune: dedotta dal tipo finché l'host non sceglie
  const defaultKind: StructureKind =
    state.structureType && ROOMS_SHARED_TYPES.has(state.structureType) ? 'rooms_shared' : 'entire';
  const structureKind: StructureKind = kindOverride ?? defaultKind;

  // Posizione del passo corrente nella sequenza attiva (passo fuori sequenza → primo)
  const stepIndex = Math.max(0, (STEP_SEQUENCE as readonly number[]).indexOf(state.step));
  const isLastStep = stepIndex === STEP_SEQUENCE.length - 1;

  const goNext = () => {
    const next = STEP_SEQUENCE[stepIndex + 1];
    if (next) setStep(next);
  };

  const goBack = () => {
    if (stepIndex === 0) navigation.goBack();
    else setStep(STEP_SEQUENCE[stepIndex - 1]);
  };

  const maxPhotosStep4 = PropertiesService.maxPhotosPerProperty;
  const canAddPhotoStep4 = state.images.length < maxPhotosStep4;

  const handleStep4AddPhoto = async () => {
    if (state.images.length >= maxPhotosStep4) return;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(t('common.photoPermissionTitle'), t('common.photoPermissionMessage'));
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      allowsEditing: false,
      quality: 0.8,
      // File compatibile (niente HEIC grezzo / iCloud); poi uploadPropertyPhoto converte in JPEG
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (result.canceled || !result.assets?.length) return;
    const slotsLeft = maxPhotosStep4 - state.images.length;
    const toUpload = result.assets.slice(0, slotsLeft);
    setUploadingPhoto(true);
    try {
      // Upload su Cloudinary tramite il sito: gli URL vengono salvati alla creazione della struttura
      const newUrls: string[] = [];
      let failed = 0;
      let lastError = '';
      for (const asset of toUpload) {
        try {
          const url = await PropertiesService.uploadPropertyPhoto(asset.uri, {
            width: asset.width,
            height: asset.height,
            mimeType: asset.mimeType,
            fileName: asset.fileName,
          });
          newUrls.push(url);
        } catch (e: unknown) {
          failed += 1;
          lastError = (e as Error)?.message ?? '';
        }
      }
      if (newUrls.length > 0) setImages([...state.images, ...newUrls]);
      if (failed > 0) Alert.alert(t('common.error'), lastError || t('common.photoError'));
    } finally {
      setUploadingPhoto(false);
    }
  };

  const moveImage = (from: number, to: number) => {
    const arr = [...state.images];
    const [removed] = arr.splice(from, 1);
    arr.splice(to, 0, removed);
    setImages(arr);
    if (state.coverIndex === from) setCoverIndex(to);
    else if (state.coverIndex === to) setCoverIndex(from);
    else if (state.coverIndex > from && state.coverIndex <= to) setCoverIndex(state.coverIndex - 1);
    else if (state.coverIndex >= to && state.coverIndex < from) setCoverIndex(state.coverIndex + 1);
  };

  /** Crea la struttura con POST /api/properties/create (una sola chiamata, alla fine del wizard). */
  const handleFinish = async () => {
    if (!user?.id || loading) return;
    const name = state.propertyTitle.trim() || t('propertyOnboarding.myStructure');
    const streetAddress = state.address.trim();
    const city = state.city.trim();
    const country = state.country.trim();
    if (!streetAddress || !city || !country) {
      Alert.alert(
        t('common.error'),
        t('propertyOnboarding.missingLocation', { defaultValue: 'Inserisci indirizzo, città e paese della struttura.' })
      );
      setStep(2);
      return;
    }
    if (!roomsAreValid(rooms)) {
      Alert.alert(t('common.error'), 'Dai un nome a ogni camera (o rimuovi quelle che non servono).');
      setStep(5);
      return;
    }
    const petPriceValue = parseOptionalAmount(petPrice);
    if (petAllowed && petPriceValue === undefined) {
      Alert.alert(t('common.error'), 'Inserisci un supplemento per animale valido (es. 20) oppure lascia il campo vuoto.');
      setStep(5);
      return;
    }
    setLoading(true);
    try {
      // Coordinate per la mappa (best-effort, come l'onboarding host): indirizzo completo, poi città + paese
      const coords =
        (await OnboardingService.geocode([streetAddress, city, country].join(', '))) ??
        (await OnboardingService.geocode(`${city}, ${country}`));
      const latitude = coords?.latitude ?? null;
      const longitude = coords?.longitude ?? null;

      // Copertina come prima immagine
      const images = [...state.images];
      if (state.coverIndex > 0 && state.coverIndex < images.length) {
        const [cover] = images.splice(state.coverIndex, 1);
        images.unshift(cover);
      }

      const { street, street_number } = parseStreetAddress(streetAddress);
      const created = await PropertiesService.createProperty({
        name,
        description: description.trim() || undefined,
        property_type: structureTypeToApiPropertyType(state.structureType),
        structure_kind: structureKind,
        shared_zones: structureKind === 'rooms_shared' ? sharedZones : [],
        // Come il form del sito: via e civico in address, il resto in city / country / location_data
        address: streetAddress,
        city,
        country,
        latitude,
        longitude,
        location_data: {
          address: street,
          street,
          street_number: street_number || null,
          city,
          country,
          latitude,
          longitude,
        },
        price_per_night: state.basePriceWeekday,
        max_guests: state.guests,
        bedrooms: state.bedrooms,
        bathrooms: state.bathrooms,
        amenities: amenitiesToDbValues(state.amenities),
        rooms: draftsToRooms(rooms),
        pet_allowed: petAllowed,
        pet_price: petAllowed ? (petPriceValue ?? null) : null,
        images,
      });
      reset();
      navigation.replace('HostStructure', { propertyId: created.id });
    } catch (e: unknown) {
      Alert.alert(t('common.error'), (e as Error)?.message || t('onboarding.saveError'));
    } finally {
      setLoading(false);
    }
  };

  const canProceed = () => {
    switch (state.step) {
      case 1: return !!state.structureType;
      case 2:
        return (
          (state.propertyTitle?.trim()?.length ?? 0) >= 2 &&
          (state.address?.trim()?.length ?? 0) >= 2 &&
          (state.city?.trim()?.length ?? 0) >= 2 &&
          (state.country?.trim()?.length ?? 0) >= 2
        );
      case 5:
        return roomsAreValid(rooms) && (!petAllowed || parseOptionalAmount(petPrice) !== undefined);
      case 7: return state.basePriceWeekday > 0;
      default: return true;
    }
  };

  const renderStep = () => {
    switch (state.step) {
      case 1:
        return (
          <View style={styles.stepContent}>
            <Text style={[styles.stepTitle, { color: textColor }]}>{t('propertyOnboarding.step1Title')}</Text>
            <View style={styles.typeGrid}>
              {STRUCTURE_TYPES.map((key) => {
                const selected = state.structureType === key;
                const iconName = STRUCTURE_ICONS[key] ?? 'home';
                return (
                  <TouchableOpacity
                    key={key}
                    style={[styles.typeCard, { backgroundColor: selected ? (isDark ? `${theme.colors.primary.blue}40` : `${theme.colors.primary.blue}20`) : cardBg }]}
                    onPress={() => setStructureType(key)}
                  >
                    <Ionicons name={iconName} size={28} color={theme.colors.primary.blue} />
                    <Text style={[styles.typeLabel, { color: textColor }]} numberOfLines={2}>
                      {t(`propertyType.${key}`)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        );

      case 2:
        return (
          <View style={styles.stepContent}>
            <Text style={[styles.stepTitle, { color: textColor }]}>{t('propertyOnboarding.step2Title')}</Text>
            <Text style={[styles.stepSubtitle, { color: secondary }]}>{t('propertyOnboarding.step2Subtitle')}</Text>
            <Text style={[styles.inputLabel, { color: textColor }]}>{t('propertyOnboarding.step2PropertyName')}</Text>
            <TextInput
              style={[styles.textInput, { backgroundColor: cardBg, color: textColor }]}
              placeholder={t('propertyOnboarding.step2PropertyNamePlaceholder')}
              placeholderTextColor={secondary}
              value={state.propertyTitle}
              onChangeText={setPropertyTitle}
              maxLength={80}
            />
            <View style={styles.labelRow}>
              <Text style={[styles.inputLabel, { color: textColor }]}>Descrizione (facoltativa)</Text>
              <Text style={[styles.counter, { color: secondary }]}>
                {description.length}/{DESCRIPTION_MAX}
              </Text>
            </View>
            <TextInput
              style={[styles.textInput, styles.textInputMultiline, { backgroundColor: cardBg, color: textColor }]}
              placeholder="Racconta la struttura: spazi, atmosfera, cosa c'è nei dintorni"
              placeholderTextColor={secondary}
              value={description}
              onChangeText={setDescription}
              maxLength={DESCRIPTION_MAX}
              multiline
            />
            <Text style={[styles.inputLabel, { color: textColor }]}>
              {t('propertyOnboarding.step2Address', { defaultValue: 'Indirizzo (via e numero civico)' })}
            </Text>
            <TextInput
              style={[styles.textInput, { backgroundColor: cardBg, color: textColor }]}
              placeholder={t('propertyOnboarding.step2AddressPlaceholder', { defaultValue: 'Es. Via Roma 10' })}
              placeholderTextColor={secondary}
              value={state.address}
              onChangeText={setAddress}
              maxLength={200}
            />
            <Text style={[styles.inputLabel, { color: textColor }]}>{t('propertyOnboarding.step2City')}</Text>
            <TextInput
              style={[styles.textInput, { backgroundColor: cardBg, color: textColor }]}
              placeholder={t('propertyOnboarding.step2CityPlaceholder')}
              placeholderTextColor={secondary}
              value={state.city}
              onChangeText={(v) => setLocation(v, state.country)}
            />
            <Text style={[styles.inputLabel, { color: textColor }]}>{t('propertyOnboarding.step2Country')}</Text>
            <TextInput
              style={[styles.textInput, { backgroundColor: cardBg, color: textColor }]}
              placeholder={t('propertyOnboarding.step2CountryPlaceholder')}
              placeholderTextColor={secondary}
              value={state.country}
              onChangeText={(v) => setLocation(state.city, v)}
            />
            <StepperRow label={t('propertyOnboarding.guests')} value={state.guests} onChange={(v) => setBasicInfo({ guests: v })} min={1} max={20} textColor={textColor} secondary={secondary} />
            <StepperRow label={t('propertyOnboarding.bedrooms')} value={state.bedrooms} onChange={(v) => setBasicInfo({ bedrooms: v })} min={0} max={20} textColor={textColor} secondary={secondary} />
            <StepperRow label={t('propertyOnboarding.bathrooms')} value={state.bathrooms} onChange={(v) => setBasicInfo({ bathrooms: v })} min={1} max={20} textColor={textColor} secondary={secondary} />
          </View>
        );

      case 3:
        return (
          <ScrollView style={styles.stepScroll} showsVerticalScrollIndicator={false}>
            <Text style={[styles.stepTitle, { color: textColor }]}>{t('propertyOnboarding.step3Title')}</Text>
            <Text style={[styles.stepSubtitle, { color: secondary }]}>{t('propertyOnboarding.step3Subtitle')}</Text>
            <Text style={[styles.sectionLabel, { color: textColor }]}>{t('propertyOnboarding.step3SectionRequested')}</Text>
            <View style={styles.amenityGrid}>
              {AMENITIES_REQUESTED.map((key) => (
                <AmenityChip key={key} id={key} selected={state.amenities.includes(key)} onToggle={() => toggleAmenity(key)} textColor={textColor} cardBg={cardBg} t={t} />
              ))}
            </View>
            <Text style={[styles.sectionLabel, { color: textColor }]}>{t('propertyOnboarding.step3SectionInterest')}</Text>
            <View style={styles.amenityGrid}>
              {AMENITIES_INTEREST.map((key) => (
                <AmenityChip key={key} id={key} selected={state.amenities.includes(key)} onToggle={() => toggleAmenity(key)} textColor={textColor} cardBg={cardBg} t={t} />
              ))}
            </View>
            <Text style={[styles.sectionLabel, { color: textColor }]}>{t('propertyOnboarding.step3SectionSecurity')}</Text>
            <View style={styles.amenityGrid}>
              {AMENITIES_SECURITY.map((key) => (
                <AmenityChip key={key} id={key} selected={state.amenities.includes(key)} onToggle={() => toggleAmenity(key)} textColor={textColor} cardBg={cardBg} t={t} />
              ))}
            </View>
            <View style={{ height: 24 }} />
          </ScrollView>
        );

      case 4:
        return (
          <View style={styles.stepContent}>
            <Text style={[styles.stepTitle, { color: textColor }]}>{t('propertyOnboarding.step4Title')}</Text>
            <Text style={[styles.stepSubtitle, { color: secondary }]}>{t('propertyOnboarding.step4Subtitle')} ({state.images.length}/{maxPhotosStep4})</Text>
            <Text style={[styles.stepHint, { color: secondary }]}>{t('propertyOnboarding.step4MultiSelectHint')}</Text>
            {state.images.length > 0 ? (
              <>
                <View style={styles.coverWrap}>
                  <Image source={{ uri: state.images[state.coverIndex] }} style={styles.coverImage} resizeMode="cover" />
                  <View style={styles.coverBadge}>
                    <Text style={styles.coverBadgeText}>{t('propertyOnboarding.step4CoverPhoto')}</Text>
                  </View>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.thumbRow}>
                  {state.images.map((uri, i) => (
                    <TouchableOpacity key={i} onPress={() => setCoverIndex(i)} style={[styles.thumbWrap, i === state.coverIndex && styles.thumbSelected]}>
                      <Image source={{ uri }} style={styles.thumb} />
                      {i > 0 && (
                        <TouchableOpacity style={styles.thumbMove} onPress={() => moveImage(i, i - 1)}>
                          <Ionicons name="chevron-back" size={16} color="#fff" />
                        </TouchableOpacity>
                      )}
                      {i < state.images.length - 1 && (
                        <TouchableOpacity style={[styles.thumbMove, { right: 0 }]} onPress={() => moveImage(i, i + 1)}>
                          <Ionicons name="chevron-forward" size={16} color="#fff" />
                        </TouchableOpacity>
                      )}
                    </TouchableOpacity>
                  ))}
                  {canAddPhotoStep4 && (
                    <TouchableOpacity style={[styles.thumbAdd, { borderColor: secondary }]} onPress={handleStep4AddPhoto} disabled={uploadingPhoto}>
                      {uploadingPhoto ? <ActivityIndicator size="small" color={theme.colors.primary.blue} /> : <Ionicons name="add" size={32} color={secondary} />}
                    </TouchableOpacity>
                  )}
                </ScrollView>
              </>
            ) : (
              <TouchableOpacity style={[styles.photoAddBig, { borderColor: secondary }]} onPress={handleStep4AddPhoto} disabled={uploadingPhoto || !canAddPhotoStep4}>
                {uploadingPhoto ? <ActivityIndicator size="large" color={theme.colors.primary.blue} /> : <Ionicons name="camera" size={48} color={secondary} />}
                <Text style={[styles.photoAddBigText, { color: secondary }]}>{t('propertyOnboarding.step4Organize')}</Text>
              </TouchableOpacity>
            )}
          </View>
        );

      case 5:
        return (
          <ScrollView style={styles.stepScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <Text style={[styles.stepTitle, { color: textColor }]}>Camere e posti letto</Text>
            <Text style={[styles.stepSubtitle, { color: secondary }]}>
              Indica com'è la struttura e quante persone può far dormire. Potrai modificarlo in seguito.
            </Text>

            <Text style={[styles.sectionLabel, { color: textColor }]}>Com'è la struttura?</Text>
            <StructureKindPicker value={structureKind} onChange={setKindOverride} colors={fieldColors} />

            {structureKind === 'rooms_shared' && (
              <>
                <Text style={[styles.sectionLabel, { color: textColor }]}>Zone in comune</Text>
                <Text style={[styles.stepHint, styles.hintTight, { color: secondary }]}>
                  Indica le aree in comune con altri ospiti o camere.
                </Text>
                <SharedZonesPicker value={sharedZones} onChange={setSharedZones} colors={fieldColors} />
              </>
            )}

            <Text style={[styles.sectionLabel, { color: textColor }]}>Camere</Text>
            <Text style={[styles.stepHint, styles.hintTight, { color: secondary }]}>
              Aggiungi le camere con il numero di posti letto (facoltativo). Utile per ville, hotel o B&B.
            </Text>
            <RoomsEditor rooms={rooms} onChange={setRooms} colors={fieldColors} />

            <Text style={[styles.sectionLabel, { color: textColor }]}>Animali domestici</Text>
            <View style={[styles.switchRow, { backgroundColor: cardBg }]}>
              <Ionicons name="paw-outline" size={20} color={theme.colors.primary.blue} />
              <Text style={[styles.switchLabel, { color: textColor }]}>Animali ammessi</Text>
              <Switch value={petAllowed} onValueChange={setPetAllowed} />
            </View>
            {petAllowed && (
              <>
                <Text style={[styles.inputLabel, { color: textColor }]}>Supplemento per animale (€, facoltativo)</Text>
                <TextInput
                  style={[styles.textInput, { backgroundColor: cardBg, color: textColor }]}
                  placeholder="Es. 20"
                  placeholderTextColor={secondary}
                  value={petPrice}
                  onChangeText={(v) => setPetPrice(v.replace(/[^0-9,.]/g, ''))}
                  keyboardType="decimal-pad"
                />
              </>
            )}
            <View style={{ height: 32 }} />
          </ScrollView>
        );

      case 7:
        return (
          <View style={styles.stepContent}>
            <Text style={[styles.stepTitle, { color: textColor }]}>Imposta il prezzo base a notte</Text>
            <Text style={[styles.stepSubtitle, { color: secondary }]}>
              Consiglio: 69 €. Potrai impostare prezzi diversi per singole date o per il weekend dal calendario della struttura.
            </Text>
            <View style={styles.priceInputWrap}>
              <Text style={[styles.priceCurrency, { color: textColor }]}>€</Text>
              <TextInput
                style={[styles.priceInput, { color: textColor }]}
                value={state.basePriceWeekday ? state.basePriceWeekday.toString() : ''}
                onChangeText={(v) => setBasePriceWeekday(v ? Math.max(0, parseFloat(v.replace(',', '.')) || 0) : 0)}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={secondary}
              />
            </View>
            <Text style={[styles.guestPriceLine, { color: secondary }]}>{t('propertyOnboarding.step7GuestPrice')}: €{Math.round(state.basePriceWeekday * 1.14)}</Text>
          </View>
        );

      default:
        return null;
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={goBack} accessibilityLabel="Indietro">
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: secondary }]}>{stepIndex + 1} / {STEP_SEQUENCE.length}</Text>
        <View style={styles.headerRight} />
      </View>
      {/* Passi 1, 2 e 4 nello ScrollView esterno; 3 e 5 hanno il proprio, 7 è corto */}
      {state.step === 1 || state.step === 2 || state.step === 4 ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {renderStep()}
        </ScrollView>
      ) : (
        <View style={styles.scroll}>
          {renderStep()}
        </View>
      )}
      <View style={[styles.footer, { borderTopColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }]}>
        {!isLastStep ? (
          <Button
            onPress={goNext}
            disabled={!canProceed() || loading}
            loading={loading}
            size="lg"
            style={styles.nextBtn}
          >
            {t('propertyOnboarding.next')}
          </Button>
        ) : (
          <Button onPress={handleFinish} disabled={!canProceed() || loading} loading={loading} size="lg" style={styles.nextBtn}>
            {t('propertyOnboarding.finish')}
          </Button>
        )}
      </View>
    </SafeAreaView>
  );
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
  return (
    <View style={styles.stepperRow}>
      <Text style={[styles.stepperLabel, { color: textColor }]}>{label}</Text>
      <View style={styles.stepperControls}>
        <TouchableOpacity style={styles.stepperBtn} onPress={() => onChange(Math.max(min, value - 1))}>
          <Ionicons name="remove" size={24} color={secondary} />
        </TouchableOpacity>
        <Text style={[styles.stepperValue, { color: textColor }]}>{value}</Text>
        <TouchableOpacity style={styles.stepperBtn} onPress={() => onChange(Math.min(max, value + 1))}>
          <Ionicons name="add" size={24} color={secondary} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function AmenityChip({
  id,
  selected,
  onToggle,
  textColor,
  cardBg,
  t,
}: {
  id: AmenityKey;
  selected: boolean;
  onToggle: () => void;
  textColor: string;
  cardBg: string;
  t: (key: string) => string;
}) {
  return (
    <TouchableOpacity
      style={[styles.amenityChip, { backgroundColor: selected ? theme.colors.primary.blue : cardBg, borderWidth: selected ? 2 : 1, borderColor: selected ? theme.colors.primary.blue : 'transparent' }]}
      onPress={onToggle}
    >
      <Text style={[styles.amenityChipText, { color: selected ? '#fff' : textColor }]} numberOfLines={2}>{t(`amenity.${id}`)}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
  },
  headerTitle: { ...theme.typography.subheadline },
  headerRight: { width: 24 },
  scroll: { flex: 1 },
  scrollContent: { padding: theme.spacing.screenPadding, paddingBottom: 100 },
  stepContent: { padding: theme.spacing.screenPadding, paddingBottom: 100 },
  stepScroll: { flex: 1, paddingHorizontal: theme.spacing.screenPadding },
  stepTitle: { ...theme.typography.largeTitle, fontWeight: '700', marginBottom: theme.spacing.sm },
  stepSubtitle: { ...theme.typography.body, marginBottom: theme.spacing.sm },
  stepHint: { ...theme.typography.footnote, marginBottom: theme.spacing.lg },
  hintTight: { marginBottom: theme.spacing.sm },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 8 },
  typeCard: {
    width: '31%',
    padding: theme.spacing.md,
    borderRadius: 12,
    alignItems: 'center',
    minHeight: 88,
  },
  typeLabel: { ...theme.typography.caption1, marginTop: 6, textAlign: 'center' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: theme.spacing.md, borderBottomWidth: 1, borderBottomColor: 'rgba(128,128,128,0.2)' },
  stepperLabel: { ...theme.typography.body, fontWeight: '500' },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  stepperBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(128,128,128,0.2)', justifyContent: 'center', alignItems: 'center' },
  stepperValue: { ...theme.typography.title2, fontWeight: '700', minWidth: 32, textAlign: 'center' },
  inputLabel: { ...theme.typography.body, fontWeight: '600', marginTop: theme.spacing.md, marginBottom: 4 },
  labelRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  counter: { ...theme.typography.caption1, marginBottom: 4 },
  textInput: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, ...theme.typography.body, marginBottom: theme.spacing.sm },
  textInputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  sectionLabel: { ...theme.typography.headline, fontWeight: '600', marginTop: theme.spacing.xl, marginBottom: theme.spacing.sm },
  amenityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  amenityChip: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10 },
  amenityChipText: { ...theme.typography.subheadline },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 10, padding: 14 },
  switchLabel: { ...theme.typography.body, fontWeight: '600', flex: 1 },
  coverWrap: { width: '100%', height: 220, borderRadius: 12, overflow: 'hidden', marginBottom: 12 },
  coverImage: { width: '100%', height: '100%' },
  coverBadge: { position: 'absolute', bottom: 8, left: 8, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  coverBadgeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  thumbRow: { flexDirection: 'row', marginBottom: 24 },
  thumbWrap: { width: 80, height: 80, borderRadius: 8, marginRight: 8, overflow: 'hidden', position: 'relative' },
  thumbSelected: { borderWidth: 3, borderColor: theme.colors.primary.blue },
  thumb: { width: '100%', height: '100%' },
  thumbMove: { position: 'absolute', top: 0, bottom: 0, width: 24, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center' },
  thumbAdd: { width: 80, height: 80, borderRadius: 8, borderWidth: 2, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center' },
  photoAddBig: { width: '100%', height: 200, borderRadius: 12, borderWidth: 2, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center', marginTop: 24 },
  photoAddBigText: { ...theme.typography.body, marginTop: 8 },
  priceInputWrap: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2, borderBottomColor: theme.colors.primary.blue, marginBottom: 12 },
  priceCurrency: { ...theme.typography.largeTitle, fontWeight: '700', marginRight: 4 },
  priceInput: { flex: 1, ...theme.typography.largeTitle, fontWeight: '700', paddingVertical: 8 },
  guestPriceLine: { ...theme.typography.subheadline, marginBottom: 16 },
  footer: {
    padding: theme.spacing.screenPadding,
    paddingBottom: theme.spacing.lg,
    borderTopWidth: 1,
  },
  nextBtn: {},
});

export default function NewPropertyOnboardingScreen(props: ProfileScreenProps<'NewPropertyOnboarding'>) {
  return (
    <PropertyOnboardingProvider>
      <NewPropertyOnboardingScreenInner {...props} />
    </PropertyOnboardingProvider>
  );
}
