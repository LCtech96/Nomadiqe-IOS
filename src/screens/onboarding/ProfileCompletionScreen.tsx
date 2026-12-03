/**
 * Profile Completion Screen
 * Creazione profilo: avatar, username, descrizione (max 30 caratteri). Fase generica per tutti i ruoli.
 * Salvataggio tramite le API del sito (mai update diretti su `profiles`):
 * - avatar           → POST /api/upload/cloudinary + /api/profile/update (AuthService.uploadAvatar)
 * - nome/username/bio→ POST /api/profile/update (per gli host i link in bio vanno in approvazione lato server)
 * - traveler         → POST /api/onboarding/complete-traveler-profile (completa l'onboarding)
 * - jolly            → JollyOnboarding (primo servizio + POST /api/onboarding/jolly/submit), SPEC §10 n. 33
 * - altri ruoli      → POST /api/onboarding/complete
 * - host / creator   → proseguono con il loro flusso (completamento alla fine)
 *
 * SPEC §10 n. 28/43: il nome utente proposto è normalizzato (minuscolo, [a-z0-9_], max 30:
 * normalizeUsername) e i messaggi dei validatori seguono la lingua dell'app.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import { Button, Input, Avatar } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { theme } from '../../theme';
import { AuthService } from '../../services/auth.service';
import { OnboardingService } from '../../services/onboarding.service';
import { createBioSchema, createUsernameSchema, normalizeUsername } from '../../utils/validators';
import type { OnboardingScreenProps } from '../../types/navigation';

type ProfileFormData = {
  fullName: string;
  username: string;
  bio: string;
};

export default function ProfileCompletionScreen({ navigation, route }: OnboardingScreenProps<'ProfileCompletion'>) {
  const { user, profile, refreshProfile } = useAuth();
  const selectedRole = route.params?.role;
  const { isDark } = useTheme();
  const { t, locale } = useI18n();
  const [avatarUri, setAvatarUri] = useState<string | null>(profile?.avatar_url ?? null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);

  const profileSchema = React.useMemo(
    () =>
      z.object({
        fullName: z.string().min(2, t('onboarding.minChars')),
        username: createUsernameSchema(locale),
        bio: createBioSchema(locale),
      }),
    [t, locale]
  );

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ProfileFormData>({
    resolver: zodResolver(profileSchema),
    // Precompilato con i valori creati da set-role / registrazione (modificabili)
    defaultValues: {
      fullName: profile?.full_name ?? '',
      // Il default di set-role/registrazione può contenere punti o maiuscole: si propone già valido
      username: normalizeUsername(profile?.username ?? user?.email ?? ''),
      bio: (profile?.bio ?? '').slice(0, 30),
    },
  });

  const pickImage = async () => {
    if (!user) return;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(t('common.photoPermissionTitle'), t('common.photoPermissionMessage'));
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return;
    setUploading(true);
    try {
      // Cloudinary via sito + salvataggio avatar_url con /api/profile/update
      const url = await AuthService.uploadAvatar(user.id, result.assets[0].uri);
      setAvatarUri(url);
    } catch (e) {
      Alert.alert(t('common.error'), t('common.photoError'));
    } finally {
      setUploading(false);
    }
  };

  const onSubmit = async (data: ProfileFormData) => {
    if (!user) {
      Alert.alert(t('common.error'), t('common.error'));
      return;
    }
    // Ruolo dal parametro (appena scelto) o dal profilo; senza ruolo non si può proseguire
    const role = selectedRole ?? profile?.role ?? null;
    if (!role) {
      navigation.navigate('RoleSelection');
      return;
    }
    try {
      setLoading(true);
      const fullName = data.fullName.trim();
      const username = data.username.trim().toLowerCase();
      const bio = data.bio.trim() || null;

      if (role === 'traveler') {
        // Come traveler-profile-step del sito: username/bio, poi nome + avatar con completamento
        await OnboardingService.updateProfileFields({ username, bio });
        await OnboardingService.completeTravelerProfile({
          full_name: fullName,
          ...(avatarUri ? { avatar_url: avatarUri } : {}),
        });
        // Profilo completo → il RootNavigator passa all'app
        await refreshProfile();
        return;
      }

      await OnboardingService.updateProfileFields({ full_name: fullName, username, bio });

      if (role === 'host') {
        // Host: struttura e completamento nelle fasi successive
        await refreshProfile();
        navigation.navigate('HostPropertyTypeSelection');
      } else if (role === 'creator') {
        // Creator: completa l'onboarding alla fine di CreatorOnboarding (richiesta all'admin)
        await refreshProfile();
        navigation.navigate('CreatorOnboarding');
      } else if (role === 'jolly') {
        // Jolly: primo servizio e invio per l'approvazione nel passo dedicato (jolly/submit).
        // Niente refresh qui: il profilo resta "da completare" fino all'invio.
        navigation.navigate('JollyOnboarding');
      } else {
        // Ruoli assegnati dall'admin: onboarding completato qui.
        await OnboardingService.completeOnboarding();
        await refreshProfile();
      }
    } catch (e: unknown) {
      const message = (e as Error)?.message || '';
      // Username già usato: vincolo unique su profiles.username (errore Postgres 23505)
      const duplicate = /duplicate|unique|23505/i.test(message);
      Alert.alert(
        t('common.error'),
        duplicate
          ? t('onboarding.usernameTaken', { defaultValue: 'Username già in uso, scegline un altro.' })
          : message || t('common.saveProfileError')
      );
    } finally {
      setLoading(false);
    }
  };

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]}>
      <TouchableOpacity style={styles.backRow} onPress={() => navigation.goBack()}>
        <Ionicons name="arrow-back" size={24} color={textColor} />
      </TouchableOpacity>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: textColor }]}>{t('onboarding.completeProfile')}</Text>
          <Text style={[styles.subtitle, { color: secondary }]}>
            {t('onboarding.completeProfileSubtitle')}
          </Text>
        </View>

        <TouchableOpacity
          onPress={pickImage}
          disabled={uploading}
          style={styles.avatarWrap}
        >
          <Avatar uri={avatarUri} size={100} />
          {uploading && (
            <View style={styles.avatarOverlay}>
              <ActivityIndicator size="large" color="#fff" />
            </View>
          )}
          {!uploading && (
            <View style={styles.avatarBadge}>
              <Ionicons name="camera" size={20} color="#fff" />
            </View>
          )}
        </TouchableOpacity>

        <View style={styles.form}>
          <Controller
            control={control}
            name="fullName"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input
                label={t('onboarding.name')}
                placeholder={t('onboarding.namePlaceholder')}
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                error={errors.fullName?.message}
                autoCapitalize="words"
              />
            )}
          />
          <Controller
            control={control}
            name="username"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input
                label={t('onboarding.username')}
                placeholder={t('onboarding.usernamePlaceholder')}
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                error={errors.username?.message}
                autoCapitalize="none"
              />
            )}
          />
          <Controller
            control={control}
            name="bio"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input
                label={t('onboarding.bioShort')}
                placeholder={t('onboarding.bioPlaceholder')}
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                error={errors.bio?.message}
                maxLength={31}
              />
            )}
          />
          <Button
            onPress={() => { void handleSubmit(onSubmit)(); }}
            loading={loading}
            disabled={loading}
            size="lg"
            style={styles.button}
          >
            {t('onboarding.complete')}
          </Button>
        </View>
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
  content: { padding: theme.spacing.screenPadding, paddingBottom: theme.spacing['3xl'] },
  header: { marginBottom: theme.spacing['2xl'] },
  title: { ...theme.typography.largeTitle, fontWeight: '700', marginBottom: theme.spacing.sm },
  subtitle: { ...theme.typography.body },
  avatarWrap: { alignSelf: 'center', marginBottom: theme.spacing.xl, position: 'relative' },
  avatarOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: 50,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.primary.blue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  form: { gap: theme.spacing.md },
  button: { marginTop: theme.spacing.md },
});
