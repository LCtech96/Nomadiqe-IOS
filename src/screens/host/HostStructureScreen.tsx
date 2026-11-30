/**
 * Host Structure Screen ("La mia struttura")
 *
 * Fase 1 (backend di produzione) — forma ridotta:
 * - elenco e selezione delle strutture dell'host (lettura diretta di `properties`, owner_id)
 * - riepilogo con le colonne di produzione + "Modifica dati struttura"
 *   (EditStructure → POST /api/properties/update)
 * - foto: upload su Cloudinary tramite il sito + `images` salvate con /api/properties/update;
 *   rimozione e copertina allo stesso modo. Con foto nuove il server rimette la struttura
 *   in attesa di approvazione admin (media_approval_status = 'pending').
 * - elimina struttura → DELETE /api/properties/delete
 * - "Calendario e prezzi" (HostPricingCalendar): stato e prezzo per data dei prossimi 6 mesi
 *   (GET/POST /api/properties/daily-pricing, mai scritture dirette su property_daily_pricing)
 *   e link del feed iCal. Visibile solo con permissions.calendar (toggle admin "Calendario",
 *   come la pagina /calendar del sito).
 * Fase 2: video (HOST_VIDEO_UPLOAD_ENABLED = false sul sito, nessun bucket video) e import
 * iCal Airbnb/Booking con sincronizzazione (edge function non verificata): per ora c'è solo
 * il link "Gestisci dal sito" verso /properties/<id>/manage.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  Alert,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from '@react-navigation/native';

import { Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useI18n } from '../../contexts/I18nContext';
import { theme } from '../../theme';
import {
  PropertiesService,
  propertyDisplayName,
  type ProductionProperty,
} from '../../services/properties.service';
import type { ProfileScreenProps } from '../../types/navigation';
import { HostPricingCalendar } from './HostPricingCalendar';

/** Foto scelta dalla galleria, non ancora caricata */
interface PickedPhoto {
  uri: string;
  width?: number;
  height?: number;
  mimeType?: string | null;
  fileName?: string | null;
}

function errorMessage(e: unknown, fallback: string): string {
  const msg = (e as { message?: unknown })?.message;
  return typeof msg === 'string' && msg.trim() ? msg.trim() : fallback;
}

export default function HostStructureScreen({
  navigation,
  route,
}: ProfileScreenProps<'HostStructure'>) {
  const { user, permissions } = useAuth();
  // /api/properties/create richiede la dashboard abilitata dall'admin (requireFeatureApi 'dashboard')
  const canAddProperty = !!permissions?.dashboard;
  // Calendario host: toggle admin "Calendario" (sul sito /calendar usa lo stesso gate)
  const canUseCalendar = !!permissions?.calendar;
  const { isDark } = useTheme();
  const { t } = useI18n();
  const propertyId = route.params?.propertyId;

  const [property, setProperty] = useState<ProductionProperty | null>(null);
  const [properties, setProperties] = useState<ProductionProperty[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [updatingPhotos, setUpdatingPhotos] = useState(false);
  const [selectedPhotos, setSelectedPhotos] = useState<PickedPhoto[]>([]);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const list = await PropertiesService.getPropertiesByHost(user.id);
      setProperties(list);
    } catch (e) {
      console.warn('[host-structure] strutture non caricate:', (e as Error)?.message);
      Alert.alert('Errore', 'Impossibile caricare le strutture.');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Struttura selezionata: quella richiesta, altrimenti la corrente (se esiste ancora) o la prima
  useEffect(() => {
    setProperty((current) => {
      if (properties.length === 0) return null;
      const wantedId = current?.id ?? propertyId;
      return properties.find((x) => x.id === wantedId) ?? properties[0];
    });
  }, [propertyId, properties]);

  // Cambio struttura: le foto scelte e non salvate appartengono alla precedente
  useEffect(() => {
    setSelectedPhotos([]);
  }, [property?.id]);

  /** Sostituisce la struttura aggiornata nella lista e nella selezione */
  const applyUpdated = (updated: ProductionProperty | null) => {
    if (!updated) return;
    setProperties((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setProperty(updated);
  };

  const openOnWebsite = () => {
    Linking.openURL(PropertiesService.websiteManageUrl(property?.id)).catch(() =>
      Alert.alert(t('common.error'), 'Impossibile aprire il sito.')
    );
  };

  const handleDeleteStructure = () => {
    if (!property?.id) return;
    const id = property.id;
    Alert.alert(
      t('propertyOnboarding.deleteStructureTitle'),
      t('propertyOnboarding.deleteStructureMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              await PropertiesService.deleteProperty(id);
              setProperty(null);
              await load();
            } catch (e) {
              Alert.alert(t('common.error'), errorMessage(e, t('propertyOnboarding.deleteStructureError')));
            }
          },
        },
      ]
    );
  };

  const maxPhotos = PropertiesService.maxPhotosPerProperty;
  const images = property?.images ?? [];
  const photoCount = images.length;
  const canAddPhoto = photoCount + selectedPhotos.length < maxPhotos;
  const mediaPending = property?.media_approval_status === 'pending';
  const busyPhotos = uploadingPhoto || updatingPhotos;

  const handlePickPhoto = async () => {
    if (!property?.id) return;
    const currentTotal = photoCount + selectedPhotos.length;
    if (currentTotal >= maxPhotos) {
      Alert.alert('Limite raggiunto', `Puoi caricare al massimo ${maxPhotos} foto per struttura.`);
      return;
    }
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permesso necessario', 'Abilita l\'accesso alla galleria.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      allowsEditing: false,
      quality: 0.8,
    });
    if (result.canceled || !result.assets?.length) return;
    const picked: PickedPhoto[] = result.assets.slice(0, maxPhotos - currentTotal).map((a) => ({
      uri: a.uri,
      width: a.width,
      height: a.height,
      mimeType: a.mimeType ?? null,
      fileName: a.fileName ?? null,
    }));
    setSelectedPhotos((prev) => [...prev, ...picked].slice(0, maxPhotos - photoCount));
  };

  const handleSavePhotos = async () => {
    if (!property?.id || selectedPhotos.length === 0) return;
    const targetId = property.id;
    setUploadingPhoto(true);
    try {
      const uploaded: string[] = [];
      let failed = 0;
      let lastError = '';
      for (const photo of selectedPhotos) {
        try {
          uploaded.push(await PropertiesService.uploadPropertyPhoto(photo.uri, photo));
        } catch (e) {
          failed += 1;
          lastError = errorMessage(e, '');
        }
      }
      if (uploaded.length > 0) {
        // Riletta dal server: le foto correnti potrebbero essere cambiate dal sito
        const fresh = (await PropertiesService.getProperty(targetId)) ?? property;
        const next = [...(fresh.images ?? []), ...uploaded].slice(0, maxPhotos);
        applyUpdated(await PropertiesService.setPropertyImages(targetId, next));
      }
      setSelectedPhotos([]);
      if (failed > 0) {
        Alert.alert(t('common.error'), lastError || t('common.photoError'));
      }
    } catch (e) {
      Alert.alert('Errore', errorMessage(e, 'Impossibile salvare le foto.'));
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemoveImage = (uri: string) => {
    if (!property?.id) return;
    const targetId = property.id;
    Alert.alert('Rimuovere foto?', 'La foto sarà rimossa dalla struttura.', [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Rimuovi',
        style: 'destructive',
        onPress: async () => {
          setUpdatingPhotos(true);
          try {
            applyUpdated(await PropertiesService.removePropertyImage(targetId, uri));
          } catch (e) {
            Alert.alert('Errore', errorMessage(e, 'Impossibile rimuovere la foto.'));
          } finally {
            setUpdatingPhotos(false);
          }
        },
      },
    ]);
  };

  const handleSetCoverImage = async (uri: string) => {
    if (!property?.id || images[0] === uri) return;
    setUpdatingPhotos(true);
    try {
      applyUpdated(await PropertiesService.setPropertyCoverImage(property.id, uri));
    } catch (e) {
      Alert.alert(t('common.error'), t('propertyOnboarding.setCoverError'));
    } finally {
      setUpdatingPhotos(false);
    }
  };

  if (loading && properties.length === 0) {
    return (
      <View style={[styles.centered, { backgroundColor: bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  if (!property && properties.length === 0) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={24} color={textColor} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: textColor }]}>{t('profile.myStructure')}</Text>
          <View style={styles.headerRight} />
        </View>
        <View style={styles.emptyState}>
          <Text style={[styles.emptyTitle, { color: textColor }]}>{t('propertyOnboarding.noStructure')}</Text>
          <Text style={[styles.emptyHint, { color: secondary }]}>
            {t('propertyOnboarding.addStructureHint')}
          </Text>
          <Button onPress={() => navigation.navigate('NewPropertyOnboarding')} style={styles.addBtn} disabled={!canAddProperty}>
            {t('propertyOnboarding.addStructure')}
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  const price = property?.price_per_night ?? property?.base_price_per_night ?? 0;
  const details = [
    property?.max_guests ? `${property.max_guests} ospiti` : null,
    property?.bedrooms != null ? `${property.bedrooms} camere` : null,
    property?.bathrooms != null ? `${property.bathrooms} bagni` : null,
  ].filter(Boolean);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]} numberOfLines={1}>
          {propertyDisplayName(property) || 'Struttura'}
        </Text>
        <View style={styles.headerRight} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {/* Selettore strutture: distingue e permette di passare da una all'altra */}
        <View style={styles.structuresSection}>
          <Text style={[styles.sectionTitle, { color: textColor }]}>{t('propertyOnboarding.yourStructures')}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.structuresScrollContent}
          >
            {properties.map((prop) => {
              const isSelected = property?.id === prop.id;
              const thumb = (prop.images ?? [])[0];
              return (
                <TouchableOpacity
                  key={prop.id}
                  style={[styles.structureCard, { backgroundColor: cardBg }, isSelected && styles.structureCardSelected]}
                  onPress={() => setProperty(prop)}
                  activeOpacity={0.8}
                >
                  {thumb ? (
                    <Image source={{ uri: thumb }} style={styles.structureCardThumb} />
                  ) : (
                    <View style={[styles.structureCardThumb, styles.structureCardThumbPlaceholder]}>
                      <Ionicons name="business-outline" size={28} color={secondary} />
                    </View>
                  )}
                  <Text style={[styles.structureCardTitle, { color: textColor }]} numberOfLines={2}>
                    {propertyDisplayName(prop) || t('profile.myStructure')}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={[styles.structureCardAdd, { borderColor: theme.colors.primary.blue }]}
              onPress={() => canAddProperty && navigation.navigate('NewPropertyOnboarding')}
              disabled={!canAddProperty}
            >
              <Ionicons name="add" size={32} color={theme.colors.primary.blue} />
              <Text style={[styles.structureCardAddText, { color: theme.colors.primary.blue }]}>
                {t('propertyOnboarding.addStructure')}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* Riepilogo struttura (colonne di produzione) */}
        {property && (
          <View style={[styles.summaryCard, { backgroundColor: cardBg }]}>
            {(property.city || property.country) && (
              <Text style={[styles.summaryLocation, { color: secondary }]} numberOfLines={1}>
                {[property.city, property.country].filter(Boolean).join(', ')}
              </Text>
            )}
            {price > 0 && (
              <Text style={[styles.summaryPrice, { color: theme.colors.primary.blue }]}>€{price} / notte</Text>
            )}
            {details.length > 0 && (
              <Text style={[styles.summaryDetails, { color: textColor }]}>{details.join(' · ')}</Text>
            )}
            <View style={styles.summaryBadges}>
              <View style={[styles.statusBadge, { backgroundColor: property.is_active === false ? '#8e8e93' : '#34C759' }]}>
                <Text style={styles.statusBadgeText}>{property.is_active === false ? 'Non attiva' : 'Attiva'}</Text>
              </View>
              {mediaPending && (
                <View style={[styles.statusBadge, { backgroundColor: '#FF9500' }]}>
                  <Text style={styles.statusBadgeText}>Foto in approvazione</Text>
                </View>
              )}
            </View>
          </View>
        )}

        {property?.id && (
          <TouchableOpacity
            style={[styles.editDataRow, { backgroundColor: cardBg }]}
            onPress={() => navigation.navigate('EditStructure', { propertyId: property.id })}
          >
            <Ionicons name="create-outline" size={22} color={theme.colors.primary.blue} />
            <Text style={[styles.editDataText, { color: theme.colors.primary.blue }]}>
              Modifica dati struttura (nome, indirizzo, ospiti, camere, servizi, prezzo)
            </Text>
            <Ionicons name="chevron-forward" size={20} color={secondary} />
          </TouchableOpacity>
        )}

        {property?.id && (
          <TouchableOpacity
            style={[styles.editDataRow, { backgroundColor: cardBg }]}
            onPress={() => navigation.navigate('HostStructureView', { propertyId: property.id })}
          >
            <Ionicons name="eye-outline" size={22} color={theme.colors.primary.blue} />
            <Text style={[styles.editDataText, { color: theme.colors.primary.blue }]}>
              Anteprima e link di condivisione
            </Text>
            <Ionicons name="chevron-forward" size={20} color={secondary} />
          </TouchableOpacity>
        )}

        {/* Foto struttura (max 50): Cloudinary + /api/properties/update */}
        <View style={styles.section}>
          <View style={styles.sectionTitleRow}>
            <Text style={[styles.sectionTitle, { color: textColor }]}>Foto struttura</Text>
            <Text style={[styles.counter, { color: secondary }]}>{photoCount}/{maxPhotos}</Text>
          </View>
          <TouchableOpacity
            style={[styles.photoAdd, { borderColor: secondary }, (!canAddPhoto || busyPhotos) && styles.photoAddDisabled]}
            onPress={handlePickPhoto}
            disabled={busyPhotos || !canAddPhoto}
          >
            {uploadingPhoto ? (
              <ActivityIndicator color={theme.colors.primary.blue} />
            ) : (
              <>
                <Ionicons name="camera" size={32} color={secondary} />
                <Text style={[styles.photoAddText, { color: secondary }]}>
                  {canAddPhoto ? 'Carica foto (anche più insieme)' : 'Limite raggiunto'}
                </Text>
              </>
            )}
          </TouchableOpacity>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.photoList}>
            {images.map((uri, i) => (
              <View key={`a-${i}-${uri}`} style={styles.thumbWrap}>
                <Image source={{ uri }} style={styles.photoThumb} />
                <TouchableOpacity
                  style={styles.removePhotoBtn}
                  onPress={() => handleRemoveImage(uri)}
                  disabled={busyPhotos}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close-circle" size={24} color="#fff" />
                </TouchableOpacity>
                {i === 0 ? (
                  <View style={styles.coverBadge}>
                    <Text style={styles.coverBadgeText}>{t('propertyOnboarding.coverLabel')}</Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.setCoverBtn}
                    onPress={() => handleSetCoverImage(uri)}
                    disabled={busyPhotos}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <Ionicons name="image-outline" size={18} color="#fff" />
                    <Text style={styles.setCoverBtnText} numberOfLines={1}>{t('propertyOnboarding.setAsCover')}</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
            {selectedPhotos.map((photo, i) => (
              <View key={`sel-${i}-${photo.uri}`} style={styles.thumbWrap}>
                <Image source={{ uri: photo.uri }} style={styles.photoThumb} />
                <View style={styles.selectedBadge}>
                  <Text style={styles.selectedBadgeText}>Da salvare</Text>
                </View>
              </View>
            ))}
          </ScrollView>
          {updatingPhotos && (
            <ActivityIndicator style={styles.inlineSpinner} color={theme.colors.primary.blue} />
          )}
          {selectedPhotos.length > 0 && (
            <View style={styles.saveMediaRow}>
              <Text style={[styles.saveMediaHint, { color: secondary }]}>
                {selectedPhotos.length} foto selezionate. Tocca Salva per caricarle.
              </Text>
              <View style={styles.saveMediaActions}>
                <Button onPress={handleSavePhotos} disabled={busyPhotos} style={styles.saveMediaBtn}>
                  {uploadingPhoto ? <ActivityIndicator size="small" color="#fff" /> : 'Salva'}
                </Button>
                <TouchableOpacity
                  style={[styles.cancelMediaBtn, { borderColor: secondary }]}
                  onPress={() => setSelectedPhotos([])}
                  disabled={uploadingPhoto}
                >
                  <Text style={[styles.cancelMediaBtnText, { color: secondary }]}>Annulla</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
          <Text style={[styles.pendingHint, { color: secondary }]}>
            {mediaPending
              ? 'Le foto sono in attesa di approvazione dell\'admin: la struttura sarà visibile con le nuove foto dopo la revisione.'
              : 'Le foto nuove vengono riviste dall\'admin prima di essere pubblicate.'}
          </Text>
        </View>

        {/* Calendario e prezzi per data (API del sito) + link iCal */}
        {property?.id && canUseCalendar && (
          <HostPricingCalendar
            key={property.id}
            propertyId={property.id}
            basePricePerNight={Number(price) || 0}
          />
        )}

        {/* Fase 2: video e import iCal da Airbnb/Booking → dal sito */}
        <View style={[styles.websiteCard, { backgroundColor: cardBg }]}>
          <Text style={[styles.sectionTitle, { color: textColor }]}>
            {canUseCalendar ? 'Video e sincronizzazione calendari' : 'Video, calendario e prezzi per data'}
          </Text>
          <Text style={[styles.websiteHint, { color: secondary }]}>
            {canUseCalendar
              ? 'Video e importazione dei calendari di Airbnb e Booking.com si gestiscono per ora dal sito Nomadiqe.'
              : 'Video, disponibilità, prezzi per data e sincronizzazione con Airbnb e Booking.com si gestiscono per ora dal sito Nomadiqe.'}
          </Text>
          <TouchableOpacity style={styles.websiteLink} onPress={openOnWebsite} disabled={!property?.id}>
            <Ionicons name="open-outline" size={20} color={theme.colors.primary.blue} />
            <Text style={[styles.websiteLinkText, { color: theme.colors.primary.blue }]}>Gestisci dal sito</Text>
          </TouchableOpacity>
        </View>

        {property?.id && (
          <TouchableOpacity style={[styles.editDataRow, { backgroundColor: cardBg }]} onPress={handleDeleteStructure}>
            <Ionicons name="trash-outline" size={22} color={theme.colors.error} />
            <Text style={[styles.editDataText, { color: theme.colors.error }]}>
              {t('propertyOnboarding.deleteStructureAction')}
            </Text>
            <Ionicons name="chevron-forward" size={20} color={secondary} />
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700', flex: 1, textAlign: 'center' },
  headerRight: { width: 24 },
  scroll: { flex: 1 },
  scrollContent: { padding: theme.spacing.screenPadding, paddingBottom: 40 },
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  emptyTitle: { ...theme.typography.title1, marginBottom: 8 },
  emptyHint: { ...theme.typography.body, textAlign: 'center', marginBottom: 24 },
  addBtn: { minWidth: 200 },
  structuresSection: { marginBottom: theme.spacing.lg },
  structuresScrollContent: { paddingVertical: 4, paddingRight: theme.spacing.screenPadding },
  structureCard: {
    width: 120,
    marginRight: 12,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  structureCardSelected: { borderColor: theme.colors.primary.blue },
  structureCardThumb: { width: '100%', height: 80 },
  structureCardThumbPlaceholder: {
    backgroundColor: 'rgba(128,128,128,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  structureCardTitle: {
    ...theme.typography.caption1,
    fontWeight: '600',
    padding: 8,
    paddingTop: 6,
  },
  structureCardAdd: {
    width: 120,
    minHeight: 120,
    marginRight: 12,
    borderRadius: 12,
    borderWidth: 2,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  structureCardAddText: { ...theme.typography.caption1, marginTop: 6, fontWeight: '600' },
  summaryCard: { borderRadius: 12, padding: theme.spacing.md, marginBottom: theme.spacing.lg },
  summaryLocation: { ...theme.typography.subheadline, marginBottom: 4 },
  summaryPrice: { ...theme.typography.headline, fontWeight: '600', marginBottom: 4 },
  summaryDetails: { ...theme.typography.subheadline, marginBottom: 8 },
  summaryBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusBadgeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  editDataRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.md,
    borderRadius: 10,
    marginBottom: theme.spacing.lg,
    gap: 10,
  },
  editDataText: { ...theme.typography.subheadline, fontWeight: '600', flex: 1 },
  section: { marginBottom: theme.spacing['2xl'] },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: theme.spacing.md },
  sectionTitle: { ...theme.typography.headline, fontWeight: '600' },
  counter: { ...theme.typography.caption1 },
  photoAdd: {
    width: 120,
    height: 100,
    borderRadius: 8,
    borderWidth: 2,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoAddText: { ...theme.typography.caption1, marginTop: 4, textAlign: 'center' },
  photoAddDisabled: { opacity: 0.6 },
  photoList: { marginTop: 12, flexGrow: 0 },
  thumbWrap: { position: 'relative', marginRight: 8 },
  removePhotoBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 12,
  },
  coverBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    right: 4,
    backgroundColor: theme.colors.primary.blue,
    paddingVertical: 2,
    alignItems: 'center',
    borderRadius: 4,
  },
  coverBadgeText: { color: '#fff', fontSize: 10, fontWeight: '600' },
  setCoverBtn: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    right: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingVertical: 4,
    borderRadius: 4,
  },
  setCoverBtnText: { color: '#fff', fontSize: 9, fontWeight: '600' },
  selectedBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    right: 4,
    backgroundColor: theme.colors.primary.blue,
    paddingVertical: 2,
    alignItems: 'center',
    borderRadius: 4,
  },
  selectedBadgeText: { color: '#fff', fontSize: 10, fontWeight: '600' },
  inlineSpinner: { marginTop: 8, alignSelf: 'flex-start' },
  saveMediaRow: { marginTop: 12 },
  saveMediaHint: { ...theme.typography.caption1, marginBottom: 8 },
  saveMediaBtn: { marginTop: 4 },
  saveMediaActions: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  cancelMediaBtn: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
    borderWidth: 1,
  },
  cancelMediaBtnText: { ...theme.typography.headline, fontWeight: '600' },
  pendingHint: { ...theme.typography.caption1, marginTop: 8 },
  photoThumb: { width: 100, height: 80, borderRadius: 8, marginRight: 8 },
  websiteCard: { borderRadius: 12, padding: theme.spacing.md, marginBottom: theme.spacing.lg },
  websiteHint: { ...theme.typography.caption1, marginTop: 6 },
  websiteLink: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingVertical: 6 },
  websiteLinkText: { ...theme.typography.subheadline, fontWeight: '600' },
});
