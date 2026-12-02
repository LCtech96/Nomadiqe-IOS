/**
 * Selezione e invio degli screenshot di biglietti (creator, step 3) o calendario (host, step 4).
 * Porting di ScreenshotUpload del wizard del sito:
 *  - fino a 6 immagini dalla galleria (iOS: rappresentazione Compatible, niente HEIC)
 *  - ogni immagine ridotta (lato lungo 1600 px) e convertita in JPEG
 *  - tutte in UN solo invio (il server chiude lo step al primo caricamento) entro ~4 MB
 *    (limite di Vercel ~4,5 MB per richiesta): se si supera si ricomprime più forte.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

import { theme } from '../../theme';
import type { CollaborationUploadFile } from '../../services/collaboration.service';
import { useBookingPalette } from '../bookings/bookingUi';
import { CollabActionButton } from './collabUi';
import { CT } from './collabTexts';

const MAX_SCREENSHOTS = 6;
/** Totale massimo per richiesta (Vercel accetta ~4,5 MB). */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

interface PickedImage {
  /** Immagine originale (per ricomprimere se il totale è troppo pesante) */
  sourceUri: string;
  width: number;
  height: number;
  /** JPEG pronto per l'invio */
  uri: string;
}

async function toJpeg(sourceUri: string, width: number, height: number, maxSide: number, compress: number) {
  const actions: ImageManipulator.Action[] = [];
  if (width > maxSide || height > maxSide) {
    actions.push({ resize: width >= height ? { width: maxSide } : { height: maxSide } });
  }
  const result = await ImageManipulator.manipulateAsync(sourceUri, actions, {
    compress,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  return result.uri;
}

/** Peso del file (best effort: null se non leggibile). */
async function fileSize(uri: string): Promise<number | null> {
  try {
    const res = await fetch(uri);
    const blob = await res.blob();
    return typeof blob.size === 'number' ? blob.size : null;
  } catch {
    return null;
  }
}

async function totalSize(images: PickedImage[]): Promise<number | null> {
  let total = 0;
  for (const img of images) {
    const size = await fileSize(img.uri);
    if (size == null) return null;
    total += size;
  }
  return total;
}

export function CollabScreenshotPicker({
  onSubmit,
  disabled,
}: {
  /** Invia i file; true se l'invio è riuscito (la selezione viene svuotata) */
  onSubmit: (files: CollaborationUploadFile[]) => Promise<boolean>;
  disabled?: boolean;
}) {
  const p = useBookingPalette();
  const [images, setImages] = useState<PickedImage[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = preparing || sending || !!disabled;

  const choose = async () => {
    if (busy) return;
    setError(null);
    const remaining = MAX_SCREENSHOTS - images.length;
    if (remaining <= 0) {
      setError(CT.maxFiles);
      return;
    }
    let assets: ImagePicker.ImagePickerAsset[] = [];
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        quality: 0.9,
        // iOS: esporta in un formato compatibile (JPEG) invece di restituire l'HEIC originale
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      assets = result.canceled ? [] : result.assets;
    } catch {
      Alert.alert(CT.error, CT.pickerError);
      return;
    }
    if (assets.length === 0) return;
    if (assets.length > remaining) {
      setError(CT.maxFiles);
      assets = assets.slice(0, remaining);
    }

    setPreparing(true);
    try {
      const prepared: PickedImage[] = [];
      for (const asset of assets) {
        const width = asset.width || 0;
        const height = asset.height || 0;
        let uri = asset.uri;
        try {
          uri = await toJpeg(asset.uri, width, height, 1600, 0.75);
        } catch {
          // Conversione non riuscita: si usa il file scelto (già JPEG grazie a Compatible)
        }
        prepared.push({ sourceUri: asset.uri, width, height, uri });
      }
      setImages((prev) => [...prev, ...prepared].slice(0, MAX_SCREENSHOTS));
    } finally {
      setPreparing(false);
    }
  };

  const remove = (index: number) => {
    if (busy) return;
    setError(null);
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  /** Ricomprime tutte le immagini più forte (1280 px, qualità 0.6). */
  const recompress = async (list: PickedImage[]): Promise<PickedImage[]> => {
    const out: PickedImage[] = [];
    for (const img of list) {
      try {
        out.push({ ...img, uri: await toJpeg(img.sourceUri, img.width, img.height, 1280, 0.6) });
      } catch {
        out.push(img);
      }
    }
    return out;
  };

  const send = async () => {
    if (busy || images.length === 0) return;
    setError(null);
    let list = images;
    setPreparing(true);
    try {
      const size = await totalSize(list);
      if (size != null && size > MAX_UPLOAD_BYTES) {
        list = await recompress(list);
        setImages(list);
        const after = await totalSize(list);
        if (after != null && after > MAX_UPLOAD_BYTES) {
          setError(CT.tooLarge);
          return;
        }
      }
    } finally {
      setPreparing(false);
    }

    Alert.alert(CT.confirmUploadTitle, CT.confirmUploadBody(list.length), [
      { text: CT.back, style: 'cancel' },
      {
        text: CT.send,
        onPress: () => {
          void (async () => {
            setSending(true);
            try {
              const files: CollaborationUploadFile[] = list.map((img, i) => ({
                uri: img.uri,
                name: `screenshot-${Date.now()}-${i + 1}.jpg`,
                type: 'image/jpeg',
              }));
              const ok = await onSubmit(files);
              if (ok) setImages([]);
            } finally {
              setSending(false);
            }
          })();
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      {images.length > 0 ? (
        <View style={styles.grid}>
          {images.map((img, i) => (
            <View key={`${img.uri}-${i}`} style={[styles.cell, i % 3 === 2 && styles.cellLast]}>
              <Image source={{ uri: img.uri }} style={[styles.thumb, { borderColor: p.border }]} contentFit="cover" />
              <TouchableOpacity
                style={styles.removeBtn}
                onPress={() => remove(i)}
                disabled={busy}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={CT.removeImage}
              >
                <Ionicons name="close" size={14} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.row}>
        <View style={styles.flex1}>
          <CollabActionButton
            label={images.length > 0 ? CT.addMore : CT.chooseFiles}
            icon="images-outline"
            variant="outline"
            onPress={() => void choose()}
            disabled={busy || images.length >= MAX_SCREENSHOTS}
            loading={preparing && !sending}
          />
        </View>
        <View style={styles.gap} />
        <View style={styles.flex1}>
          <CollabActionButton
            label={sending ? CT.uploading : CT.send}
            icon="cloud-upload-outline"
            onPress={() => void send()}
            disabled={busy || images.length === 0}
            loading={sending}
          />
        </View>
      </View>
      <Text style={[styles.hint, { color: p.secondary }]}>
        {preparing ? CT.preparing : `${images.length}/${MAX_SCREENSHOTS}`}
      </Text>
      {error ? <Text style={[styles.error, { color: theme.colors.error }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: theme.spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: theme.spacing.xs },
  cell: { width: '32%', marginRight: '2%', marginBottom: theme.spacing.sm },
  cellLast: { marginRight: 0 },
  thumb: { width: '100%', aspectRatio: 3 / 4, borderRadius: theme.borderRadius.md, borderWidth: 1 },
  removeBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex1: { flex: 1 },
  gap: { width: theme.spacing.sm },
  hint: { ...theme.typography.caption1, marginTop: theme.spacing.xs, textAlign: 'right' },
  error: { ...theme.typography.footnote, marginTop: theme.spacing.xs },
});
