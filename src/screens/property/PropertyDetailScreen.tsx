/**
 * Property Detail Screen (stack Esplora)
 * Scheda struttura: galleria foto, dati principali, servizi, prezzi e disponibilità dei
 * prossimi 60 giorni, posizione, host, condivisione, segnalazione e pulsante "Prenota".
 *
 * - Struttura: select su `properties` (RLS: attive o proprie) via ExploreService.
 * - Calendario: PropertiesService.getDailyPricing (API del sito con ripiego sulla tabella
 *   pubblica, via ExploreService.getDailyPricing). Date 'closed' e 'kolbed' = chiuse per gli
 *   ospiti (isClosedForGuests); il proprietario vede le date KOL&BED come tali. Se nessuna fonte
 *   risponde si mostra il prezzo base per ogni notte con un avviso, senza errori.
 * - Host: profilo leggibile (PROFILE_PUBLIC_COLUMNS, esclusi i profili nascosti) → UserProfile.
 * - Foto non ancora approvate dall'admin: visibili solo al proprietario (come il sito).
 * - Menu ⋯ → "Segnala struttura" (ReportSheet → POST /api/moderation/report, targetType 'property';
 *   503 not_enabled → "Funzione in attivazione"). Non mostrato al proprietario.
 * - "Prenota" porta a BookingRequest (richiesta all'host, come il sito per gli utenti registrati);
 *   nascosto al proprietario (non può prenotare la propria struttura).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
  Modal,
  Share,
  Platform,
  Linking,
  useWindowDimensions,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import MapView, { Marker } from 'react-native-maps';

import { Avatar, Card } from '../../components/ui';
import { ReportSheet, openActionMenu, type ReportTarget } from '../../components/custom/ReportSheet';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import {
  ExploreService,
  formatEuro,
  isClosedForGuests,
  nextDays,
  propertyTypeLabel,
  structureKindLabel,
  type DailyPricingResult,
  type PropertyDetail,
} from '../../services/explore.service';
import { ProfilesService } from '../../services/profiles.service';
import type { ExploreScreenProps } from '../../types/navigation';
import type { UserProfile } from '../../types';

const GALLERY_HEIGHT = 300;
const CALENDAR_DAYS = 60;
const DESCRIPTION_PREVIEW_CHARS = 280;

const WEEKDAYS_IT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const MONTHS_IT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

/** "2026-12-01" → { weekday: 'mar', day: 1, month: 'dic', isFirstOfMonth } (data locale) */
function describeDay(iso: string) {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  const date = new Date(y, m - 1, d);
  return {
    weekday: WEEKDAYS_IT[date.getDay()],
    day: d,
    month: MONTHS_IT[m - 1],
    isFirstOfMonth: d === 1,
    isWeekend: date.getDay() === 0 || date.getDay() === 6,
  };
}

export default function PropertyDetailScreen({ navigation, route }: ExploreScreenProps<'PropertyDetail'>) {
  const { propertyId } = route.params;
  /** Slug del link referral /r/<slug> (utenti "solo link"): passato alla richiesta di prenotazione */
  const refSlug = route.params.refSlug;
  const { user } = useAuth();
  const { isDark } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [state, setState] = useState<LoadState>('loading');
  const [property, setProperty] = useState<PropertyDetail | null>(null);
  const [host, setHost] = useState<UserProfile | null>(null);
  const [pricing, setPricing] = useState<DailyPricingResult | null>(null);
  const [pricingLoading, setPricingLoading] = useState(true);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);

  const viewerId = user?.id ?? null;
  const days = useMemo(() => nextDays(CALENDAR_DAYS), []);
  const requestSeq = useRef(0);
  const pricingAbortRef = useRef<AbortController | null>(null);

  const colors = useMemo(() => {
    const c = isDark ? theme.colors.dark : theme.colors.light;
    return {
      bg: c.background,
      text: c.label,
      secondary: c.secondaryLabel,
      fill: c.tertiaryFill,
      card: c.card,
      separator: c.opaqueSeparator,
      groupedBg: c.secondaryBackground,
    };
  }, [isDark]);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setState('loading');
    setPricingLoading(true);
    setHost(null);

    // Calendario in parallelo alla struttura (non lancia mai)
    pricingAbortRef.current?.abort();
    const controller = new AbortController();
    pricingAbortRef.current = controller;
    ExploreService.getDailyPricing(propertyId, days[0], days[days.length - 1], controller.signal)
      .then((res) => {
        if (seq === requestSeq.current) setPricing(res);
      })
      .catch(() => {
        if (seq === requestSeq.current) setPricing({ byDate: {}, available: false });
      })
      .finally(() => {
        if (seq === requestSeq.current) setPricingLoading(false);
      });

    try {
      const detail = await ExploreService.getPropertyDetail(propertyId, viewerId);
      if (seq !== requestSeq.current) return;
      if (!detail) {
        setProperty(null);
        setState('not_found');
        return;
      }
      setProperty(detail);
      setGalleryIndex(0);
      setState('ready');

      if (detail.owner_id) {
        ProfilesService.getProfilesByIds([detail.owner_id])
          .then((list) => {
            if (seq === requestSeq.current) setHost(list[0] ?? null);
          })
          .catch(() => {
            // Profilo host non leggibile o nascosto: la scheda resta senza card host
          });
      }
    } catch (e) {
      if (seq !== requestSeq.current) return;
      console.warn('[PropertyDetail] caricamento struttura:', e);
      setState('error');
    }
  }, [propertyId, viewerId, days]);

  useEffect(() => {
    load();
    return () => {
      // Le risposte arrivate dopo lo smontaggio vengono ignorate
      requestSeq.current += 1;
      pricingAbortRef.current?.abort();
    };
  }, [load]);

  const handleBack = () => {
    // Aperta da un'altra tab (es. KOL&BED) lo stack può contenere solo questa schermata
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.replace('ExploreMap');
  };

  const isOwner = !!viewerId && !!property?.owner_id && property.owner_id === viewerId;
  const basePrice = Number(property?.price_per_night ?? property?.base_price_per_night ?? 0) || 0;
  const name = property?.displayName || 'Struttura';

  const handleShare = async () => {
    if (!property) return;
    const url = ExploreService.propertyShareUrl(property.id);
    const title = `${name} su Nomadiqe`;
    try {
      await Share.share(
        Platform.OS === 'ios' ? { message: title, url } : { message: `${title}\n${url}`, title },
        { subject: title }
      );
    } catch {
      // Condivisione annullata o non disponibile: nessun messaggio
    }
  };

  const openInMaps = () => {
    if (!property || property.latitude == null || property.longitude == null) return;
    const lat = Number(property.latitude);
    const lng = Number(property.longitude);
    const label = encodeURIComponent(name);
    const url =
      Platform.OS === 'ios'
        ? `http://maps.apple.com/?ll=${lat},${lng}&q=${label}`
        : `geo:${lat},${lng}?q=${lat},${lng}(${label})`;
    Linking.openURL(url).catch(() => {});
  };

  const openMoreMenu = () => {
    if (!property || isOwner) return;
    openActionMenu(
      [
        {
          label: 'Segnala struttura',
          destructive: true,
          onPress: () => setReportTarget({ type: 'property', id: property.id, name }),
        },
      ],
      name
    );
  };

  const onGalleryScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, screenWidth));
    if (idx !== galleryIndex) setGalleryIndex(idx);
  };

  // ── Stati di caricamento / errore ────────────────────────────────────────
  const header = (
    <View style={[styles.header, { borderBottomColor: colors.separator }]}>
      <TouchableOpacity onPress={handleBack} hitSlop={8} accessibilityLabel="Indietro">
        <Ionicons name="arrow-back" size={24} color={colors.text} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
        {state === 'ready' ? name : 'Struttura'}
      </Text>
      <View style={styles.headerActions}>
        <TouchableOpacity
          onPress={handleShare}
          hitSlop={8}
          disabled={state !== 'ready'}
          style={{ opacity: state === 'ready' ? 1 : 0.3 }}
          accessibilityLabel="Condividi struttura"
        >
          <Ionicons name="share-outline" size={24} color={colors.text} />
        </TouchableOpacity>
        {state === 'ready' && property && !isOwner ? (
          <TouchableOpacity onPress={openMoreMenu} hitSlop={8} accessibilityLabel="Altre azioni sulla struttura">
            <Ionicons name="ellipsis-horizontal" size={24} color={colors.text} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );

  if (state !== 'ready' || !property) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
        {header}
        <View style={styles.centered}>
          {state === 'loading' ? (
            <ActivityIndicator size="large" color={theme.colors.primary.blue} />
          ) : (
            <>
              <Ionicons
                name={state === 'not_found' ? 'home-outline' : 'cloud-offline-outline'}
                size={48}
                color={colors.secondary}
              />
              <Text style={[styles.stateTitle, { color: colors.text }]}>
                {state === 'not_found' ? 'Struttura non trovata' : 'Impossibile caricare la struttura'}
              </Text>
              <Text style={[styles.stateText, { color: colors.secondary }]}>
                {state === 'not_found'
                  ? 'La struttura non esiste più o non è al momento disponibile.'
                  : 'Controlla la connessione e riprova.'}
              </Text>
              {state === 'error' && (
                <TouchableOpacity style={styles.primaryButton} onPress={load}>
                  <Text style={styles.primaryButtonText}>Riprova</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  // ── Dati derivati ────────────────────────────────────────────────────────
  const images = property.visibleImages;
  const location = [property.city, property.country].filter(Boolean).join(', ');
  const typeLabel = propertyTypeLabel(property.property_type);
  const kindLabel = structureKindLabel(property);
  const amenities = (property.amenities ?? []).filter((a) => typeof a === 'string' && a.trim());
  const description = (property.description ?? '').trim();
  const longDescription = description.length > DESCRIPTION_PREVIEW_CHARS;
  const lat = property.latitude != null ? Number(property.latitude) : NaN;
  const lng = property.longitude != null ? Number(property.longitude) : NaN;
  const hasLocation = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  const rating = Number(property.rating ?? 0);
  const reviewCount = Number(property.review_count ?? 0);

  const facts: Array<{ icon: keyof typeof Ionicons.glyphMap; label: string; value: number }> = [];
  if (Number(property.max_guests) > 0) facts.push({ icon: 'people-outline', label: 'Ospiti', value: Number(property.max_guests) });
  if (Number(property.bedrooms) > 0) facts.push({ icon: 'bed-outline', label: 'Camere', value: Number(property.bedrooms) });
  if (property.bedsCount) facts.push({ icon: 'moon-outline', label: 'Letti', value: property.bedsCount });
  if (Number(property.bathrooms) > 0) facts.push({ icon: 'water-outline', label: 'Bagni', value: Number(property.bathrooms) });

  const todayInfo = pricing?.byDate[days[0]];
  const todayPrice = todayInfo?.priceCents != null ? todayInfo.priceCents / 100 : basePrice;
  const canBook = !isOwner && property.is_active !== false;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
      {header}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Galleria */}
        {images.length > 0 ? (
          <View>
            <FlatList
              data={images}
              keyExtractor={(uri, i) => `${uri}-${i}`}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={onGalleryScroll}
              renderItem={({ item: uri, index }) => (
                <TouchableOpacity activeOpacity={0.95} onPress={() => setViewerIndex(index)}>
                  <Image
                    source={{ uri }}
                    style={{ width: screenWidth, height: GALLERY_HEIGHT, backgroundColor: colors.fill }}
                    contentFit="cover"
                    transition={150}
                    accessibilityLabel={`Foto ${index + 1} di ${images.length}`}
                  />
                </TouchableOpacity>
              )}
            />
            {images.length > 1 && (
              <View style={styles.galleryCounter}>
                <Text style={styles.galleryCounterText}>
                  {galleryIndex + 1}/{images.length}
                </Text>
              </View>
            )}
          </View>
        ) : (
          <View style={[styles.galleryPlaceholder, { height: GALLERY_HEIGHT, backgroundColor: colors.fill }]}>
            <Ionicons name={property.mediaPending ? 'time-outline' : 'images-outline'} size={56} color={colors.secondary} />
            <Text style={[styles.placeholderText, { color: colors.secondary }]}>
              {property.mediaPending ? 'Foto in attesa di approvazione' : 'Nessuna foto disponibile'}
            </Text>
          </View>
        )}

        <View style={styles.body}>
          {/* Titolo e luogo */}
          <Text style={[styles.title, { color: colors.text }]}>{name}</Text>
          <View style={styles.chipsRow}>
            <View style={[styles.kindChip, { backgroundColor: theme.colors.primary.blue }]}>
              <Text style={styles.kindChipText}>{kindLabel}</Text>
            </View>
            {typeLabel && (
              <View style={[styles.outlineChip, { borderColor: colors.separator }]}>
                <Text style={[styles.outlineChipText, { color: colors.text }]}>{typeLabel}</Text>
              </View>
            )}
          </View>
          {!!location && (
            <View style={styles.inlineRow}>
              <Ionicons name="location-outline" size={16} color={colors.secondary} />
              <Text style={[styles.location, { color: colors.secondary }]}>{location}</Text>
            </View>
          )}
          {rating > 0 && (
            <View style={styles.inlineRow}>
              <Ionicons name="star" size={15} color={theme.colors.system.yellow} />
              <Text style={[styles.location, { color: colors.text }]}>
                {rating.toFixed(1).replace('.', ',')}
                {reviewCount > 0 ? ` · ${reviewCount} ${reviewCount === 1 ? 'recensione' : 'recensioni'}` : ''}
              </Text>
            </View>
          )}

          {isOwner && !property.is_active && (
            <View style={[styles.notice, { backgroundColor: colors.groupedBg }]}>
              <Ionicons name="eye-off-outline" size={16} color={colors.secondary} />
              <Text style={[styles.noticeText, { color: colors.secondary }]}>
                La struttura è disattivata: solo tu puoi vederla.
              </Text>
            </View>
          )}

          {/* Dati principali */}
          {facts.length > 0 && (
            <View style={[styles.factsRow, { borderColor: colors.separator }]}>
              {facts.map((f) => (
                <View key={f.label} style={styles.fact}>
                  <Ionicons name={f.icon} size={20} color={theme.colors.primary.blue} />
                  <Text style={[styles.factValue, { color: colors.text }]}>{f.value}</Text>
                  <Text style={[styles.factLabel, { color: colors.secondary }]}>{f.label}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Prezzi e disponibilità */}
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Prezzi e disponibilità</Text>
          <Text style={[styles.sectionSubtitle, { color: colors.secondary }]}>
            Prezzo base {basePrice > 0 ? `${formatEuro(basePrice)} a notte` : 'non indicato'} · prossimi {CALENDAR_DAYS} giorni
          </Text>
          {pricingLoading ? (
            <View style={styles.calendarLoading}>
              <ActivityIndicator size="small" color={theme.colors.primary.blue} />
            </View>
          ) : (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.calendarStrip}
              >
                {days.map((iso, i) => {
                  const info = describeDay(iso);
                  const entry = pricing?.byDate[iso];
                  // 'closed' e 'kolbed': non prenotabili dagli ospiti
                  const closed = isClosedForGuests(entry?.status);
                  const closedLabel = isOwner && entry?.status === 'kolbed' ? 'KOL&BED' : 'Chiuso';
                  const price = entry?.priceCents != null ? entry.priceCents / 100 : basePrice;
                  const isOverride = entry?.priceCents != null;
                  return (
                    <View
                      key={iso}
                      style={[
                        styles.dayCell,
                        { backgroundColor: closed ? colors.fill : colors.groupedBg },
                        i === 0 && { borderColor: theme.colors.primary.blue, borderWidth: 1 },
                      ]}
                      accessibilityLabel={`${info.weekday} ${info.day} ${info.month}: ${closed ? closedLabel.toLowerCase() : formatEuro(price)}`}
                    >
                      <Text style={[styles.dayMonth, { color: colors.secondary }]}>
                        {info.isFirstOfMonth || i === 0 ? info.month : ' '}
                      </Text>
                      <Text style={[styles.dayWeekday, { color: info.isWeekend ? theme.colors.primary.purple : colors.secondary }]}>
                        {info.weekday}
                      </Text>
                      <Text style={[styles.dayNumber, { color: closed ? colors.secondary : colors.text }]}>{info.day}</Text>
                      {closed ? (
                        <Text style={[styles.dayClosed, { color: theme.colors.error }]} numberOfLines={1}>
                          {closedLabel}
                        </Text>
                      ) : (
                        <Text
                          style={[
                            styles.dayPrice,
                            { color: isOverride ? theme.colors.primary.blue : colors.text },
                          ]}
                          numberOfLines={1}
                        >
                          {price > 0 ? formatEuro(Math.round(price)) : '—'}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </ScrollView>
              <Text style={[styles.calendarNote, { color: colors.secondary }]}>
                {pricing?.available
                  ? isOwner
                    ? 'Prezzi per notte del tuo calendario. Le date chiuse e quelle riservate a KOL&BED non sono prenotabili dagli ospiti.'
                    : 'Prezzi per notte impostati dall\'host. Le date chiuse non sono prenotabili; la disponibilità finale la conferma l\'host quando accetta la richiesta.'
                  : 'Calendario dell\'host non disponibile al momento: è indicato il prezzo base. La disponibilità la conferma l\'host quando accetta la richiesta.'}
              </Text>
            </>
          )}

          {/* Descrizione */}
          {!!description && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Descrizione</Text>
              <Text style={[styles.description, { color: colors.text }]}>
                {longDescription && !descriptionExpanded
                  ? `${description.slice(0, DESCRIPTION_PREVIEW_CHARS).trimEnd()}…`
                  : description}
              </Text>
              {longDescription && (
                <TouchableOpacity onPress={() => setDescriptionExpanded((v) => !v)} hitSlop={6}>
                  <Text style={styles.linkText}>{descriptionExpanded ? 'Mostra meno' : 'Mostra tutto'}</Text>
                </TouchableOpacity>
              )}
            </>
          )}

          {/* Servizi */}
          {amenities.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Servizi</Text>
              <View style={styles.amenities}>
                {amenities.map((a, i) => (
                  <View key={`${a}-${i}`} style={[styles.amenityChip, { backgroundColor: colors.groupedBg }]}>
                    <Text style={[styles.amenityText, { color: colors.text }]}>{a}</Text>
                  </View>
                ))}
              </View>
            </>
          )}

          {/* Posizione */}
          {hasLocation && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Posizione</Text>
              <View style={styles.mapPreview}>
                <MapView
                  style={StyleSheet.absoluteFill}
                  pointerEvents="none"
                  initialRegion={{ latitude: lat, longitude: lng, latitudeDelta: 0.03, longitudeDelta: 0.03 }}
                  scrollEnabled={false}
                  zoomEnabled={false}
                  pitchEnabled={false}
                  rotateEnabled={false}
                  toolbarEnabled={false}
                  showsUserLocation={false}
                >
                  <Marker coordinate={{ latitude: lat, longitude: lng }} pinColor={theme.colors.primary.blue} />
                </MapView>
              </View>
              <TouchableOpacity onPress={openInMaps} style={styles.inlineRow} hitSlop={6}>
                <Ionicons name="navigate-outline" size={16} color={theme.colors.primary.blue} />
                <Text style={styles.linkText}>Apri in Mappe</Text>
              </TouchableOpacity>
            </>
          )}

          {/* Host */}
          {host && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Host</Text>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => navigation.navigate('UserProfile', { userId: host.id })}
                accessibilityRole="button"
                accessibilityLabel={`Profilo di ${host.full_name || host.username || 'host'}`}
              >
                <Card style={styles.hostCard}>
                  <Avatar uri={host.avatar_url} size={52} />
                  <View style={styles.hostInfo}>
                    <Text style={[styles.hostName, { color: colors.text }]} numberOfLines={1}>
                      {host.full_name || host.username || 'Host'}
                      {isOwner ? ' (tu)' : ''}
                    </Text>
                    {!!host.username && (
                      <Text style={[styles.hostMeta, { color: colors.secondary }]} numberOfLines={1}>
                        @{host.username}
                      </Text>
                    )}
                    <Text style={[styles.hostMeta, { color: colors.secondary }]}>Vedi profilo</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={colors.secondary} />
                </Card>
              </TouchableOpacity>
            </>
          )}
        </View>
      </ScrollView>

      {/* Barra inferiore: prezzo + Prenota (non per il proprietario) */}
      <View style={[styles.footer, { borderTopColor: colors.separator, backgroundColor: colors.bg }]}>
        <View style={styles.footerPrice}>
          {todayPrice > 0 ? (
            <Text style={[styles.footerPriceValue, { color: colors.text }]}>
              {formatEuro(todayPrice)}
              <Text style={[styles.footerPriceUnit, { color: colors.secondary }]}> / notte</Text>
            </Text>
          ) : (
            <Text style={[styles.footerPriceUnit, { color: colors.secondary }]}>Prezzo su richiesta</Text>
          )}
          {todayInfo?.priceCents != null && todayPrice !== basePrice && (
            <Text style={[styles.footerPriceUnit, { color: colors.secondary }]}>prezzo di stanotte</Text>
          )}
        </View>
        {canBook ? (
          <TouchableOpacity
            style={styles.bookButton}
            onPress={() =>
              navigation.navigate('BookingRequest', { propertyId: property.id, ...(refSlug ? { refSlug } : {}) })
            }
            accessibilityRole="button"
          >
            <Text style={styles.bookButtonText}>Prenota</Text>
          </TouchableOpacity>
        ) : isOwner ? (
          <Text style={[styles.ownerNote, { color: colors.secondary }]}>
            È la tua struttura: non puoi prenotarla.
          </Text>
        ) : null}
      </View>

      {/* Visualizzatore foto a tutto schermo */}
      <Modal
        visible={viewerIndex !== null}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setViewerIndex(null)}
      >
        <View style={styles.viewer}>
          {viewerIndex !== null && (
            <FlatList
              data={images}
              keyExtractor={(uri, i) => `viewer-${uri}-${i}`}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              initialScrollIndex={viewerIndex}
              getItemLayout={(_, index) => ({ length: screenWidth, offset: screenWidth * index, index })}
              renderItem={({ item: uri }) => (
                <Image source={{ uri }} style={{ width: screenWidth, height: '100%' }} contentFit="contain" />
              )}
            />
          )}
          <TouchableOpacity
            style={[styles.viewerClose, { top: insets.top + 8 }]}
            onPress={() => setViewerIndex(null)}
            hitSlop={10}
            accessibilityLabel="Chiudi foto"
          >
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </Modal>

      <ReportSheet visible={!!reportTarget} target={reportTarget} onClose={() => setReportTarget(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing['2xl'],
    gap: theme.spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    ...theme.typography.headline,
    fontWeight: '700',
    flex: 1,
    marginHorizontal: 12,
    textAlign: 'center',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  stateTitle: {
    ...theme.typography.title3,
    fontWeight: '600',
    marginTop: theme.spacing.sm,
    textAlign: 'center',
  },
  stateText: {
    ...theme.typography.body,
    textAlign: 'center',
  },
  primaryButton: {
    marginTop: theme.spacing.md,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.md,
    borderRadius: theme.borderRadius.button,
    backgroundColor: theme.colors.primary.blue,
  },
  primaryButtonText: {
    ...theme.typography.headline,
    color: '#FFFFFF',
  },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: theme.spacing['3xl'] },

  galleryCounter: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  galleryCounterText: {
    ...theme.typography.caption1,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  galleryPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    ...theme.typography.subheadline,
    marginTop: theme.spacing.sm,
  },

  body: { padding: theme.spacing.screenPadding },
  title: {
    ...theme.typography.title2,
    fontWeight: '700',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  kindChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  kindChipText: {
    ...theme.typography.caption1,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  outlineChip: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  outlineChipText: {
    ...theme.typography.caption1,
    fontWeight: '500',
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  location: {
    ...theme.typography.subheadline,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.lg,
    marginTop: theme.spacing.md,
  },
  noticeText: {
    ...theme.typography.footnote,
    flex: 1,
  },
  factsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: theme.spacing.lg,
    marginTop: theme.spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  fact: {
    alignItems: 'center',
    minWidth: 64,
    gap: 2,
  },
  factValue: {
    ...theme.typography.headline,
  },
  factLabel: {
    ...theme.typography.caption1,
  },
  sectionTitle: {
    ...theme.typography.title3,
    fontWeight: '700',
    marginTop: theme.spacing['2xl'],
    marginBottom: theme.spacing.xs,
  },
  sectionSubtitle: {
    ...theme.typography.footnote,
    marginBottom: theme.spacing.md,
  },
  calendarLoading: {
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarStrip: {
    gap: 6,
    paddingRight: theme.spacing.screenPadding,
  },
  dayCell: {
    width: 58,
    paddingVertical: 8,
    borderRadius: theme.borderRadius.lg,
    alignItems: 'center',
  },
  dayMonth: {
    ...theme.typography.caption2,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  dayWeekday: {
    ...theme.typography.caption1,
  },
  dayNumber: {
    ...theme.typography.headline,
    marginVertical: 2,
  },
  dayPrice: {
    ...theme.typography.caption1,
    fontWeight: '700',
  },
  dayClosed: {
    ...theme.typography.caption2,
    fontWeight: '700',
  },
  calendarNote: {
    ...theme.typography.caption1,
    marginTop: theme.spacing.sm,
  },
  description: {
    ...theme.typography.body,
  },
  linkText: {
    ...theme.typography.subheadline,
    fontWeight: '600',
    color: theme.colors.primary.blue,
    marginTop: theme.spacing.xs,
  },
  amenities: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: theme.spacing.xs,
  },
  amenityChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  amenityText: {
    ...theme.typography.footnote,
  },
  mapPreview: {
    height: 170,
    borderRadius: theme.borderRadius.card,
    overflow: 'hidden',
    marginTop: theme.spacing.xs,
  },
  hostCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    marginTop: theme.spacing.xs,
  },
  hostInfo: { flex: 1 },
  hostName: {
    ...theme.typography.headline,
  },
  hostMeta: {
    ...theme.typography.footnote,
  },

  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerPrice: { flexShrink: 1 },
  footerPriceValue: {
    ...theme.typography.title3,
    fontWeight: '700',
  },
  footerPriceUnit: {
    ...theme.typography.footnote,
    fontWeight: '400',
  },
  bookButton: {
    paddingHorizontal: theme.spacing['2xl'],
    paddingVertical: theme.spacing.md,
    borderRadius: theme.borderRadius.button,
    backgroundColor: theme.colors.primary.blue,
  },
  bookButtonText: {
    ...theme.typography.headline,
    color: '#FFFFFF',
  },
  ownerNote: {
    ...theme.typography.footnote,
    flexShrink: 1,
    textAlign: 'right',
  },

  viewer: {
    flex: 1,
    backgroundColor: '#000000',
  },
  viewerClose: {
    position: 'absolute',
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
});
