/**
 * Video Instagram del creator per il profilo (porting di components/admin/creator-videos-review.tsx).
 *
 *  - GET  /api/admin/creator-videos?creatorId=<uuid> → link inseriti dal creator con stato
 *    e video già importato.
 *  - POST /api/admin/creator-videos { id, action } → approve (scarica il video da Instagram
 *    se manca e lo rende visibile), reject (lo nasconde), retry (riscarica senza approvare),
 *    set_video + videoUrl (video caricato a mano). Se il download fallisce: 502 importFailed.
 *  - POST /api/admin/creator-videos/upload-url { id } → { path, token, publicUrl }: l'MP4
 *    scelto dalla galleria va direttamente su Supabase Storage (bucket "uploads") con
 *    uploadToSignedUrl, poi si chiama set_video con publicUrl (stesso flusso del sito).
 *
 * L'app non ha un lettore video: "Guarda video" apre il file nel browser integrato.
 * Esportato anche per altre schermate admin (es. scheda utente creator).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import { theme } from '../../../theme';
import { supabase } from '../../../services/supabase';
import { isApiError } from '../../../services/api';
import { adminGet, adminPost, asArray, errorMessage, isAbortError } from '../../../services/admin.service';
import { resolveMediaUrl } from '../../../services/explore.service';
import {
  AdminBadge,
  AdminButton,
  AdminError,
  AdminLoading,
  AdminSection,
  openInBrowser,
  useAdminPalette,
  useIsAdmin,
  type AdminTone,
} from '../components/AdminUI';

export interface CreatorVideo {
  id: string;
  creator_id?: string;
  instagram_url: string;
  video_url: string | null;
  status: string;
  import_error: string | null;
  sort_order?: number | null;
  created_at?: string | null;
  reviewed_at?: string | null;
}

type VideoAction = 'approve' | 'reject' | 'retry' | 'set_video';
type BusyKind = VideoAction | 'upload';

/** L'import da Instagram può richiedere decine di secondi (maxDuration 60 sul sito). */
const IMPORT_TIMEOUT_MS = 90_000;

const VIDEO_STATUS: Record<string, { label: string; tone: AdminTone }> = {
  pending: { label: 'Da approvare', tone: 'warning' },
  approved: { label: 'Visibile sul profilo', tone: 'success' },
  rejected: { label: 'Nascosto', tone: 'neutral' },
};

const DONE_MESSAGE: Record<VideoAction, string> = {
  approve: 'Video approvato e visibile sul profilo',
  reject: 'Video nascosto dal profilo',
  retry: 'Video aggiornato',
  set_video: 'Video aggiornato',
};

export function CreatorVideosReview({ creatorId }: { creatorId: string }) {
  const p = useAdminPalette();
  const isAdmin = useIsAdmin();
  const [videos, setVideos] = useState<CreatorVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ id: string; kind: BusyKind } | null>(null);
  const mounted = useRef(true);
  const reqId = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!isAdmin || !creatorId) {
      setLoading(false);
      return;
    }
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await adminGet<{ videos?: unknown }>('/api/admin/creator-videos', { creatorId });
      if (!mounted.current || id !== reqId.current) return;
      setVideos(asArray<CreatorVideo>(res?.videos));
    } catch (err) {
      if (!mounted.current || id !== reqId.current || isAbortError(err)) return;
      setError(errorMessage(err, 'Impossibile caricare i video.'));
    } finally {
      if (mounted.current && id === reqId.current) setLoading(false);
    }
  }, [creatorId, isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (video: CreatorVideo, action: VideoAction, videoUrl?: string): Promise<void> => {
    setBusy({ id: video.id, kind: action });
    try {
      const res = await adminPost<{ video?: CreatorVideo | null }>(
        '/api/admin/creator-videos',
        videoUrl ? { id: video.id, action, videoUrl } : { id: video.id, action },
        action === 'approve' || action === 'retry' ? { timeoutMs: IMPORT_TIMEOUT_MS } : undefined
      );
      const updated = res?.video;
      if (mounted.current && updated) {
        setVideos((prev) => prev.map((x) => (x.id === video.id ? { ...x, ...updated } : x)));
      }
      Alert.alert(DONE_MESSAGE[action]);
    } catch (err) {
      if (isAbortError(err)) return;
      const data = isApiError(err) ? (err.data as { importFailed?: boolean; error?: string } | undefined) : undefined;
      if (data?.importFailed) {
        // Mostra subito l'errore di import sulla card (come il sito)
        if (mounted.current) {
          setVideos((prev) =>
            prev.map((x) => (x.id === video.id ? { ...x, import_error: data.error ?? x.import_error } : x))
          );
        }
        Alert.alert('Download da Instagram non riuscito', data.error || 'Operazione non riuscita');
      } else {
        Alert.alert('Errore', errorMessage(err, 'Operazione non riuscita'));
      }
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  /** Caricamento manuale dell'MP4 quando il download da Instagram non riesce. */
  const uploadManual = async (video: CreatorVideo) => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permesso necessario', 'Abilita l\'accesso alla galleria per scegliere il video.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      allowsEditing: false,
      quality: 1,
      // iOS: il percorso firmato termina in .mp4 e il video va riprodotto anche su Chrome/Android,
      // quindi si esporta sempre un MP4 H.264 invece del .mov originale (spesso HEVC).
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      videoExportPreset: ImagePicker.VideoExportPreset.H264_1920x1080,
    });
    const asset = !result.canceled ? result.assets[0] : undefined;
    if (!asset) return;

    setBusy({ id: video.id, kind: 'upload' });
    let publicUrl = '';
    try {
      const signed = await adminPost<{ path?: string; token?: string; publicUrl?: string }>(
        '/api/admin/creator-videos/upload-url',
        { id: video.id }
      );
      if (!signed?.path || !signed.token || !signed.publicUrl) {
        throw new Error('URL di caricamento non disponibile');
      }
      // Su iOS il picker ha già esportato un MP4 H.264 (videoExportPreset sopra)
      const mime = Platform.OS === 'ios' ? 'video/mp4' : asset.mimeType || 'video/mp4';
      const form = new FormData();
      // React Native: file come { uri, name, type } (letto dal disco dal livello di rete)
      form.append('', { uri: asset.uri, name: `video-${video.id}.mp4`, type: mime });
      const { error: uploadError } = await supabase.storage
        .from('uploads')
        .uploadToSignedUrl(signed.path, signed.token, form, { contentType: mime });
      if (uploadError) throw uploadError;
      publicUrl = signed.publicUrl;
    } catch (err) {
      if (mounted.current) setBusy(null);
      if (!isAbortError(err)) Alert.alert('Errore', errorMessage(err, 'Caricamento del video non riuscito'));
      return;
    }
    await act(video, 'set_video', publicUrl);
  };

  const confirmThen = (title: string, message: string, label: string, run: () => void, destructive = false) => {
    Alert.alert(title, message, [
      { text: 'Annulla', style: 'cancel' },
      { text: label, style: destructive ? 'destructive' : 'default', onPress: run },
    ]);
  };

  return (
    <AdminSection
      title="Video Instagram per il profilo"
      subtitle="All'approvazione il video viene scaricato da Instagram. Gli utenti vedono solo il video, mai il link."
      icon="videocam-outline"
    >
      {loading && videos.length === 0 ? (
        <AdminLoading inline text="Caricamento video…" />
      ) : error && videos.length === 0 ? (
        <AdminError title="Video non caricati" message={error} onRetry={() => void load()} style={styles.compact} />
      ) : videos.length === 0 ? (
        <Text style={[styles.empty, { color: p.secondary }]}>Nessun link video inserito.</Text>
      ) : (
        videos.map((video, idx) => {
          const info = VIDEO_STATUS[video.status] ?? { label: video.status, tone: 'neutral' as AdminTone };
          const isBusy = busy?.id === video.id;
          const disabled = busy !== null;
          return (
            <View
              key={video.id}
              style={[
                styles.video,
                idx < videos.length - 1 && { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth },
              ]}
            >
              <View style={styles.videoTop}>
                <Text
                  style={[styles.link, { color: p.accent }]}
                  numberOfLines={2}
                  onPress={() => void openInBrowser(video.instagram_url)}
                  suppressHighlighting
                >
                  {video.instagram_url}
                </Text>
                <AdminBadge label={info.label} tone={info.tone} />
              </View>
              {video.video_url ? (
                <AdminButton
                  label="Guarda video"
                  icon="play-circle-outline"
                  variant="soft"
                  tone="primary"
                  size="sm"
                  onPress={() => void openInBrowser(resolveMediaUrl(video.video_url))}
                  style={styles.watch}
                />
              ) : (
                <Text style={[styles.note, { color: p.secondary }]}>
                  Video non ancora scaricato: verrà scaricato all'approvazione.
                </Text>
              )}
              {video.import_error ? (
                <Text style={[styles.note, { color: theme.colors.error }]}>
                  Download da Instagram non riuscito: {video.import_error}
                </Text>
              ) : null}
              <View style={styles.actions}>
                {video.status !== 'approved' ? (
                  <AdminButton
                    label="Approva"
                    icon="checkmark"
                    tone="success"
                    size="sm"
                    loading={isBusy && busy?.kind === 'approve'}
                    disabled={disabled}
                    onPress={() =>
                      confirmThen(
                        'Approvare il video?',
                        'Il video viene scaricato da Instagram (se serve) e mostrato sul profilo del creator.',
                        'Approva',
                        () => void act(video, 'approve')
                      )
                    }
                    style={styles.actionBtn}
                  />
                ) : null}
                {video.status !== 'rejected' ? (
                  <AdminButton
                    label="Nascondi"
                    icon="eye-off-outline"
                    tone="error"
                    variant="outline"
                    size="sm"
                    loading={isBusy && busy?.kind === 'reject'}
                    disabled={disabled}
                    onPress={() =>
                      confirmThen(
                        'Nascondere il video?',
                        'Il video non sarà più visibile sul profilo del creator.',
                        'Nascondi',
                        () => void act(video, 'reject'),
                        true
                      )
                    }
                    style={styles.actionBtn}
                  />
                ) : null}
                <AdminButton
                  label="Riscarica da Instagram"
                  icon="refresh-outline"
                  tone="neutral"
                  variant="soft"
                  size="sm"
                  loading={isBusy && busy?.kind === 'retry'}
                  disabled={disabled}
                  onPress={() => void act(video, 'retry')}
                  style={styles.actionBtn}
                />
                <AdminButton
                  label="Carica video a mano"
                  icon="cloud-upload-outline"
                  tone="neutral"
                  variant="soft"
                  size="sm"
                  loading={isBusy && (busy?.kind === 'upload' || busy?.kind === 'set_video')}
                  disabled={disabled}
                  onPress={() => void uploadManual(video)}
                  style={styles.actionBtn}
                />
              </View>
            </View>
          );
        })
      )}
    </AdminSection>
  );
}

const styles = StyleSheet.create({
  compact: { paddingVertical: theme.spacing.lg },
  empty: { ...theme.typography.footnote, paddingVertical: theme.spacing.sm },
  video: { paddingVertical: theme.spacing.md },
  videoTop: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
  link: { ...theme.typography.footnote, flex: 1, textDecorationLine: 'underline' },
  watch: { alignSelf: 'flex-start', marginTop: theme.spacing.sm },
  note: { ...theme.typography.caption1, marginTop: theme.spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginTop: theme.spacing.md },
  actionBtn: { flexGrow: 1 },
});
