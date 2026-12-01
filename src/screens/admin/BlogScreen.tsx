/**
 * Admin · Blog pagina iniziale
 *
 * Porting di components/admin/homepage-blog-panel.tsx del sito.
 * - GET    /api/admin/homepage-blog        → { posts: [{ id, title, description, media_url, media_type, created_at }] }
 * - POST   /api/admin/homepage-blog        multipart: title, description, media_type ('image'|'video'), file?
 *                                          → { post } (il file viene caricato nello storage dal server)
 * - DELETE /api/admin/homepage-blog/{id}   → { success: true }
 *
 * Come sul sito: modulo "nuovo post" (titolo, descrizione con eventuale link, tipo di media,
 * foto o video facoltativo dalla galleria) ed elenco dei post pubblicati con eliminazione.
 * I post sono pubblici: compaiono nella pagina iniziale del sito (app/page.tsx via /api/blog).
 * La modifica di un post esistente non è disponibile: il sito non ha un'API per farlo.
 */

import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import {
  adminDelete,
  adminGet,
  adminPost,
  adminWebUrl,
  asArray,
  errorMessage,
  formatAdminDateTime,
} from '../../services/admin.service';
import { resolveMediaUrl } from '../../services/explore.service';
import type { AdminRouteProps } from '../../types/navigation';
import { theme } from '../../theme';
import {
  AdminButton,
  AdminEmpty,
  AdminError,
  AdminImage,
  AdminLoading,
  AdminNotice,
  AdminScreen,
  AdminSection,
  AdminSegmented,
  confirmAlert,
  openInBrowser,
  useAdminList,
  useAdminPalette,
  type AdminSegmentOption,
} from './components/AdminUI';
import { formatFileSize, growthStyles, hapticSuccess } from './growth-system/shared';

interface BlogPost {
  id: string;
  title: string;
  description: string;
  media_url: string | null;
  media_type: string | null;
  created_at: string | null;
}

type MediaType = 'image' | 'video';

const MEDIA_OPTIONS: ReadonlyArray<AdminSegmentOption<MediaType>> = [
  { value: 'image', label: 'Immagine' },
  { value: 'video', label: 'Video' },
];

/** Oltre questa dimensione il server (funzioni Vercel, ~4,5 MB per richiesta) può rifiutare l'upload. */
const SAFE_UPLOAD_BYTES = 4 * 1024 * 1024;

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 5000;

/** Estensioni accettate dal server (homepage-blog/route.ts). */
const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/ogg': 'ogg',
};

/** Nome e tipo del file da inviare in multipart (React Native: { uri, name, type }). */
function fileForUpload(asset: ImagePicker.ImagePickerAsset, kind: MediaType): { uri: string; name: string; type: string } {
  const fallbackMime = kind === 'video' ? 'video/mp4' : 'image/jpeg';
  let mime = (asset.mimeType || '').toLowerCase();
  let ext = MIME_TO_EXT[mime];
  if (!ext) {
    // Ripiego: estensione dell'URI locale
    const fromUri = (asset.uri.split('?')[0].split('.').pop() || '').toLowerCase();
    const match = Object.keys(MIME_TO_EXT).find((m) => MIME_TO_EXT[m] === (fromUri === 'jpeg' ? 'jpg' : fromUri));
    if (match) {
      mime = match;
      ext = MIME_TO_EXT[match];
    } else {
      mime = mime || fallbackMime;
      ext = kind === 'video' ? 'mp4' : 'jpg';
    }
  }
  return { uri: asset.uri, name: `blog-${Date.now()}.${ext}`, type: mime };
}

function mediaUri(url?: string | null): string {
  if (!url) return '';
  return resolveMediaUrl(url) || url;
}

export default function BlogScreen(_props: AdminRouteProps<'AdminBlog'>) {
  const p = useAdminPalette();

  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList<BlogPost[]>(async () => {
    const res = await adminGet<{ posts?: unknown }>('/api/admin/homepage-blog');
    return asArray<BlogPost>(res?.posts).filter((post) => post && post.id);
  });

  // Modulo "nuovo post"
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mediaType, setMediaType] = useState<MediaType>('image');
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const posts = data ?? [];
  const canSubmit = !submitting && title.trim().length > 0 && description.trim().length > 0;

  const changeMediaType = (next: MediaType) => {
    setMediaType(next);
    // Il file scelto deve corrispondere al tipo selezionato
    if (asset && (asset.type === 'video') !== (next === 'video')) setAsset(null);
  };

  const pickMedia = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Permesso necessario', 'Abilita l\'accesso alla galleria nelle impostazioni per scegliere il file.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: mediaType === 'video' ? ['videos'] : ['images'],
        allowsEditing: false,
        allowsMultipleSelection: false,
        quality: 0.8,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
        // Formato compatibile con il web (JPEG / H.264) invece di HEIC/HEVC
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      const picked = !result.canceled ? result.assets[0] : undefined;
      if (picked) setAsset(picked);
    } catch {
      Alert.alert('Errore', 'Impossibile aprire la galleria. Controlla i permessi delle foto.');
    }
  };

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setAsset(null);
  };

  const doSubmit = async () => {
    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    if (!cleanTitle || !cleanDescription) {
      Alert.alert('Campi obbligatori', 'Inserisci titolo e descrizione.');
      return;
    }
    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('title', cleanTitle);
      form.append('description', cleanDescription);
      form.append('media_type', mediaType);
      if (asset) form.append('file', fileForUpload(asset, mediaType));
      const res = await adminPost<{ post?: BlogPost }>('/api/admin/homepage-blog', form);
      hapticSuccess();
      const created = res?.post;
      if (created && created.id) {
        // Aggiornamento immediato dell'elenco, poi riallineamento con il server
        setData((prev) => [created, ...(prev ?? []).filter((x) => x.id !== created.id)]);
      }
      resetForm();
      Alert.alert('Post pubblicato', 'Il post è visibile nella pagina iniziale del sito.');
      void reload();
    } catch (err) {
      Alert.alert('Pubblicazione non riuscita', errorMessage(err, 'Pubblicazione fallita.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = () => {
    if (!canSubmit) {
      if (!submitting) Alert.alert('Campi obbligatori', 'Inserisci titolo e descrizione.');
      return;
    }
    const publish = () =>
      confirmAlert(
        'Pubblicare il post?',
        'Il post sarà subito visibile a tutti nella pagina iniziale del sito.',
        () => {
          void doSubmit();
        },
        { confirmLabel: 'Pubblica' }
      );
    if (asset?.fileSize && asset.fileSize > SAFE_UPLOAD_BYTES) {
      Alert.alert(
        'File molto pesante',
        `Il file pesa ${formatFileSize(asset.fileSize)}: il server potrebbe rifiutare file oltre ~4 MB. Per i video usa clip brevi o compresse.`,
        [
          { text: 'Annulla', style: 'cancel' },
          { text: 'Carica comunque', onPress: publish },
        ]
      );
      return;
    }
    publish();
  };

  const handleDelete = (post: BlogPost) => {
    confirmAlert(
      'Eliminare il post?',
      `"${post.title}" verrà rimosso dalla pagina iniziale del sito. L'operazione non si può annullare.`,
      () => {
        setDeletingId(post.id);
        adminDelete(`/api/admin/homepage-blog/${encodeURIComponent(post.id)}`)
          .then(() => {
            hapticSuccess();
            setData((prev) => (prev ?? []).filter((x) => x.id !== post.id));
            void reload();
          })
          .catch((err) => Alert.alert('Eliminazione non riuscita', errorMessage(err, 'Eliminazione fallita.')))
          .finally(() => setDeletingId(null));
      },
      { confirmLabel: 'Elimina', destructive: true }
    );
  };

  const renderSelectedMedia = () => {
    if (!asset) {
      return (
        <TouchableOpacity
          onPress={() => {
            void pickMedia();
          }}
          disabled={submitting}
          activeOpacity={0.7}
          style={[styles.pickBox, { borderColor: p.border, backgroundColor: p.inputBg }]}
          accessibilityRole="button"
          accessibilityLabel={mediaType === 'video' ? 'Scegli un video' : 'Scegli un\'immagine'}
        >
          <Ionicons name={mediaType === 'video' ? 'videocam-outline' : 'image-outline'} size={26} color={p.accent} />
          <Text style={[styles.pickText, { color: p.accent }]}>
            {mediaType === 'video' ? 'Scegli un video dalla galleria' : 'Scegli un\'immagine dalla galleria'}
          </Text>
          <Text style={[growthStyles.hint, { color: p.tertiary }]}>Facoltativo</Text>
        </TouchableOpacity>
      );
    }
    const isVideo = asset.type === 'video' || mediaType === 'video';
    const info = [
      isVideo ? 'Video' : 'Immagine',
      formatFileSize(asset.fileSize),
      isVideo && asset.duration ? `${Math.round(asset.duration / 1000)} s` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <View style={[styles.selected, { backgroundColor: p.inputBg }]}>
        {isVideo ? (
          <View style={[styles.selectedThumb, styles.videoThumb, { backgroundColor: p.card }]}>
            <Ionicons name="play-circle" size={30} color={p.accent} />
          </View>
        ) : (
          <Image source={{ uri: asset.uri }} style={styles.selectedThumb} resizeMode="cover" />
        )}
        <View style={styles.selectedBody}>
          <Text style={[styles.selectedTitle, { color: p.text }]} numberOfLines={1}>
            {isVideo ? 'Video selezionato' : 'Immagine selezionata'}
          </Text>
          <Text style={[growthStyles.hint, { color: p.secondary }]} numberOfLines={1}>
            {info}
          </Text>
          <View style={styles.selectedActions}>
            <TouchableOpacity
              onPress={() => {
                void pickMedia();
              }}
              disabled={submitting}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={[styles.linkText, { color: p.accent }]}>Cambia</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setAsset(null)} disabled={submitting} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={[styles.linkText, { color: theme.colors.error }]}>Rimuovi</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  const renderPost = (post: BlogPost, index: number) => {
    const uri = mediaUri(post.media_url);
    const isVideo = post.media_type === 'video';
    const isExpanded = !!expanded[post.id];
    const deleting = deletingId === post.id;
    return (
      <View
        key={post.id}
        style={[
          styles.post,
          index < posts.length - 1 && { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth },
        ]}
      >
        {uri ? (
          isVideo ? (
            <TouchableOpacity
              onPress={() => {
                void openInBrowser(uri);
              }}
              activeOpacity={0.8}
              style={[styles.postThumb, styles.videoThumb, { backgroundColor: p.inputBg }]}
              accessibilityRole="button"
              accessibilityLabel="Guarda il video"
            >
              <Ionicons name="play-circle" size={28} color={p.accent} />
            </TouchableOpacity>
          ) : (
            <AdminImage uri={uri} size={64} radius={theme.borderRadius.lg} />
          )
        ) : (
          <View style={[styles.postThumb, styles.videoThumb, { backgroundColor: p.inputBg }]}>
            <Ionicons name="document-text-outline" size={24} color={p.tertiary} />
          </View>
        )}
        <View style={styles.postBody}>
          <Text style={[styles.postTitle, { color: p.text }]} numberOfLines={2} selectable>
            {post.title}
          </Text>
          <Text
            style={[styles.postDescription, { color: p.secondary }]}
            numberOfLines={isExpanded ? undefined : 3}
            onPress={() => setExpanded((prev) => ({ ...prev, [post.id]: !prev[post.id] }))}
          >
            {post.description}
          </Text>
          <Text style={[growthStyles.hint, styles.postMeta, { color: p.tertiary }]} numberOfLines={1}>
            {formatAdminDateTime(post.created_at)}
            {post.media_url ? ` · ${isVideo ? 'Video' : 'Immagine'}` : ' · Solo testo'}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => handleDelete(post)}
          disabled={deleting || deletingId !== null}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Elimina post"
          style={[styles.deleteBtn, { backgroundColor: `${theme.colors.error}14` }, deletingId !== null && !deleting && styles.dimmed]}
        >
          {deleting ? (
            <ActivityIndicator size="small" color={theme.colors.error} />
          ) : (
            <Ionicons name="trash-outline" size={18} color={theme.colors.error} />
          )}
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <AdminScreen
      title="Blog pagina iniziale"
      subtitle={data ? (posts.length === 1 ? '1 post pubblicato' : `${posts.length} post pubblicati`) : undefined}
      onRefresh={refresh}
      refreshing={refreshing}
      keyboardAvoiding
      rightAction={{
        icon: 'open-outline',
        label: 'Apri la pagina iniziale del sito',
        onPress: () => {
          void openInBrowser(adminWebUrl('/'));
        },
      }}
    >
      <Text style={[growthStyles.intro, { color: p.secondary }]}>
        I post compaiono nella pagina iniziale del sito. Titolo e descrizione sono indicizzabili dai motori di ricerca.
      </Text>

      <AdminSection title="Nuovo post" icon="add-circle-outline">
        <Text style={[styles.label, { color: p.secondary }]}>Titolo</Text>
        <TextInput
          value={title}
          onChangeText={(v) => setTitle(v.slice(0, TITLE_MAX))}
          placeholder="Titolo (indicizzabile)"
          placeholderTextColor={p.tertiary}
          editable={!submitting}
          returnKeyType="next"
          style={[styles.input, { color: p.text, backgroundColor: p.inputBg, borderColor: p.border }]}
        />
        <Text style={[styles.label, { color: p.secondary }]}>Descrizione</Text>
        <TextInput
          value={description}
          onChangeText={(v) => setDescription(v.slice(0, DESCRIPTION_MAX))}
          placeholder="Descrizione (indicizzabile, puoi includere un link https://...)"
          placeholderTextColor={p.tertiary}
          editable={!submitting}
          multiline
          textAlignVertical="top"
          style={[styles.input, styles.inputMultiline, { color: p.text, backgroundColor: p.inputBg, borderColor: p.border }]}
        />
        <Text style={[growthStyles.hint, styles.counter, { color: p.tertiary }]}>
          {description.length}/{DESCRIPTION_MAX}
        </Text>

        <Text style={[styles.label, { color: p.secondary }]}>Media (foto o video)</Text>
        <AdminSegmented options={MEDIA_OPTIONS} value={mediaType} onChange={changeMediaType} style={styles.mediaSegment} />
        {renderSelectedMedia()}

        <AdminButton
          label={submitting ? 'Pubblicazione…' : 'Pubblica post'}
          icon="cloud-upload-outline"
          onPress={handleSubmit}
          loading={submitting}
          disabled={!canSubmit}
          style={styles.submit}
        />
      </AdminSection>

      {!data && loading ? <AdminLoading text="Caricamento post…" /> : null}
      {!data && !loading && error ? (
        <AdminError
          message={error}
          onRetry={() => {
            void reload();
          }}
        />
      ) : null}
      {data && error ? (
        <AdminNotice tone="warning" title="Aggiornamento non riuscito" style={styles.notice}>
          {error}
        </AdminNotice>
      ) : null}

      {data ? (
        <AdminSection title={`Post pubblicati (${posts.length})`} icon="newspaper-outline" padded={posts.length === 0}>
          {posts.length === 0 ? (
            <AdminEmpty text="Nessun post" hint="Aggiungi il primo con il modulo qui sopra." icon="newspaper-outline" />
          ) : (
            posts.map((post, i) => renderPost(post, i))
          )}
        </AdminSection>
      ) : null}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  label: { ...theme.typography.footnote, fontWeight: '600', marginBottom: 6, marginTop: theme.spacing.sm },
  input: {
    ...theme.typography.body,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: theme.borderRadius.xl,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 10,
  },
  inputMultiline: { minHeight: 110, paddingTop: 10 },
  counter: { textAlign: 'right', marginTop: 4 },
  mediaSegment: { marginBottom: theme.spacing.sm },
  pickBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: theme.borderRadius.xl,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.lg,
    gap: 4,
  },
  pickText: { ...theme.typography.subheadline, fontWeight: '600' },
  selected: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.sm,
    gap: theme.spacing.md,
  },
  selectedThumb: { width: 64, height: 64, borderRadius: theme.borderRadius.lg },
  videoThumb: { alignItems: 'center', justifyContent: 'center' },
  selectedBody: { flex: 1, minWidth: 0 },
  selectedTitle: { ...theme.typography.subheadline, fontWeight: '600' },
  selectedActions: { flexDirection: 'row', gap: theme.spacing.lg, marginTop: 6 },
  linkText: { ...theme.typography.footnote, fontWeight: '600' },
  submit: { marginTop: theme.spacing.lg },
  notice: { marginBottom: theme.spacing.md },
  post: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md,
  },
  postThumb: { width: 64, height: 64, borderRadius: theme.borderRadius.lg },
  postBody: { flex: 1, minWidth: 0 },
  postTitle: { ...theme.typography.subheadline, fontWeight: '700' },
  postDescription: { ...theme.typography.footnote, marginTop: 2 },
  postMeta: { marginTop: 4 },
  deleteBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: { opacity: 0.4 },
});
