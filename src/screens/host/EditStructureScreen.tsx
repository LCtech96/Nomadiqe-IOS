/**
 * Edit Structure Screen
 * Modifica dati struttura: nome, descrizione, indirizzo, ospiti, camere, bagni, servizi,
 * prezzo e visibilità. L'host può anche eliminare la struttura.
 *
 * Fase 1 (backend di produzione): salvataggio con POST /api/properties/update e
 * eliminazione con DELETE /api/properties/delete (PropertiesService; il servizio reinvia
 * anche i campi non modificati perché la route li sovrascrive).
 * Servizi: in produzione properties.amenities contiene le etichette del sito ("WiFi",
 * "Cucina", ...): si convertono con AMENITY_DB_VALUES e i valori senza equivalente
 * nell'app vengono conservati.
 * Fase 2: posti letto (non accettati dalla route), tipo offerta KOL&BED e sconti per
 * soggiorni lunghi (colonne assenti in produzione): per ora dal sito.
 */

import React, { useState, useEffect } from 'react';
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

import { Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { theme } from '../../theme';
import {
  PropertiesService,
  propertyDisplayName,
  type ProductionProperty,
} from '../../services/properties.service';
import {
  AMENITIES_REQUESTED,
  AMENITIES_INTEREST,
  AMENITIES_SECURITY,
  AMENITY_DB_VALUES,
  amenitiesToDbValues,
  type AmenityKey,
} from '../../constants/propertyOnboarding';
import type { ProfileScreenProps } from '../../types/navigation';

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
      style={[
        styles.amenityChip,
        {
          backgroundColor: selected ? theme.colors.primary.blue : cardBg,
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? theme.colors.primary.blue : 'transparent',
        },
      ]}
      onPress={onToggle}
    >
      <Text style={[styles.amenityChipText, { color: selected ? '#fff' : textColor }]} numberOfLines={2}>
        {t(`amenity.${id}`)}
      </Text>
    </TouchableOpacity>
  );
}

const ALL_AMENITIES: AmenityKey[] = [...AMENITIES_REQUESTED, ...AMENITIES_INTEREST, ...AMENITIES_SECURITY];
const DESCRIPTION_MAX = 1000; // PROPERTY_DESCRIPTION_MAX del sito

/** Valori DB → chiavi dell'app selezionate (accetta anche le chiavi legacy salvate dall'app). */
function amenityKeysFromDb(values: readonly string[]): AmenityKey[] {
  const lower = new Set(values.map((v) => v.trim().toLowerCase()));
  return ALL_AMENITIES.filter(
    (key) => lower.has(AMENITY_DB_VALUES[key].toLowerCase()) || lower.has(key.toLowerCase())
  );
}

/** Valori DB che non corrispondono a nessuna chiave dell'app (servizi impostati dal sito): da conservare. */
function unmappedAmenities(values: readonly string[]): string[] {
  const known = new Set<string>();
  ALL_AMENITIES.forEach((key) => {
    known.add(AMENITY_DB_VALUES[key].toLowerCase());
    known.add(key.toLowerCase());
  });
  return values.filter((v) => !known.has(v.trim().toLowerCase()));
}

export default function EditStructureScreen({
  navigation,
  route,
}: ProfileScreenProps<'EditStructure'>) {
  const { propertyId } = route.params;
  const { isDark } = useTheme();
  const { t } = useI18n();
  const [property, setProperty] = useState<ProductionProperty | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [maxGuests, setMaxGuests] = useState(1);
  const [bedrooms, setBedrooms] = useState(1);
  const [bathrooms, setBathrooms] = useState(1);
  const [amenities, setAmenities] = useState<AmenityKey[]>([]);
  const [price, setPrice] = useState('');
  const [isActive, setIsActive] = useState(true);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';

  useEffect(() => {
    let cancelled = false;
    PropertiesService.getProperty(propertyId)
      .then((p) => {
        if (cancelled || !p) return;
        setProperty(p);
        setName(propertyDisplayName(p));
        setDescription(p.description ?? '');
        setAddress(p.address ?? '');
        setCity(p.city ?? '');
        setCountry(p.country ?? '');
        setMaxGuests(p.max_guests || 1);
        setBedrooms(p.bedrooms ?? 1);
        setBathrooms(p.bathrooms ?? 1);
        setAmenities(amenityKeysFromDb(p.amenities ?? []));
        const current = p.price_per_night ?? p.base_price_per_night;
        setPrice(current ? String(current) : '');
        setIsActive(p.is_active !== false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  const toggleAmenity = (key: AmenityKey) => {
    setAmenities((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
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
    setSaving(true);
    try {
      await PropertiesService.updateProperty(property.id, {
        name: name.trim(),
        description: description.trim() || null,
        address: address.trim(),
        city: city.trim(),
        country: country.trim(),
        price_per_night: priceValue,
        max_guests: maxGuests,
        bedrooms,
        bathrooms,
        amenities: [...unmappedAmenities(property.amenities ?? []), ...amenitiesToDbValues(amenities)],
        is_active: isActive,
      });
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

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  if (!property) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={24} color={textColor} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: textColor }]}>Modifica struttura</Text>
          <View style={styles.headerRight} />
        </View>
        <View style={styles.centered}>
          <Text style={[styles.notFound, { color: secondary }]}>Struttura non trovata</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]}>Modifica struttura</Text>
        <View style={styles.headerRight} />
      </View>

      <KeyboardAvoidingView style={styles.scroll} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={[styles.label, { color: secondary }]}>{t('propertyOnboarding.step2PropertyName')}</Text>
          <TextInput
            style={[styles.input, { backgroundColor: cardBg, color: textColor }]}
            placeholder={t('propertyOnboarding.step2PropertyNamePlaceholder')}
            placeholderTextColor={secondary}
            value={name}
            onChangeText={setName}
            maxLength={120}
          />

          <Text style={[styles.label, { color: secondary }]}>Descrizione</Text>
          <TextInput
            style={[styles.input, styles.inputMultiline, { backgroundColor: cardBg, color: textColor }]}
            placeholder="Descrivi la struttura"
            placeholderTextColor={secondary}
            value={description}
            onChangeText={setDescription}
            maxLength={DESCRIPTION_MAX}
            multiline
          />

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

          <Text style={[styles.sectionTitle, { color: textColor }]}>Servizi</Text>
          <View style={styles.amenityGrid}>
            {ALL_AMENITIES.map((key) => (
              <AmenityChip
                key={key}
                id={key}
                selected={amenities.includes(key)}
                onToggle={() => toggleAmenity(key)}
                textColor={textColor}
                cardBg={cardBg}
                t={t}
              />
            ))}
          </View>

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

          {/* Fase 2: posti letto, tipo offerta KOL&BED e sconti per soggiorni lunghi → dal sito */}
          <Text style={[styles.hint, { color: secondary, marginTop: 16 }]}>
            Foto, video, calendario e prezzi per data si gestiscono dalla schermata della struttura e dal sito.
          </Text>

          <Button onPress={handleSave} disabled={saving} style={styles.saveBtn}>
            {saving ? <ActivityIndicator size="small" color="#fff" /> : t('common.save')}
          </Button>

          <TouchableOpacity style={styles.deleteBtn} onPress={handleDelete}>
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
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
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
  input: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...theme.typography.body,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  sectionTitle: { ...theme.typography.headline, fontWeight: '600', marginTop: 24, marginBottom: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, padding: 14, marginTop: 20, gap: 12 },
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
  saveBtn: { marginTop: 24 },
  deleteBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 32, paddingVertical: 16 },
  deleteBtnText: { ...theme.typography.headline, fontWeight: '600' },
  notFound: { ...theme.typography.body },
});
