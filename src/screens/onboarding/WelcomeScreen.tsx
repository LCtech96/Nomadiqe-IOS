/**
 * Welcome Screen
 * Prima schermata onboarding.
 * Come il sito: se il ruolo è già assegnato (waitlist / registrazione) non si mostra la selezione ruolo.
 * Salva anche la lingua dell'app come lingua preferita se il profilo non ne ha una (best-effort).
 */

import React, { useRef } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import { Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useI18n } from '../../contexts/I18nContext';
import { useRevenueT } from '../../i18n/revenue';
import { OnboardingService } from '../../services/onboarding.service';
import { theme } from '../../theme';
import type { OnboardingScreenProps } from '../../types/navigation';

export default function WelcomeScreen({ navigation }: OnboardingScreenProps<'Welcome'>) {
  const { isDark } = useTheme();
  const { profile } = useAuth();
  const { locale } = useI18n();
  // Testi tradotti (SPEC §10 n. 48): prima erano solo in inglese
  const rt = useRevenueT();
  const languageSyncedRef = useRef(false);

  const handleStart = () => {
    // Lingua preferita (step "language" del sito): solo se manca e se il profilo esiste già
    if (profile && !profile.preferred_language && !languageSyncedRef.current) {
      languageSyncedRef.current = true;
      void OnboardingService.setPreferredLanguage(locale);
    }
    const role = profile?.role ?? null;
    if (!role) {
      navigation.navigate('RoleSelection');
    } else {
      // Ruolo già scelto: si passa direttamente al profilo (poi flusso specifico del ruolo)
      navigation.navigate('ProfileCompletion', { role });
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <LinearGradient
        colors={[
          theme.colors.primary.blue,
          theme.colors.primary.purple,
          theme.colors.primary.pink,
        ]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.gradient}
      >
        <View style={styles.content}>
          {/* Logo/Icon area */}
          <View style={styles.logoContainer}>
            <Text style={styles.logo}>✈️</Text>
            <Text style={styles.appName}>Nomadiqe</Text>
          </View>

          {/* Welcome text */}
          <View style={styles.textContainer}>
            <Text style={styles.title}>{rt('onboarding.welcomeTitle')}</Text>
            <Text style={styles.subtitle}>{rt('onboarding.welcomeSubtitle')}</Text>
          </View>

          {/* CTA */}
          <View style={styles.buttonContainer}>
            <Button
              onPress={handleStart}
              size="lg"
              variant="secondary"
              style={styles.button}
            >
              {rt('onboarding.welcomeStart')}
            </Button>
          </View>
        </View>
      </LinearGradient>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  gradient: {
    flex: 1,
  },
  content: {
    flex: 1,
    padding: theme.spacing.screenPadding,
    justifyContent: 'space-between',
  },
  logoContainer: {
    alignItems: 'center',
    marginTop: theme.spacing['6xl'],
  },
  logo: {
    fontSize: 80,
    marginBottom: theme.spacing.lg,
  },
  appName: {
    fontSize: 32,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  textContainer: {
    alignItems: 'center',
  },
  title: {
    ...theme.typography.largeTitle,
    fontSize: 40,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: theme.spacing.md,
  },
  subtitle: {
    ...theme.typography.title3,
    color: 'rgba(255, 255, 255, 0.9)',
    textAlign: 'center',
    paddingHorizontal: theme.spacing.lg,
  },
  buttonContainer: {
    marginBottom: theme.spacing.lg,
  },
  button: {
    backgroundColor: '#FFFFFF',
  },
});
