/**
 * Host Base Price Screen
 * Nona fase onboarding host: imposta prezzo base per i giorni feriali e CREA la struttura
 * con POST /api/properties/create (dati raccolti nel PropertyOnboardingContext):
 * name, property_type (enum di produzione), address/city/country (+ coordinate best-effort),
 * price_per_night, max_guests, bedrooms, bathrooms, amenities, images (URL Cloudinary, copertina prima).
 * Va fatto prima di /api/onboarding/complete: la route consente la creazione al ruolo host e, dopo il
 * completamento, solo con il toggle admin dashboard_enabled.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { usePropertyOnboarding } from '../../contexts/PropertyOnboardingContext';
import { theme } from '../../theme';
import { OnboardingService } from '../../services/onboarding.service';
import {
  amenitiesToDbValues,
  structureTypeToApiPropertyType,
} from '../../constants/propertyOnboarding';
import type { OnboardingScreenProps } from '../../types/navigation';

export default function HostBasePriceScreen({
  navigation,
}: OnboardingScreenProps<'HostBasePrice'>) {
  const { isDark } = useTheme();
  const { t } = useI18n();
  const { state, setBasePriceWeekday, setPropertyId } = usePropertyOnboarding();
  const [basePrice, setBasePrice] = useState<string>(
    state.basePriceWeekday > 0 ? String(state.basePriceWeekday) : ''
  );
  const [saving, setSaving] = useState(false);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;

  const value = basePrice ? Math.max(0, parseFloat(basePrice.replace(',', '.')) || 0) : 0;

  const handleContinue = async () => {
    if (value <= 0 || saving) return;
    setBasePriceWeekday(value);

    // Struttura già creata (l'utente è tornato indietro dall'ultimo passo): niente duplicati
    if (state.propertyId) {
      navigation.navigate('HostOnboarding');
      return;
    }

    const name = state.propertyTitle.trim() || t('propertyOnboarding.myStructure');
    const street = state.address.trim();
    const city = state.city.trim();
    const country = state.country.trim();
    if (!street || !city || !country) {
      // Dati obbligatori mancanti (es. stato perso): si torna al passo con indirizzo e città
      Alert.alert(
        t('common.error'),
        t('propertyOnboarding.missingLocation', { defaultValue: 'Inserisci indirizzo, città e paese della struttura.' })
      );
      navigation.navigate('HostPropertyBasicInfo');
      return;
    }

    setSaving(true);
    try {
      // Coordinate per la mappa (come il sito): indirizzo completo, poi solo città + paese
      const coords =
        (await OnboardingService.geocode([street, city, country].join(', '))) ??
        (await OnboardingService.geocode(`${city}, ${country}`));

      // Copertina come prima immagine
      const images = [...state.images];
      if (state.coverIndex > 0 && state.coverIndex < images.length) {
        const [cover] = images.splice(state.coverIndex, 1);
        images.unshift(cover);
      }

      const property = await OnboardingService.createProperty({
        name,
        property_type: structureTypeToApiPropertyType(state.structureType),
        address: [street, city, country].join(', '),
        city,
        country,
        latitude: coords?.latitude ?? null,
        longitude: coords?.longitude ?? null,
        price_per_night: value,
        max_guests: state.guests,
        bedrooms: state.bedrooms,
        bathrooms: state.bathrooms,
        amenities: amenitiesToDbValues(state.amenities),
        images,
        booking_type: 'request',
      });
      setPropertyId(property.id);
      navigation.navigate('HostOnboarding');
    } catch (e: unknown) {
      Alert.alert(t('common.error'), (e as Error)?.message || t('onboarding.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <TouchableOpacity style={styles.backRow} onPress={() => navigation.goBack()}>
        <Ionicons name="arrow-back" size={24} color={textColor} />
      </TouchableOpacity>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.stepTitle, { color: textColor }]}>
          {t('propertyOnboarding.step7Title')}
        </Text>
        <Text style={[styles.stepSubtitle, { color: secondary }]}>
          {t('propertyOnboarding.step7Tip')}
        </Text>

        <View style={styles.priceInputWrap}>
          <Text style={[styles.priceCurrency, { color: textColor }]}>€</Text>
          <TextInput
            style={[styles.priceInput, { color: textColor }]}
            value={basePrice}
            onChangeText={(v) => setBasePrice(v.replace(/[^0-9,.]/g, ''))}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={secondary}
          />
        </View>

        <TouchableOpacity
          style={[styles.showSimilarBtn, { borderColor: secondary }]}
          onPress={() => {}}
        >
          <Ionicons name="location" size={20} color={theme.colors.primary.blue} />
          <Text style={[styles.showSimilarText, { color: textColor }]}>
            {t('propertyOnboarding.step7ShowSimilar')}
          </Text>
        </TouchableOpacity>

        <Text style={[styles.link, { color: theme.colors.primary.blue }]}>
          {t('propertyOnboarding.step7LearnMorePrices')}
        </Text>

        <Button
          onPress={handleContinue}
          size="lg"
          style={styles.button}
          loading={saving}
          disabled={value <= 0 || saving}
        >
          {t('onboarding.continue')}
        </Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
  },
  scroll: { flex: 1 },
  scrollContent: {
    padding: theme.spacing.screenPadding,
    paddingBottom: theme.spacing['3xl'],
  },
  stepTitle: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
    marginBottom: theme.spacing.sm,
  },
  stepSubtitle: { ...theme.typography.body, marginBottom: theme.spacing.xl },
  priceInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: theme.colors.primary.blue,
    marginBottom: 12,
  },
  priceCurrency: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
    marginRight: 4,
  },
  priceInput: {
    flex: 1,
    ...theme.typography.largeTitle,
    fontWeight: '700',
    paddingVertical: 8,
  },
  showSimilarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 2,
    borderRadius: 10,
    marginBottom: 16,
  },
  showSimilarText: { ...theme.typography.body, fontWeight: '600' },
  link: { ...theme.typography.body, marginBottom: theme.spacing['2xl'] },
  button: { marginTop: theme.spacing.md },
});
