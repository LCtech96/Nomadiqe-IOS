/**
 * Griglia di immagini gestibile dall'admin (porting di ImageGrid + UploadButton di
 * components/admin/users-panel.tsx del sito).
 *
 *  - Tocco su una miniatura: viewer a schermo intero (AdminImage) con zoom.
 *  - X rossa: DELETE /api/admin/manage-images { entityType, entityId, field, imageUrl }
 *    → toglie l'immagine dall'array (e dallo storage se è un file "uploads").
 *  - Stella (solo se allowCover): PATCH /api/admin/manage-images → la porta in prima
 *    posizione (copertina).
 *  - "Aggiungi": foto dalla galleria → POST /api/admin/upload-image (multipart:
 *    file, entityType, entityId, field) → { url, newArray }.
 * Le URL mostrate passano da resolveMediaUrl (percorsi relativi / blob legacy), mentre alle
 * API si manda sempre l'URL originale salvata nel database.
 */

import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

import { theme } from '../../../theme';
import { adminDelete, adminPatch, adminPost, asArray, errorMessage } from '../../../services/admin.service';
import { resolveMediaUrl } from '../../../services/explore.service';
import { AdminImage, confirmAlert, useAdminPalette } from '../components/AdminUI';

export type ManagedEntityType = 'profile' | 'property' | 'creator_onboarding';

export interface ManagedImageGridProps {
  /** Titolo della griglia (es. "Foto struttura") */
  label: string;
  urls: ReadonlyArray<string>;
  /** Se entityType/entityId/field sono presenti l'admin può eliminare, aggiungere e (allowCover) scegliere la copertina */
  entityType?: ManagedEntityType;
  entityId?: string | null;
  field?: string;
  allowCover?: boolean;
  /** Notifica il nuovo array salvato sul server */
  onUrlsChange?: (urls: string[]) => void;
}

/** Miniature visibili prima di "Vedi tutte". */
const COLLAPSED_COUNT = 6;

/** Lato lungo massimo delle foto caricate (resta sotto il limite di ~4,5 MB per richiesta di Vercel). */
const UPLOAD_MAX_SIDE = 2048;

/**
 * Prepara la foto per l'upload: la riduce (lato lungo ≤ UPLOAD_MAX_SIDE) e la converte
 * sempre in JPEG, così sul sito non finiscono file HEIC che Chrome/Android non mostrano.
 * Se la conversione fallisce usa il file scelto (già JPEG grazie alla modalità Compatible).
 */
async function prepareUploadFile(
  asset: ImagePicker.ImagePickerAsset
): Promise<{ uri: string; name: string; type: string }> {
  const name = `admin-${Date.now()}.jpg`;
  try {
    const width = asset.width || 0;
    const height = asset.height || 0;
    const actions: ImageManipulator.Action[] = [];
    if (width > UPLOAD_MAX_SIDE || height > UPLOAD_MAX_SIDE) {
      actions.push({ resize: width >= height ? { width: UPLOAD_MAX_SIDE } : { height: UPLOAD_MAX_SIDE } });
    }
    const result = await ImageManipulator.manipulateAsync(asset.uri, actions, {
      compress: 0.82,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return { uri: result.uri, name, type: 'image/jpeg' };
  } catch {
    const mime = asset.mimeType || 'image/jpeg';
    const ext = (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    return { uri: asset.uri, name: asset.fileName || `admin-${Date.now()}.${ext}`, type: mime };
  }
}

type Busy = { kind: 'delete' | 'cover'; url: string } | { kind: 'upload' } | null;

export function ManagedImageGrid({
  label,
  urls: initialUrls,
  entityType,
  entityId,
  field,
  allowCover = false,
  onUrlsChange,
}: ManagedImageGridProps) {
  const p = useAdminPalette();
  const [urls, setUrls] = useState<string[]>(() => [...initialUrls]);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);

  // Riallinea quando cambiano davvero le URL ricevute (non a ogni render del genitore)
  const initialKey = initialUrls.join('|');
  useEffect(() => {
    setUrls([...initialUrls]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey]);

  const manageable = !!(entityType && entityId && field);

  const commit = (next: string[]) => {
    setUrls(next);
    onUrlsChange?.(next);
  };

  const target = () => ({ entityType, entityId, field });

  const handleDelete = (url: string) => {
    if (!manageable || busy) return;
    confirmAlert(
      'Eliminare l\'immagine?',
      'L\'immagine verrà rimossa da questa sezione del profilo.',
      () => {
        setBusy({ kind: 'delete', url });
        adminDelete<{ newArray?: unknown }>('/api/admin/manage-images', { ...target(), imageUrl: url })
          .then((res) => {
            const next = Array.isArray(res?.newArray) ? asArray<string>(res.newArray) : urls.filter((u) => u !== url);
            commit(next);
          })
          .catch((err) => Alert.alert('Errore', errorMessage(err, 'Eliminazione non riuscita.')))
          .finally(() => setBusy(null));
      },
      { confirmLabel: 'Elimina', destructive: true }
    );
  };

  const handleCover = (url: string) => {
    if (!manageable || busy) return;
    setBusy({ kind: 'cover', url });
    adminPatch<{ newArray?: unknown }>('/api/admin/manage-images', { ...target(), imageUrl: url })
      .then((res) => {
        const next = Array.isArray(res?.newArray)
          ? asArray<string>(res.newArray)
          : [url, ...urls.filter((u) => u !== url)];
        commit(next);
      })
      .catch((err) => Alert.alert('Errore', errorMessage(err, 'Impossibile impostare la copertina.')))
      .finally(() => setBusy(null));
  };

  const handleUpload = async () => {
    if (!manageable || busy || !entityType || !entityId || !field) return;
    let asset: ImagePicker.ImagePickerAsset | undefined;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: false,
        quality: 0.85,
        // iOS: esporta in un formato compatibile (JPEG) invece di restituire l'HEIC originale
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      asset = !result.canceled ? result.assets[0] : undefined;
    } catch {
      Alert.alert('Errore', 'Impossibile aprire la galleria. Controlla i permessi delle foto.');
      return;
    }
    if (!asset) return;

    setBusy({ kind: 'upload' });
    try {
      const file = await prepareUploadFile(asset);
      const form = new FormData();
      // React Native: file come { uri, name, type }
      form.append('file', file);
      form.append('entityType', entityType);
      form.append('entityId', entityId);
      form.append('field', field);
      const res = await adminPost<{ url?: string; newArray?: unknown }>('/api/admin/upload-image', form);
      const next = Array.isArray(res?.newArray)
        ? asArray<string>(res.newArray)
        : res?.url
          ? [...urls, res.url]
          : urls;
      commit(next);
    } catch (err) {
      Alert.alert('Caricamento non riuscito', errorMessage(err, 'Impossibile caricare l\'immagine.'));
    } finally {
      setBusy(null);
    }
  };

  if (urls.length === 0 && !manageable) return null;

  const resolved = urls.map((u) => resolveMediaUrl(u) || u);
  const visibleCount = expanded ? urls.length : Math.min(urls.length, COLLAPSED_COUNT);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={[styles.label, { color: p.secondary }]} numberOfLines={1}>
          {label} ({urls.length})
        </Text>
        <View style={styles.headerActions}>
          {manageable ? (
            <TouchableOpacity
              onPress={() => {
                void handleUpload();
              }}
              disabled={!!busy}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={[styles.headerBtn, !!busy && styles.disabled]}
              accessibilityRole="button"
              accessibilityLabel={`Aggiungi immagine a ${label}`}
            >
              {busy?.kind === 'upload' ? (
                <ActivityIndicator size="small" color={theme.colors.success} />
              ) : (
                <Ionicons name="add-circle-outline" size={16} color={theme.colors.success} />
              )}
              <Text style={[styles.headerBtnText, { color: theme.colors.success }]}>Aggiungi</Text>
            </TouchableOpacity>
          ) : null}
          {urls.length > COLLAPSED_COUNT ? (
            <TouchableOpacity
              onPress={() => setExpanded((v) => !v)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.headerBtn}
            >
              <Ionicons name="images-outline" size={15} color={p.accent} />
              <Text style={[styles.headerBtnText, { color: p.accent }]}>
                {expanded ? 'Comprimi' : `Vedi tutte (${urls.length})`}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {urls.length > 0 ? (
        <View style={styles.grid}>
          {urls.slice(0, visibleCount).map((url, i) => {
            const deleting = busy?.kind === 'delete' && busy.url === url;
            const covering = busy?.kind === 'cover' && busy.url === url;
            return (
              <View key={`${url}-${i}`} style={[styles.cell, i % 3 === 2 && styles.cellLast]}>
                <AdminImage
                  uri={resolved[i]}
                  images={resolved}
                  index={i}
                  width="100%"
                  aspectRatio={1}
                  radius={theme.borderRadius.md}
                />
                {allowCover && i === 0 ? (
                  <View style={styles.coverTag} pointerEvents="none">
                    <Text style={styles.coverTagText}>Copertina</Text>
                  </View>
                ) : null}
                {manageable ? (
                  <View style={styles.cellActions}>
                    <TouchableOpacity
                      onPress={() => handleDelete(url)}
                      disabled={!!busy}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      accessibilityRole="button"
                      accessibilityLabel="Elimina immagine"
                      style={[styles.cellBtn, styles.cellBtnDelete, !!busy && !deleting && styles.disabled]}
                    >
                      {deleting ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Ionicons name="close" size={14} color="#FFFFFF" />
                      )}
                    </TouchableOpacity>
                    {allowCover && i !== 0 ? (
                      <TouchableOpacity
                        onPress={() => handleCover(url)}
                        disabled={!!busy}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel="Imposta come copertina"
                        style={[styles.cellBtn, styles.cellBtnCover, !!busy && !covering && styles.disabled]}
                      >
                        {covering ? (
                          <ActivityIndicator size="small" color="#5C4400" />
                        ) : (
                          <Ionicons name="star" size={13} color="#5C4400" />
                        )}
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : (
        <Text style={[styles.empty, { color: p.tertiary }]}>Nessuna immagine.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: theme.spacing.md },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  label: {
    ...theme.typography.caption1,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  headerBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headerBtnText: { ...theme.typography.caption1, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start' },
  cell: { width: '32%', marginRight: '2%', marginBottom: theme.spacing.sm },
  cellLast: { marginRight: 0 },
  coverTag: {
    position: 'absolute',
    top: 4,
    left: 4,
    backgroundColor: 'rgba(250,204,21,0.92)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  coverTagText: { fontSize: 10, fontWeight: '700', color: '#5C4400' },
  cellActions: { position: 'absolute', top: 4, right: 4, gap: 4 },
  cellBtn: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cellBtnDelete: { backgroundColor: 'rgba(239,68,68,0.92)' },
  cellBtnCover: { backgroundColor: 'rgba(250,204,21,0.95)' },
  empty: { ...theme.typography.footnote },
});
