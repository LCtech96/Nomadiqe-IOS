/**
 * Host Property Basic Info Screen
 * Quarta fase onboarding host: nome e indirizzo della struttura, numero ospiti, camere, letti, bagni.
 * Nome, indirizzo, città e paese sono obbligatori per POST /api/properties/create.
 * I dati restano nel PropertyOnboardingContext fino alla creazione (HostBasePriceScreen).
 * Nota: i letti (beds) non hanno colonna in produzione: il server li ignora.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Button, Input } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { usePropertyOnboarding } from '../../contexts/PropertyOnboardingContext';
import { theme } from '../../theme';
import type { OnboardingScreenProps } from '../../types/navigation';

/** Paese di default (testo libero come sul sito, es. "Italia") */
const DEFAULT_COUNTRY = 'Italia';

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

export default function HostPropertyBasicInfoScreen({
  navigation,
}: OnboardingScreenProps<'HostPropertyBasicInfo'>) {
  const { isDark } = useTheme();
  const { t } = useI18n();
  const { state, setPropertyTitle, setAddress, setLocation, setBasicInfo } = usePropertyOnboarding();
  const [name, setName] = useState(state.propertyTitle);
  const [address, setAddressText] = useState(state.address);
  const [city, setCity] = useState(state.city);
  // Il default del context è la sigla 'IT' (wizard host): qui si usa il nome del paese come sul sito
  const [country, setCountry] = useState(
    state.country && state.country !== 'IT' ? state.country : DEFAULT_COUNTRY
  );
  const [showErrors, setShowErrors] = useState(false);
  const [guests, setGuests] = useState(state.guests);
  const [bedrooms, setBedrooms] = useState(state.bedrooms);
  const [beds, setBeds] = useState(state.beds);
  const [bathrooms, setBathrooms] = useState(state.bathrooms);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;

  const requiredError = t('onboarding.requiredField', { defaultValue: 'Campo obbligatorio' });
  const missing = {
    name: !name.trim(),
    address: !address.trim(),
    city: !city.trim(),
    country: !country.trim(),
  };
  const isValid = !missing.name && !missing.address && !missing.city && !missing.country;

  const handleContinue = () => {
    if (!isValid) {
      setShowErrors(true);
      return;
    }
    setPropertyTitle(name.trim());
    setAddress(address.trim());
    setLocation(city.trim(), country.trim());
    setBasicInfo({ guests, bedrooms, beds, bathrooms });
    navigation.navigate('HostPropertyAmenities');
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <TouchableOpacity style={styles.backRow} onPress={() => navigation.goBack()}>
        <Ionicons name="arrow-back" size={24} color={textColor} />
      </TouchableOpacity>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: textColor }]}>
              {t('propertyOnboarding.step2Title')}
            </Text>
            <Text style={[styles.subtitle, { color: secondary }]}>
              {t('propertyOnboarding.step2Subtitle')}
            </Text>
          </View>

          <View style={styles.form}>
            <Input
              label={t('propertyOnboarding.step2PropertyName')}
              placeholder={t('propertyOnboarding.step2PropertyNamePlaceholder')}
              value={name}
              onChangeText={setName}
              maxLength={120}
              error={showErrors && missing.name ? requiredError : undefined}
            />
            <Input
              label={t('propertyOnboarding.step2Address', { defaultValue: 'Indirizzo (via e numero civico)' })}
              placeholder={t('propertyOnboarding.step2AddressPlaceholder', { defaultValue: 'Es. Via Roma 10' })}
              value={address}
              onChangeText={setAddressText}
              maxLength={200}
              error={showErrors && missing.address ? requiredError : undefined}
            />
            <Input
              label={t('propertyOnboarding.step2City')}
              placeholder={t('propertyOnboarding.step2CityPlaceholder')}
              value={city}
              onChangeText={setCity}
              autoCapitalize="words"
              maxLength={120}
              error={showErrors && missing.city ? requiredError : undefined}
            />
            <Input
              label={t('propertyOnboarding.step2CountryName', { defaultValue: 'Paese' })}
              placeholder={DEFAULT_COUNTRY}
              value={country}
              onChangeText={setCountry}
              autoCapitalize="words"
              maxLength={80}
              error={showErrors && missing.country ? requiredError : undefined}
            />
          </View>

          <StepperRow
            label={t('propertyOnboarding.guests')}
            value={guests}
            onChange={setGuests}
            min={1}
            max={20}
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
            label={t('propertyOnboarding.beds')}
            value={beds}
            onChange={setBeds}
            min={1}
            max={30}
            textColor={textColor}
            secondary={secondary}
          />
          <StepperRow
            label={t('propertyOnboarding.bathrooms')}
            value={bathrooms}
            onChange={setBathrooms}
            min={1}
            max={20}
            textColor={textColor}
            secondary={secondary}
          />

          <Button onPress={handleContinue} size="lg" style={styles.button}>
            {t('onboarding.continue')}
          </Button>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  form: { gap: theme.spacing.md, marginBottom: theme.spacing.lg },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
  },
  scrollContent: {
    padding: theme.spacing.screenPadding,
    paddingBottom: theme.spacing['3xl'],
  },
  header: { marginBottom: theme.spacing.xl },
  title: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
    marginBottom: theme.spacing.sm,
  },
  subtitle: { ...theme.typography.body },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(128,128,128,0.2)',
  },
  stepperLabel: { ...theme.typography.body, fontWeight: '500' },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  stepperBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(128,128,128,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperValue: { ...theme.typography.title2, fontWeight: '700', minWidth: 32, textAlign: 'center' },
  button: { marginTop: theme.spacing['2xl'] },
});
