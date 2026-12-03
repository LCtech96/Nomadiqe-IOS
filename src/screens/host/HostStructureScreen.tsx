/**
 * Host Structure Screen ("La mia struttura")
 *
 * Tutto nell'app (versione nativa di /properties/<id>/manage e /calendar del sito):
 * - elenco e selezione delle strutture dell'host (lettura diretta di `properties`, owner_id),
 *   con pull-to-refresh
 * - riepilogo con le colonne di produzione (ospiti, camere, bagni, posti letto, tipo) +
 *   "Modifica dati struttura" (EditStructure → POST /api/properties/update)
 * - "Posizione sulla mappa" (HostPropertyLocation → POST /api/properties/update-location)
 * - "Anteprima pubblica" (ProfilePropertyDetail: la scheda come la vedono gli ospiti) e
 *   "Link per ospiti e creator" (HostPropertyLinks: link pubblico, link personale, referral)
 * - foto: upload su Cloudinary tramite il sito + `images` salvate con /api/properties/update;
 *   rimozione e copertina allo stesso modo. Con foto nuove il server rimette la struttura
 *   in attesa di approvazione admin (media_approval_status = 'pending').
 * - elimina struttura → DELETE /api/properties/delete
 * - "Calendario e prezzi" (HostPricingCalendar): stato e prezzo per data dei prossimi 6 mesi
 *   (GET/POST /api/properties/daily-pricing, mai scritture dirette su property_daily_pricing)
 *   e link del feed iCal; sotto, HostCalendarSyncCard per importare le date occupate da Airbnb /
 *   Booking.com (PATCH /api/properties/[id]/calendar-sync + POST /api/calendar/sync/[id]).
 *   Visibili solo con permissions.calendar (toggle admin "Calendario", come /calendar del sito);
 *   altrimenti AccountStatusBanner "calendarLocked" (SPEC §10 n. 13).
 * - "Aggiungi struttura" disattivato senza dashboard: il motivo compare sotto (SPEC §10 n. 15).
 * Video: non presente perché l'upload è disattivato anche sul sito (HOST_VIDEO_UPLOAD_ENABLED = false).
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
  RefreshControl,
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
  bedsFromRooms,
  propertyDisplayName,
  type ProductionProperty,
} from '../../services/properties.service';
import { propertyTypeLabel, structureKindLabel } from '../../services/explore.service';
import type { ProfileScreenProps } from '../../types/navigation';
import { HostPricingCalendar } from './HostPricingCalendar';
import { HostCalendarSyncCard } from './HostCalendarSyncCard';
import { AccountStatusBanner } from '../../components/profile/AccountStatusBanner';
import { useRevenueT } from '../../i18n/revenue';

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
  // /api/properties/create richiede la dashboard abilitata dall'admin (requireFeatureApi 'dashboard').
  // Con onboarding.host_properties_without_dashboard il server accetta anche gli host senza dashboard,
  // ma /api/app-config non espone ancora il flag: finché non c'è il pulsante resta legato alla
  // dashboard e sotto compare il motivo (SPEC §10 n. 15).
  const canAddProperty = !!permissions?.dashboard;
  // Calendario host: toggle admin "Calendario" (sul sito /calendar usa lo stesso gate)
  const canUseCalendar = !!permissions?.calendar;
  const { isDark } = useTheme();
  const { t } = useI18n();
  const rt = useRevenueT();
  const propertyId = route.params?.propertyId;

  const [property, setProperty] = useState<ProductionProperty | null>(null);
  const [properties, setProperties] = useState<ProductionProperty[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [updatingPhotos, setUpdatingPhotos] = useState(false);
  const [selectedPhotos, setSelectedPhotos] = useState<PickedPhoto[]>([]);
  /** Cambia dopo una sincronizzazione iCal: rimonta il calendario per rileggere le date */
  const [calendarVersion, setCalendarVersion] = useState(0);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';

  /** Carica le strutture; `silent` = senza spinner a tutto schermo (refresh, dopo un salvataggio). */
  const load = useCallback(
    async (silent = false) => {
      if (!user?.id) return;
      if (!silent) setLoading(true);
      try {
        const list = await PropertiesService.getPropertiesByHost(user.id);
        setProperties(list);
        setLoadError(false);
      } catch (e) {
        // Con strutture già caricate resta visibile l'ultimo elenco con un avviso (vedi render)
        console.warn('[host-structure] strutture non caricate:', (e as Error)?.message);
        setLoadError(true);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user?.id]
  );

  useFocusEffect(
    useCallback(() => {
      // Lo spinner a tutto schermo compare solo se non ci sono ancora strutture (vedi render)
      load();
    }, [load])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load(true);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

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
      // File compatibile (niente HEIC grezzo / iCloud); poi preparePhoto converte in JPEG
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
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
        {loadError ? (
          <View style={styles.emptyState}>
            <Ionicons name="cloud-offline-outline" size={44} color={secondary} />
            <Text style={[styles.emptyHint, styles.errorText, { color: textColor }]}>
              Impossibile caricare le strutture. Controlla la connessione e riprova.
            </Text>
            <Button variant="outline" onPress={() => load()} style={styles.addBtn}>
              Riprova
            </Button>
          </View>
        ) : (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: textColor }]}>{t('propertyOnboarding.noStructure')}</Text>
            <Text style={[styles.emptyHint, { color: secondary }]}>
              {t('propertyOnboarding.addStructureHint')}
            </Text>
            <Button onPress={() => navigation.navigate('NewPropertyOnboarding')} style={styles.addBtn} disabled={!canAddProperty}>
              {t('propertyOnboarding.addStructure')}
            </Button>
            {/* SPEC §10 n. 15: il motivo sotto il pulsante disattivato */}
            {!canAddProperty ? (
              <Text style={[styles.addLockedHint, { color: secondary }]}>{rt('onboarding.statusAddPropertyLocked')}</Text>
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const price = property?.price_per_night ?? property?.base_price_per_night ?? 0;
  const beds = bedsFromRooms(property?.rooms);
  const formatCount = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace('.', ','));
  const details = [
    property?.max_guests ? `${property.max_guests} ospiti` : null,
    property?.bedrooms != null ? `${property.bedrooms} camere` : null,
    beds > 0 ? `${beds} ${beds === 1 ? 'posto letto' : 'posti letto'}` : null,
    property?.bathrooms != null ? `${formatCount(Number(property.bathrooms))} bagni` : null,
  ].filter(Boolean);
  const typeLabel = propertyTypeLabel(property?.property_type);
  const kindLabel = property ? structureKindLabel(property) : null;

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

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        // Link iCal in fondo alla pagina: la tastiera non deve coprirli (iOS)
        automaticallyAdjustKeyboardInsets
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={theme.colors.primary.blue} />
        }
      >
        {loadError && (
          <View style={[styles.infoCard, styles.errorCard]}>
            <Ionicons name="cloud-offline-outline" size={18} color={theme.colors.error} />
            <Text style={[styles.infoText, { color: textColor }]}>
              Impossibile aggiornare le strutture. Trascina verso il basso per riprovare.
            </Text>
          </View>
        )}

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
          {/* SPEC §10 n. 15: il motivo sotto il pulsante disattivato */}
          {!canAddProperty ? (
            <Text style={[styles.addLockedHintLeft, { color: secondary }]}>{rt('onboarding.statusAddPropertyLocked')}</Text>
          ) : null}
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
            {(typeLabel || kindLabel) && (
              <Text style={[styles.summaryKind, { color: secondary }]}>
                {[typeLabel, kindLabel].filter(Boolean).join(' · ')}
              </Text>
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
              Modifica dati struttura (nome, indirizzo, camere e posti letto, servizi, prezzo)
            </Text>
            <Ionicons name="chevron-forward" size={20} color={secondary} />
          </TouchableOpacity>
        )}

        {property?.id && (
          <View style={styles.rowGroup}>
            <TouchableOpacity
              style={[styles.groupRow, { backgroundColor: cardBg }]}
              onPress={() => navigation.navigate('HostPropertyLocation', { propertyId: property.id })}
            >
              <Ionicons name="map-outline" size={22} color={theme.colors.primary.blue} />
              <Text style={[styles.editDataText, { color: theme.colors.primary.blue }]}>Posizione sulla mappa</Text>
              <Ionicons name="chevron-forward" size={20} color={secondary} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.groupRow, { backgroundColor: cardBg }]}
              onPress={() => navigation.navigate('ProfilePropertyDetail', { propertyId: property.id })}
            >
              <Ionicons name="eye-outline" size={22} color={theme.colors.primary.blue} />
              <Text style={[styles.editDataText, { color: theme.colors.primary.blue }]}>
                Anteprima pubblica (come la vedono gli ospiti)
              </Text>
              <Ionicons name="chevron-forward" size={20} color={secondary} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.groupRow, { backgroundColor: cardBg }]}
              onPress={() => navigation.navigate('HostPropertyLinks', { propertyId: property.id })}
            >
              <Ionicons name="link-outline" size={22} color={theme.colors.primary.blue} />
              <Text style={[styles.editDataText, { color: theme.colors.primary.blue }]}>Link per ospiti e creator</Text>
              <Ionicons name="chevron-forward" size={20} color={secondary} />
            </TouchableOpacity>
          </View>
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

        {/* Calendario e prezzi per data (API del sito) + link iCal + import da Airbnb / Booking */}
        {property?.id && canUseCalendar && (
          <>
            <HostPricingCalendar
              key={`${property.id}-${calendarVersion}`}
              propertyId={property.id}
              basePricePerNight={Number(price) || 0}
            />
            <HostCalendarSyncCard
              propertyId={property.id}
              airbnbUrl={property.airbnb_ical_url}
              bookingUrl={property.booking_ical_url}
              onSaved={() => load(true)}
              onSynced={() => setCalendarVersion((v) => v + 1)}
            />
          </>
        )}

        {/* Senza il toggle "Calendario" (come /calendar del sito, che lo richiede): SPEC §10 n. 13,
            banner dello stato dell'account al posto della vecchia nota grigia */}
        {property?.id && !canUseCalendar && (
          <AccountStatusBanner kind="calendarLocked" style={styles.calendarBanner} />
        )}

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
  addLockedHint: {
    ...theme.typography.footnote,
    textAlign: 'center',
    marginTop: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
  },
  addLockedHintLeft: {
    ...theme.typography.footnote,
    marginTop: theme.spacing.sm,
  },
  calendarBanner: { marginBottom: theme.spacing.lg },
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
  summaryKind: { ...theme.typography.caption1, marginBottom: 8 },
  rowGroup: { gap: 8, marginBottom: theme.spacing.lg },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.md,
    borderRadius: 10,
    gap: 10,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 12,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  errorCard: {
    borderWidth: 1,
    borderColor: `${theme.colors.error}55`,
    backgroundColor: `${theme.colors.error}14`,
  },
  infoText: { ...theme.typography.caption1, flex: 1 },
  errorText: { marginTop: 12 },
});
