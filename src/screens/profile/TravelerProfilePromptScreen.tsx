/**
 * Rotta 'TravelerProfilePrompt' (stack Profilo, registrata da P0 in navigation/revenueRoutes.tsx).
 * SPEC §10 n. 9: il viaggiatore che ha ancora il nome di default (la parte dell'email prima di "@",
 * messo da handle_new_user) o nessun nome riceve UNA volta la richiesta di completare il profilo:
 * nome e cognome e, se vuole, una foto. Si può saltare ("Più tardi").
 *
 * Salvataggio solo dalle API del sito (mai update diretti su `profiles`):
 *  - foto → AuthService.uploadAvatar (POST /api/upload/cloudinary + /api/profile/update)
 *  - nome → ProfilesService.updateOwnProfile({ full_name }) (POST /api/profile/update)
 *
 * La schermata segna da sola "già mostrata" (AsyncStorage, per utente) appena si apre, così il
 * Profilo non la riapre. Gli helper esportati servono al Profilo per decidere se aprirla.
 */

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { Avatar, Button, Input } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { useRevenueT } from '../../i18n/revenue';
import { AuthService } from '../../services/auth.service';
import { ProfilesService } from '../../services/profiles.service';
import { theme } from '../../theme';
import type { UserProfile } from '../../types';
import type { RevenueScreenProps } from '../../types/navigation.revenue';
import { ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

const PROMPT_SEEN_KEY_PREFIX = 'nomadiqe.travelerProfilePrompt.';
const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 80;

function promptSeenKey(userId: string): string {
  return `${PROMPT_SEEN_KEY_PREFIX}${userId}`;
}

/**
 * Nome "di default": vuoto, troppo corto o uguale alla parte locale dell'email
 * (COALESCE(full_name, split_part(email, '@', 1)) di handle_new_user).
 */
export function isDefaultFullName(fullName: string | null | undefined, email: string | null | undefined): boolean {
  const name = String(fullName ?? '').trim();
  if (name.length < MIN_NAME_LENGTH) return true;
  const local = String(email ?? '').split('@')[0]?.trim().toLowerCase() ?? '';
  return local.length > 0 && name.toLowerCase() === local;
}

/** true se il profilo è di un viaggiatore con il nome di default (vedi isDefaultFullName). */
export function shouldOpenTravelerProfilePrompt(
  profile: Pick<UserProfile, 'role' | 'full_name' | 'email'> | null | undefined,
  email?: string | null
): boolean {
  if (!profile) return false;
  if (String(profile.role ?? '').trim().toLowerCase() !== 'traveler') return false;
  return isDefaultFullName(profile.full_name, email ?? profile.email ?? null);
}

/** La richiesta è già stata mostrata a questo utente? (in caso di errore di lettura: sì, non insistere) */
export async function hasSeenTravelerProfilePrompt(userId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(promptSeenKey(userId))) === '1';
  } catch {
    return true;
  }
}

/** Segna la richiesta come mostrata (best-effort). */
export async function markTravelerProfilePromptShown(userId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(promptSeenKey(userId), '1');
  } catch {
    // Non bloccante: al massimo la richiesta ricompare una volta
  }
}

export default function TravelerProfilePromptScreen({ navigation }: RevenueScreenProps<'TravelerProfilePrompt'>) {
  const t = useRevenueT();
  const p = useBookingPalette();
  const { user, profile, refreshProfile } = useAuth();

  const email = user?.email ?? profile?.email ?? null;
  const [fullName, setFullName] = useState<string>(() =>
    isDefaultFullName(profile?.full_name, email) ? '' : String(profile?.full_name ?? '')
  );
  const [nameError, setNameError] = useState<string | undefined>();
  const [avatarUri, setAvatarUri] = useState<string | null>(profile?.avatar_url ?? null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const userId = user?.id ?? null;

  // Aperta = mostrata: il Profilo non la riapre più
  useEffect(() => {
    if (userId) void markTravelerProfilePromptShown(userId);
  }, [userId]);

  const close = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  const pickImage = async () => {
    if (!userId || uploading) return;
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(t('onboarding.travelerProfilePromptTitle'), t('onboarding.photoPermission'));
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
      // Cloudinary via sito + avatar_url salvato con /api/profile/update
      const url = await AuthService.uploadAvatar(userId, result.assets[0].uri);
      setAvatarUri(url);
    } catch (err) {
      console.warn('[traveler-prompt] foto non caricata:', (err as Error)?.message);
      Alert.alert(t('onboarding.travelerProfilePromptTitle'), t('onboarding.travelerProfilePromptPhotoError'));
    } finally {
      setUploading(false);
    }
  };

  const onSave = async () => {
    const name = fullName.trim().replace(/\s+/g, ' ');
    if (name.length < MIN_NAME_LENGTH || isDefaultFullName(name, email)) {
      setNameError(t('onboarding.travelerProfilePromptNameInvalid'));
      return;
    }
    setSaving(true);
    try {
      await ProfilesService.updateOwnProfile({ full_name: name.slice(0, MAX_NAME_LENGTH) });
      await refreshProfile();
      Alert.alert(t('onboarding.travelerProfilePromptTitle'), t('onboarding.travelerProfilePromptSaved'));
      close();
    } catch (err) {
      console.warn('[traveler-prompt] nome non salvato:', (err as Error)?.message);
      Alert.alert(t('onboarding.travelerProfilePromptTitle'), t('onboarding.travelerProfilePromptError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader
        title={t('onboarding.travelerProfilePromptTitle')}
        onBack={close}
        right={
          <TouchableOpacity onPress={close} hitSlop={8} accessibilityRole="button" disabled={saving}>
            <Text style={[styles.skip, { color: theme.colors.primary.blue }]}>{t('onboarding.travelerProfilePromptSkip')}</Text>
          </TouchableOpacity>
        }
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={bookingStyles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={[styles.intro, { color: p.secondary }]}>{t('onboarding.travelerProfilePromptIntro')}</Text>

          <TouchableOpacity
            onPress={pickImage}
            disabled={uploading || saving}
            style={styles.avatarWrap}
            accessibilityRole="button"
            accessibilityLabel={avatarUri ? t('onboarding.travelerProfilePromptChangePhoto') : t('onboarding.travelerProfilePromptPhoto')}
          >
            <Avatar uri={avatarUri} size={96} />
            {uploading ? (
              <View style={styles.avatarOverlay}>
                <ActivityIndicator size="small" color="#fff" />
              </View>
            ) : (
              <View style={styles.avatarBadge}>
                <Ionicons name="camera" size={18} color="#fff" />
              </View>
            )}
          </TouchableOpacity>
          <Text style={[styles.photoLabel, { color: theme.colors.primary.blue }]} onPress={pickImage}>
            {avatarUri ? t('onboarding.travelerProfilePromptChangePhoto') : t('onboarding.travelerProfilePromptPhoto')}
          </Text>

          <Input
            label={t('onboarding.travelerProfilePromptName')}
            placeholder={t('onboarding.travelerProfilePromptNamePlaceholder')}
            value={fullName}
            onChangeText={(v) => {
              setFullName(v);
              if (nameError) setNameError(undefined);
            }}
            error={nameError}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            maxLength={MAX_NAME_LENGTH}
            returnKeyType="done"
            onSubmitEditing={() => {
              void onSave();
            }}
          />

          <Button
            onPress={() => {
              void onSave();
            }}
            loading={saving}
            disabled={saving || uploading}
            size="lg"
            style={styles.saveButton}
          >
            {t('onboarding.travelerProfilePromptSave')}
          </Button>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  skip: { ...theme.typography.subheadline, fontWeight: '600' },
  intro: {
    ...theme.typography.body,
    marginTop: theme.spacing.sm,
    marginBottom: theme.spacing.xl,
  },
  avatarWrap: { alignSelf: 'center', position: 'relative' },
  avatarOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: 48,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: theme.colors.primary.blue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoLabel: {
    ...theme.typography.subheadline,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: theme.spacing.sm,
    marginBottom: theme.spacing.xl,
  },
  saveButton: { marginTop: theme.spacing.lg },
});
