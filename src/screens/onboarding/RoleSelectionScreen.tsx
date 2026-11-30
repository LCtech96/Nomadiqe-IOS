/**
 * Role Selection Screen
 * Selezione del ruolo utente (Host, Creator, Jolly, Traveler) con POST /api/onboarding/set-role.
 * host/creator/jolly richiedono la waitlist approvata per quel ruolo: altrimenti il server
 * risponde 403 e mostriamo il suo messaggio. Il traveler è libero.
 */

import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { Button, Card } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { theme } from '../../theme';
import { OnboardingService, isOnboardingRole, type OnboardingRole } from '../../services/onboarding.service';
import type { OnboardingScreenProps } from '../../types/navigation';

interface RoleOption {
  role: OnboardingRole;
  icon: keyof typeof Ionicons.glyphMap;
}

// Stesso ordine di default del sito (role_visibility non è leggibile dall'app)
const roleOptions: RoleOption[] = [
  { role: 'host', icon: 'home' },
  { role: 'creator', icon: 'camera' },
  { role: 'jolly', icon: 'briefcase' },
  { role: 'traveler', icon: 'airplane' },
];

/** Etichette con fallback: traveler non ha ancora le chiavi nelle traduzioni dell'app */
const ROLE_LABEL_FALLBACK: Record<OnboardingRole, { title: string; description: string }> = {
  host: { title: 'Host', description: 'Gestisci le tue proprietà e accetta collaborazioni' },
  creator: { title: 'Creator', description: 'Crea contenuti e collabora con gli host' },
  jolly: { title: 'Jolly', description: 'Offri servizi professionali a host e creator' },
  traveler: { title: 'Traveler', description: 'Scopri strutture uniche e prenota i tuoi soggiorni' },
};

export default function RoleSelectionScreen({ navigation }: OnboardingScreenProps<'RoleSelection'>) {
  const { user, profile, refreshProfile } = useAuth();
  const { isDark } = useTheme();
  const { t, locale } = useI18n();
  const [selectedRole, setSelectedRole] = useState<OnboardingRole | null>(() => {
    const current = profile?.role;
    return isOnboardingRole(current) ? current : null;
  });
  const [loading, setLoading] = useState(false);
  // Ultimo ruolo salvato da questa schermata: per il traveler il profilo in memoria non viene
  // ricaricato, quindi profile.role può essere vecchio se l'utente torna indietro e cambia ruolo
  const savedRoleRef = useRef<string | null | undefined>(undefined);
  const languageSyncedRef = useRef(false);

  const handleRoleSelect = (role: OnboardingRole) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedRole(role);
  };

  const handleContinue = async () => {
    if (!selectedRole || !user) return;

    try {
      setLoading(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      // Il ruolo lo scrive il server (crea il profilo se manca). Se è già quello, non si richiama:
      // set-role riporta onboarding_completed a false e riapplica i toggle di default.
      const currentRole = savedRoleRef.current !== undefined ? savedRoleRef.current : profile?.role ?? null;
      if (currentRole !== selectedRole) {
        await OnboardingService.setRole(selectedRole);
        savedRoleRef.current = selectedRole;
      }
      if (!profile?.preferred_language && !languageSyncedRef.current) {
        languageSyncedRef.current = true;
        void OnboardingService.setPreferredLanguage(locale);
      }

      // Traveler: niente refresh qui, altrimenti il RootNavigator (traveler = nessun onboarding)
      // passerebbe subito all'app saltando il profilo; il refresh lo fa ProfileCompletion alla fine.
      if (selectedRole !== 'traveler') {
        await refreshProfile();
      }

      // Tutti i ruoli → ProfileCompletion (passiamo il ruolo per evitare race sul profile).
      // La sottocategoria jolly non esiste in produzione: step saltato.
      navigation.navigate('ProfileCompletion', { role: selectedRole });
    } catch (error: unknown) {
      Alert.alert(t('common.error'), (error as Error)?.message || t('onboarding.roleError'));
    } finally {
      setLoading(false);
    }
  };

  const backgroundColor = isDark
    ? theme.colors.dark.background
    : theme.colors.light.background;

  const textColor = isDark
    ? theme.colors.dark.label
    : theme.colors.light.label;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor }]}>
      <TouchableOpacity style={styles.backRow} onPress={() => navigation.goBack()}>
        <Ionicons name="arrow-back" size={24} color={textColor} />
      </TouchableOpacity>
      <View style={styles.content}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: textColor }]}>
            {t('roles.selectRole')}
          </Text>
          <Text
            style={[
              styles.subtitle,
              {
                color: isDark
                  ? theme.colors.dark.secondaryLabel
                  : theme.colors.light.secondaryLabel,
              },
            ]}
          >
            {t('roles.selectRoleSubtitle')}
          </Text>
        </View>

        {/* Role Options */}
        <ScrollView
          style={styles.rolesScroll}
          contentContainerStyle={styles.rolesContainer}
          showsVerticalScrollIndicator={false}
        >
          {roleOptions.map((option) => (
            <TouchableOpacity
              key={option.role}
              onPress={() => handleRoleSelect(option.role)}
              activeOpacity={0.7}
            >
              <Card
                style={[
                  styles.roleCard,
                  selectedRole === option.role && styles.selectedCard,
                ]}
              >
                <View style={styles.roleHeader}>
                  <View
                    style={[
                      styles.iconContainer,
                      selectedRole === option.role && styles.selectedIconContainer,
                    ]}
                  >
                    <Ionicons
                      name={option.icon}
                      size={32}
                      color={
                        selectedRole === option.role
                          ? '#FFFFFF'
                          : theme.colors.primary.blue
                      }
                    />
                  </View>
                  {selectedRole === option.role && (
                    <Ionicons
                      name="checkmark-circle"
                      size={24}
                      color={theme.colors.primary.blue}
                    />
                  )}
                </View>
                <Text style={[styles.roleTitle, { color: textColor }]}>
                  {t(`roles.${option.role}`, { defaultValue: ROLE_LABEL_FALLBACK[option.role].title })}
                </Text>
                <Text
                  style={[
                    styles.roleDescription,
                    {
                      color: isDark
                        ? theme.colors.dark.secondaryLabel
                        : theme.colors.light.secondaryLabel,
                    },
                  ]}
                >
                  {t(`roles.${option.role}Description`, {
                    defaultValue: ROLE_LABEL_FALLBACK[option.role].description,
                  })}
                </Text>
              </Card>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Continue Button */}
        <Button
          onPress={handleContinue}
          disabled={!selectedRole || loading}
          loading={loading}
          size="lg"
          style={styles.continueButton}
        >
          {t('onboarding.continue')}
        </Button>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
  },
  content: {
    flex: 1,
    padding: theme.spacing.screenPadding,
  },
  header: {
    marginBottom: theme.spacing.xl,
    marginTop: theme.spacing.sm,
  },
  title: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
    marginBottom: theme.spacing.sm,
  },
  subtitle: {
    ...theme.typography.body,
  },
  rolesScroll: {
    flex: 1,
  },
  rolesContainer: {
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  roleCard: {
    padding: theme.spacing['2xl'],
  },
  selectedCard: {
    borderWidth: 2,
    borderColor: theme.colors.primary.blue,
  },
  roleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: `${theme.colors.primary.blue}15`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedIconContainer: {
    backgroundColor: theme.colors.primary.blue,
  },
  roleTitle: {
    ...theme.typography.title2,
    fontWeight: '700',
    marginBottom: theme.spacing.xs,
  },
  roleDescription: {
    ...theme.typography.subheadline,
  },
  continueButton: {
    marginTop: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
});
