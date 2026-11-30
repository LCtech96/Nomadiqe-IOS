/**
 * Create Post Screen
 * Pubblica un post nel feed come il sito (components/create-post-dialog.tsx):
 * - possono pubblicare Jolly, Creator verificati e Host abilitati (permissions.createPost)
 * - foto (max 5) caricate su Cloudinary via POST /api/upload/cloudinary: se un upload
 *   fallisce il post NON viene creato (niente post senza le foto scelte)
 * - insert su `posts` con le colonne di produzione e approval_status 'pending':
 *   il post compare nel feed dopo l'approvazione dell'admin (lo si dice all'utente)
 * - Creator e Host scelgono il pubblico dell'offerta (target_audience: host | jolly | all)
 * - nessun punto assegnato dal client (li assegna il server all'approvazione)
 * Fase 2: video dei post (il sito applica il limite giornaliero via /api/video/*).
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  TextInput,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import { Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useI18n } from '../../contexts/I18nContext';
import { theme } from '../../theme';
import { PostsService, MAX_POST_IMAGES } from '../../services/posts.service';
import type { PostTargetAudience } from '../../types';
import type { RootStackScreenProps } from '../../types/navigation';

/** Foto scelta dalla galleria (mimeType/fileName servono all'upload multipart). */
interface PickedImage {
  uri: string;
  mimeType?: string | null;
  fileName?: string | null;
}

const TARGET_AUDIENCE_OPTIONS: { value: PostTargetAudience; label: string }[] = [
  { value: 'host', label: 'Solo Host' },
  { value: 'jolly', label: 'Solo Jolly' },
  { value: 'all', label: 'Tutti' },
];

function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const m = String((err as { message: unknown }).message || '');
    if (m) return m;
  }
  return fallback;
}

export default function CreatePostScreen({
  navigation,
}: RootStackScreenProps<'CreatePost'>) {
  const { user, profile, permissions } = useAuth();
  const { isDark } = useTheme();
  const { t } = useI18n();
  const [description, setDescription] = useState('');
  const [images, setImages] = useState<PickedImage[]>([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  const role = profile?.role ?? null;
  const canPublish = permissions.createPost && PostsService.canRolePublish(role);
  const usesTargetAudience = PostsService.roleUsesTargetAudience(role);
  const autoApproved = PostsService.isAutoApproved(role, user?.email ?? profile?.email ?? null);
  const [targetAudience, setTargetAudience] = useState<PostTargetAudience>(
    PostsService.defaultTargetAudience(role)
  );

  // Pubblico predefinito come sul sito (host → tutti, creator → solo host)
  useEffect(() => {
    setTargetAudience(PostsService.defaultTargetAudience(role));
  }, [role]);

  // Ruolo non abilitato (la tab "+" è già nascosta: protezione in più, avviso una sola volta)
  const blockedAlertShown = useRef(false);
  useEffect(() => {
    if (!profile || canPublish || blockedAlertShown.current) return;
    blockedAlertShown.current = true;
    Alert.alert(
      'Non disponibile',
      'Solo Host, Jolly e Creator approvati possono pubblicare offerte di collaborazione nel feed.',
      [{ text: 'OK', onPress: () => navigation.goBack() }]
    );
  }, [profile, canPublish, navigation]);

  const backgroundColor = isDark
    ? theme.colors.dark.background
    : theme.colors.light.background;
  const textColor = isDark
    ? theme.colors.dark.label
    : theme.colors.light.label;
  const secondaryColor = isDark
    ? theme.colors.dark.secondaryLabel
    : theme.colors.light.secondaryLabel;
  const placeholderColor = isDark
    ? theme.colors.dark.tertiaryLabel
    : theme.colors.light.tertiaryLabel;
  const insets = useSafeAreaInsets();

  const pickImage = async () => {
    if (images.length >= MAX_POST_IMAGES) {
      Alert.alert('Limite raggiunto', `Puoi caricare massimo ${MAX_POST_IMAGES} immagini.`);
      return;
    }
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permesso necessario', 'Abilita l\'accesso alla galleria per aggiungere una foto.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });
    const asset = !result.canceled ? result.assets[0] : undefined;
    if (asset) {
      setImages((prev) =>
        prev.length >= MAX_POST_IMAGES
          ? prev
          : [...prev, { uri: asset.uri, mimeType: asset.mimeType ?? null, fileName: asset.fileName ?? null }]
      );
    }
  };

  const removeImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handlePublish = async () => {
    const trimmed = description.trim();
    if (!trimmed && images.length === 0) {
      Alert.alert('Contenuto richiesto', 'Inserisci almeno un testo o un\'immagine.');
      return;
    }
    if (!user || !canPublish) return;
    setLoading(true);
    try {
      // 1. Foto su Cloudinary: al primo errore ci si ferma senza creare il post
      const imageUrls: string[] = [];
      for (let i = 0; i < images.length; i++) {
        setProgress(
          images.length > 1 ? `Caricamento foto ${i + 1} di ${images.length}…` : 'Caricamento foto…'
        );
        try {
          imageUrls.push(await PostsService.uploadPostImage(images[i].uri, images[i]));
        } catch (uploadError) {
          console.error('Upload immagine post:', uploadError);
          Alert.alert(
            'Caricamento foto non riuscito',
            `${errorMessage(uploadError, 'Errore di caricamento')}.\nIl post non è stato pubblicato: riprova.`
          );
          return;
        }
      }

      // 2. Post (stesse colonne del sito)
      setProgress('Pubblicazione…');
      await PostsService.createPost({
        authorId: user.id,
        role,
        email: user.email ?? profile?.email ?? null,
        content: trimmed,
        images: imageUrls,
        targetAudience: usesTargetAudience ? targetAudience : undefined,
      });

      Alert.alert(
        autoApproved ? 'Pubblicato' : t('createPost.pendingTitle'),
        autoApproved ? 'L\'offerta è ora visibile nel feed Home.' : t('createPost.pendingMessage'),
        [{ text: 'OK', onPress: () => navigation.goBack() }]
      );
    } catch (e: unknown) {
      Alert.alert('Errore', errorMessage(e, 'Errore durante la pubblicazione'));
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor }]} edges={['top']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboard}
      >
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + theme.spacing.md }]}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.cancelButton}
            hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
            activeOpacity={0.7}
            disabled={loading}
          >
            <Text style={[styles.cancelText, { color: theme.colors.primary.blue }]}>
              Annulla
            </Text>
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: textColor }]}>Nuovo post</Text>
          <View style={styles.headerRight} />
        </View>

        {/* Banner: moderazione admin prima della pubblicazione */}
        {autoApproved ? (
          <View style={[styles.visibilityBanner, { backgroundColor: 'rgba(52,199,89,0.12)', borderColor: 'rgba(52,199,89,0.4)' }]}>
            <Ionicons name="globe-outline" size={16} color="#34C759" />
            <Text style={[styles.visibilityBannerText, { color: '#34C759' }]}>
              Il post sarà pubblicato subito nel feed Home.
            </Text>
          </View>
        ) : (
          <View style={[styles.visibilityBanner, { backgroundColor: 'rgba(255,165,0,0.12)', borderColor: 'rgba(255,165,0,0.4)' }]}>
            <Ionicons name="time-outline" size={16} color="#F5A623" />
            <Text style={[styles.visibilityBannerText, { color: '#F5A623' }]}>
              {t('createPost.creatorJollyPublicHint')}
            </Text>
          </View>
        )}

        <ScrollView
          style={styles.formScroll}
          contentContainerStyle={styles.formScrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Pubblico dell'offerta (creator/host, come sul sito) */}
          {usesTargetAudience && (
            <View style={[styles.audienceBox, { borderColor: placeholderColor }]}>
              <Text style={[styles.audienceTitle, { color: textColor }]}>Visibilità dell'offerta</Text>
              <Text style={[styles.audienceHint, { color: secondaryColor }]}>
                Scegli a chi mostrare questa offerta nel feed Home.
              </Text>
              <View style={styles.audienceRow}>
                {TARGET_AUDIENCE_OPTIONS.map((opt) => {
                  const selected = targetAudience === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.audienceChip,
                        { borderColor: selected ? theme.colors.primary.blue : placeholderColor },
                        selected && { backgroundColor: theme.colors.primary.blue },
                      ]}
                      onPress={() => setTargetAudience(opt.value)}
                      disabled={loading}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.audienceChipText,
                          { color: selected ? '#fff' : textColor },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          <TextInput
            style={[styles.input, { color: textColor }]}
            placeholder="Scrivi una descrizione..."
            placeholderTextColor={placeholderColor}
            value={description}
            onChangeText={setDescription}
            multiline
            textAlignVertical="top"
            blurOnSubmit={false}
            editable={!loading}
          />

          {images.length === 0 ? (
            <TouchableOpacity
              style={[styles.addPhoto, { borderColor: placeholderColor }]}
              onPress={pickImage}
              disabled={loading}
            >
              <Ionicons name="image-outline" size={40} color={placeholderColor} />
              <Text style={[styles.addPhotoText, { color: placeholderColor }]}>
                Aggiungi foto
              </Text>
            </TouchableOpacity>
          ) : (
            <>
              <View style={styles.imagesGrid}>
                {images.map((img, index) => (
                  <View key={`${img.uri}-${index}`} style={styles.thumbWrap}>
                    <Image source={{ uri: img.uri }} style={styles.thumb} />
                    {!loading && (
                      <TouchableOpacity
                        style={styles.removeImage}
                        onPress={() => removeImage(index)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="close-circle" size={24} color={theme.colors.error} />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
                {images.length < MAX_POST_IMAGES && (
                  <TouchableOpacity
                    style={[styles.thumbWrap, styles.addThumb, { borderColor: placeholderColor }]}
                    onPress={pickImage}
                    disabled={loading}
                  >
                    <Ionicons name="add" size={28} color={placeholderColor} />
                  </TouchableOpacity>
                )}
              </View>
              <Text style={[styles.imagesCount, { color: secondaryColor }]}>
                {images.length}/{MAX_POST_IMAGES} foto
              </Text>
            </>
          )}
        </ScrollView>

        <View style={styles.footer}>
          {progress ? (
            <Text style={[styles.progressText, { color: secondaryColor }]}>{progress}</Text>
          ) : null}
          <Button
            onPress={handlePublish}
            loading={loading}
            disabled={loading || !canPublish}
            size="lg"
            style={styles.publishBtn}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : autoApproved ? (
              'Pubblica'
            ) : (
              t('createPost.publishButton')
            )}
          </Button>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  keyboard: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: theme.spacing.md,
  },
  cancelButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: theme.spacing.sm,
  },
  cancelText: { ...theme.typography.body, fontWeight: '600' },
  headerTitle: { ...theme.typography.headline, fontWeight: '700' },
  headerRight: { width: 60 },
  formScroll: {
    flex: 1,
  },
  formScrollContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: theme.spacing.xl,
  },
  audienceBox: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.sm,
    marginTop: theme.spacing.sm,
  },
  audienceTitle: { ...theme.typography.subheadline, fontWeight: '600' },
  audienceHint: { ...theme.typography.caption1, marginTop: 2 },
  audienceRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.sm,
  },
  audienceChip: {
    flex: 1,
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    paddingVertical: theme.spacing.sm,
    alignItems: 'center',
  },
  audienceChipText: { ...theme.typography.subheadline, fontWeight: '600' },
  input: {
    ...theme.typography.body,
    minHeight: Platform.OS === 'ios' ? 120 : 100,
    maxHeight: 200,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  imagesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  thumbWrap: {
    width: '31%',
    aspectRatio: 4 / 3,
    position: 'relative',
  },
  thumb: {
    width: '100%',
    height: '100%',
    borderRadius: theme.borderRadius.md,
  },
  addThumb: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: theme.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeImage: {
    position: 'absolute',
    top: 4,
    right: 4,
  },
  imagesCount: { ...theme.typography.caption1, marginTop: theme.spacing.sm },
  addPhoto: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing['2xl'],
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhotoText: { ...theme.typography.subheadline, marginTop: theme.spacing.sm },
  footer: {
    padding: theme.spacing.screenPadding,
  },
  progressText: {
    ...theme.typography.caption1,
    textAlign: 'center',
    marginBottom: theme.spacing.sm,
  },
  publishBtn: { width: '100%' },
  visibilityBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginHorizontal: theme.spacing.screenPadding,
    marginBottom: theme.spacing.sm,
    padding: theme.spacing.sm,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
  },
  visibilityBannerText: {
    ...theme.typography.caption1,
    flex: 1,
    lineHeight: 16,
  },
});
