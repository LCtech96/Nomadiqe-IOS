/**
 * Explore Map Screen
 * Mappa (Apple Maps, react-native-maps: nessuna API key) con le strutture attive e vista elenco.
 *
 * - Dati: GET /api/properties/explore del sito (ExploreService), prezzo di oggi dal calendario host
 *   se impostato, altrimenti prezzo base.
 * - La tab Esplora è montata solo se permissions.explore (MainTabs); qui c'è solo un controllo difensivo.
 * - Niente posizione del dispositivo per ora: nessuna richiesta di permesso localizzazione.
 * - Le strutture senza coordinate valide compaiono solo nell'elenco.
 * - Solo strutture approvate e con foto (ExploreService.getExploreProperties → isExplorePropertyPublic).
 * - Mappa: sopra il prezzo di ogni struttura c'è una piccola card con la prima foto (PropertyMapMarker).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Keyboard,
  Image as RNImage,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import MapView, { Marker, type Region } from 'react-native-maps';

import { Card } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { ExploreService, formatEuro, type ExploreProperty } from '../../services/explore.service';
import type { ExploreScreenProps } from '../../types/navigation';

type ViewMode = 'map' | 'list';

/** Vista iniziale quando non ci sono strutture con coordinate: Italia intera */
const ITALY_REGION: Region = {
  latitude: 42.5,
  longitude: 12.5,
  latitudeDelta: 9,
  longitudeDelta: 9,
};

const MAP_EDGE_PADDING = { top: 80, right: 48, bottom: 180, left: 48 };

/** Prezzo mostrato: quello di oggi dal calendario host, altrimenti il prezzo base */
function displayPrice(p: ExploreProperty): number {
  return p.todayPrice ?? p.pricePerNight;
}

function hasCoords(p: ExploreProperty): p is ExploreProperty & { latitude: number; longitude: number } {
  return p.latitude !== null && p.longitude !== null;
}

/** Regione che contiene tutte le coordinate (per la prima inquadratura). */
function regionFor(points: Array<{ latitude: number; longitude: number }>): Region {
  if (points.length === 0) return ITALY_REGION;
  if (points.length === 1) {
    return { latitude: points[0].latitude, longitude: points[0].longitude, latitudeDelta: 0.08, longitudeDelta: 0.08 };
  }
  let minLat = 90;
  let maxLat = -90;
  let minLng = 180;
  let maxLng = -180;
  for (const p of points) {
    minLat = Math.min(minLat, p.latitude);
    maxLat = Math.max(maxLat, p.latitude);
    minLng = Math.min(minLng, p.longitude);
    maxLng = Math.max(maxLng, p.longitude);
  }
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(0.05, (maxLat - minLat) * 1.4),
    longitudeDelta: Math.max(0.05, (maxLng - minLng) * 1.4),
  };
}

/** Dimensioni del segnaposto in mappa: card foto sopra il cartellino del prezzo. */
const MARKER_CARD_WIDTH = 116;
const MARKER_PHOTO_HEIGHT = 72;
const MARKER_CARD_PADDING = 3;
const MARKER_GAP = 4;
const MARKER_PRICE_HEIGHT = 26;
const MARKER_TOTAL_HEIGHT = MARKER_PHOTO_HEIGHT + MARKER_CARD_PADDING * 2 + MARKER_GAP + MARKER_PRICE_HEIGHT;

interface PropertyMapMarkerProps {
  property: ExploreProperty & { latitude: number; longitude: number };
  isSelected: boolean;
  isDark: boolean;
  textColor: string;
  separatorColor: string;
  onSelect: (id: string) => void;
}

/**
 * Segnaposto con card foto sopra il prezzo. Su iOS le viste personalizzate dei Marker vengono
 * "fotografate": tracksViewChanges resta true finché la foto non è caricata (o dopo 4 s), poi
 * false per non ridisegnare di continuo. La punta del segnaposto è in fondo al prezzo
 * (centerOffset su iOS, anchor su Android).
 */
const PropertyMapMarker = React.memo(function PropertyMapMarker({
  property: p,
  isSelected,
  isDark,
  textColor,
  separatorColor,
  onSelect,
}: PropertyMapMarkerProps) {
  const [tracksViewChanges, setTracksViewChanges] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setTracksViewChanges(false), 4000);
    return () => clearTimeout(timer);
  }, []);
  const stopTracking = useCallback(() => setTracksViewChanges(false), []);
  const price = displayPrice(p);
  const cardBg = isDark ? theme.colors.dark.secondaryBackground : '#FFFFFF';
  const borderColor = isSelected ? theme.colors.primary.blue : separatorColor;

  return (
    <Marker
      coordinate={{ latitude: p.latitude, longitude: p.longitude }}
      onPress={() => onSelect(p.id)}
      stopPropagation
      tracksViewChanges={tracksViewChanges}
      anchor={{ x: 0.5, y: 1 }}
      centerOffset={{ x: 0, y: -MARKER_TOTAL_HEIGHT / 2 }}
      zIndex={isSelected ? 2 : 1}
      accessibilityLabel={`${p.name}, ${formatEuro(price)} a notte`}
    >
      <View style={styles.markerWrap}>
        <View style={[styles.markerCard, { backgroundColor: cardBg, borderColor }]}>
          <RNImage
            source={{ uri: p.images[0] }}
            style={styles.markerPhoto}
            resizeMode="cover"
            onLoad={stopTracking}
            onError={stopTracking}
          />
        </View>
        <View
          style={[
            styles.priceTag,
            styles.markerPriceTag,
            isSelected
              ? { backgroundColor: theme.colors.primary.blue, borderColor: theme.colors.primary.blue }
              : { backgroundColor: cardBg, borderColor: separatorColor },
          ]}
        >
          <Text style={[styles.priceTagText, { color: isSelected ? '#FFFFFF' : textColor }]}>
            {price > 0 ? formatEuro(price) : 'Vedi'}
          </Text>
        </View>
      </View>
    </Marker>
  );
});

function matchesQuery(p: ExploreProperty, q: string): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return (
    p.name.toLowerCase().includes(needle) ||
    p.city.toLowerCase().includes(needle) ||
    p.country.toLowerCase().includes(needle)
  );
}

function locationText(p: { city: string; country: string }): string {
  return [p.city, p.country].filter(Boolean).join(', ');
}

export default function ExploreMapScreen({ navigation }: ExploreScreenProps<'ExploreMap'>) {
  const { user, permissions } = useAuth();
  const { isDark } = useTheme();

  const [properties, setProperties] = useState<ExploreProperty[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('map');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const mapRef = useRef<MapView | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const viewerId = user?.id ?? null;

  const colors = useMemo(() => {
    const c = isDark ? theme.colors.dark : theme.colors.light;
    return {
      bg: c.background,
      text: c.label,
      secondary: c.secondaryLabel,
      fill: c.tertiaryFill,
      card: c.card,
      separator: c.opaqueSeparator,
    };
  }, [isDark]);

  const load = useCallback(
    async (mode: 'initial' | 'refresh') => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      try {
        const list = await ExploreService.getExploreProperties(viewerId, controller.signal);
        if (controller.signal.aborted) return;
        setProperties(list);
        setError(null);
        setSelectedId((prev) => (prev && list.some((p) => p.id === prev) ? prev : null));
      } catch (e) {
        if (controller.signal.aborted) return;
        console.warn('[Explore] caricamento strutture:', e);
        setError('Impossibile caricare le strutture. Controlla la connessione e riprova.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [viewerId]
  );

  useEffect(() => {
    if (!permissions.explore) return;
    load('initial');
    return () => abortRef.current?.abort();
  }, [load, permissions.explore]);

  const filtered = useMemo(() => properties.filter((p) => matchesQuery(p, query.trim())), [properties, query]);
  const mappable = useMemo(() => filtered.filter(hasCoords), [filtered]);
  const withoutCoords = filtered.length - mappable.length;
  const selected = useMemo(() => filtered.find((p) => p.id === selectedId) ?? null, [filtered, selectedId]);

  // Inquadra le strutture visibili quando cambiano (caricamento o ricerca)
  // (solo quando cambia l'insieme di id, non a ogni nuovo array con le stesse strutture)
  const mappableKey = useMemo(() => mappable.map((p) => p.id).join(','), [mappable]);
  const mappableRef = useRef(mappable);
  mappableRef.current = mappable;
  useEffect(() => {
    const points = mappableRef.current;
    if (!mapReady || !mapRef.current || points.length === 0) return;
    if (points.length === 1) {
      mapRef.current.animateToRegion(regionFor(points), 350);
      return;
    }
    mapRef.current.fitToCoordinates(
      points.map((p) => ({ latitude: p.latitude, longitude: p.longitude })),
      { edgePadding: MAP_EDGE_PADDING, animated: true }
    );
  }, [mapReady, mappableKey]);

  const openProperty = (propertyId: string) => {
    Keyboard.dismiss();
    navigation.navigate('PropertyDetail', { propertyId });
  };

  // ── Controllo difensivo permessi ─────────────────────────────────────────
  if (!permissions.explore) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
        <View style={styles.centered}>
          <Ionicons name="lock-closed-outline" size={48} color={colors.secondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Esplora non disponibile</Text>
          <Text style={[styles.emptyText, { color: colors.secondary }]}>
            Questa sezione non è attiva per il tuo account.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // ── Render ───────────────────────────────────────────────────────────────
  const renderListItem = ({ item }: { item: ExploreProperty }) => {
    const price = displayPrice(item);
    return (
      <TouchableOpacity activeOpacity={0.8} onPress={() => openProperty(item.id)}>
        <Card padding={false} style={styles.listCard}>
          <View>
            {item.images[0] ? (
              <Image source={{ uri: item.images[0] }} style={styles.listImage} contentFit="cover" transition={150} />
            ) : (
              <View style={[styles.listImage, styles.imagePlaceholder, { backgroundColor: colors.fill }]}>
                <Ionicons name="home-outline" size={40} color={colors.secondary} />
              </View>
            )}
            {price > 0 && (
              <View style={styles.listPriceBadge}>
                <Text style={styles.listPriceText}>{formatEuro(price)}</Text>
                <Text style={styles.listPriceUnit}> / notte</Text>
              </View>
            )}
            <View style={styles.kindBadge}>
              <Text style={styles.kindBadgeText} numberOfLines={1}>
                {item.kindLabel}
              </Text>
            </View>
          </View>
          <View style={styles.listInfo}>
            <Text style={[styles.listTitle, { color: colors.text }]} numberOfLines={1}>
              {item.name || 'Struttura'}
            </Text>
            {!!locationText(item) && (
              <View style={styles.row}>
                <Ionicons name="location-outline" size={14} color={colors.secondary} />
                <Text style={[styles.listMeta, { color: colors.secondary }]} numberOfLines={1}>
                  {locationText(item)}
                </Text>
              </View>
            )}
            <View style={[styles.row, styles.listFooter]}>
              {item.maxGuests ? (
                <View style={styles.row}>
                  <Ionicons name="people-outline" size={14} color={colors.secondary} />
                  <Text style={[styles.listMeta, { color: colors.secondary }]}>
                    {item.maxGuests} {item.maxGuests === 1 ? 'ospite' : 'ospiti'}
                  </Text>
                </View>
              ) : null}
              {item.rating && item.rating > 0 ? (
                <View style={[styles.row, styles.ratingRow]}>
                  <Ionicons name="star" size={13} color={theme.colors.system.yellow} />
                  <Text style={[styles.listMeta, { color: colors.text }]}>
                    {item.rating.toFixed(1).replace('.', ',')}
                    {item.reviewCount > 0 ? ` (${item.reviewCount})` : ''}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  const firstLoad = loading && properties.length === 0;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
      {/* Header: titolo + Mappa/Lista */}
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Esplora</Text>
        <View style={[styles.segment, { backgroundColor: colors.fill }]}>
          {(['map', 'list'] as const).map((mode) => {
            const active = viewMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                onPress={() => {
                  Keyboard.dismiss();
                  setViewMode(mode);
                }}
                style={[styles.segmentItem, active && { backgroundColor: isDark ? theme.colors.dark.tertiaryBackground : '#FFFFFF' }]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={mode === 'map' ? 'Vista mappa' : 'Vista elenco'}
              >
                <Ionicons
                  name={mode === 'map' ? 'map-outline' : 'list-outline'}
                  size={16}
                  color={active ? theme.colors.primary.blue : colors.secondary}
                />
                <Text style={[styles.segmentText, { color: active ? theme.colors.primary.blue : colors.secondary }]}>
                  {mode === 'map' ? 'Mappa' : 'Lista'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Ricerca per nome, città o paese */}
      <View style={[styles.searchBar, { backgroundColor: colors.fill }]}>
        <Ionicons name="search" size={18} color={colors.secondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Cerca per nome, città o paese"
          placeholderTextColor={colors.secondary}
          style={[styles.searchInput, { color: colors.text }]}
          returnKeyType="search"
          autoCorrect={false}
          clearButtonMode="never"
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Cancella ricerca">
            <Ionicons name="close-circle" size={18} color={colors.secondary} />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.content}>
        {/* Mappa: sempre montata (mantiene la posizione), coperta dall'elenco in vista Lista */}
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          // Prima inquadratura: Italia; poi fitToCoordinates sulle strutture caricate
          initialRegion={ITALY_REGION}
          onMapReady={() => setMapReady(true)}
          onPress={() => setSelectedId(null)}
          showsUserLocation={false}
          showsMyLocationButton={false}
          pitchEnabled={false}
          rotateEnabled={false}
          toolbarEnabled={false}
        >
          {mappable.map((p) => {
            const isSelected = p.id === selectedId;
            return (
              <PropertyMapMarker
                // key con lo stato di selezione: ridisegna card e cartellino quando cambia
                key={`${p.id}-${isSelected ? 's' : 'n'}`}
                property={p}
                isSelected={isSelected}
                isDark={isDark}
                textColor={colors.text}
                separatorColor={colors.separator}
                onSelect={setSelectedId}
              />
            );
          })}
        </MapView>

        {viewMode === 'map' && (
          <>
            {/* Avvisi sopra la mappa */}
            <View style={styles.mapTopRow} pointerEvents="box-none">
              {!firstLoad && (
                <View style={[styles.mapChip, { backgroundColor: colors.card }]}>
                  <Text style={[styles.mapChipText, { color: colors.text }]}>
                    {mappable.length} {mappable.length === 1 ? 'struttura' : 'strutture'} sulla mappa
                  </Text>
                </View>
              )}
              <TouchableOpacity
                style={[styles.mapButton, { backgroundColor: colors.card }]}
                onPress={() => load('refresh')}
                disabled={refreshing || loading}
                accessibilityLabel="Aggiorna strutture"
              >
                {refreshing || loading ? (
                  <ActivityIndicator size="small" color={theme.colors.primary.blue} />
                ) : (
                  <Ionicons name="refresh" size={18} color={theme.colors.primary.blue} />
                )}
              </TouchableOpacity>
            </View>
            {withoutCoords > 0 && !firstLoad && (
              <TouchableOpacity
                style={[styles.noCoordsChip, { backgroundColor: colors.card }]}
                onPress={() => setViewMode('list')}
                activeOpacity={0.8}
              >
                <Ionicons name="information-circle-outline" size={16} color={colors.secondary} />
                <Text style={[styles.noCoordsText, { color: colors.secondary }]}>
                  {withoutCoords === 1
                    ? '1 struttura senza posizione: vedila nella lista'
                    : `${withoutCoords} strutture senza posizione: vedile nella lista`}
                </Text>
              </TouchableOpacity>
            )}

            {firstLoad && (
              <View style={[styles.mapOverlayCenter, { backgroundColor: colors.card }]}>
                <ActivityIndicator size="small" color={theme.colors.primary.blue} />
                <Text style={[styles.overlayText, { color: colors.secondary }]}>Caricamento strutture…</Text>
              </View>
            )}
            {!firstLoad && error && properties.length === 0 && (
              <View style={[styles.mapOverlayCenter, { backgroundColor: colors.card }]}>
                <Text style={[styles.overlayText, { color: colors.text }]}>{error}</Text>
                <TouchableOpacity onPress={() => load('initial')} style={styles.retryButton}>
                  <Text style={styles.retryText}>Riprova</Text>
                </TouchableOpacity>
              </View>
            )}
            {!firstLoad && !error && filtered.length === 0 && (
              <View style={[styles.mapOverlayCenter, { backgroundColor: colors.card }]}>
                <Text style={[styles.overlayText, { color: colors.secondary }]}>
                  {query.trim() ? 'Nessuna struttura trovata per questa ricerca.' : 'Nessuna struttura disponibile.'}
                </Text>
              </View>
            )}

            {/* Anteprima della struttura selezionata */}
            {selected && (
              <TouchableOpacity
                activeOpacity={0.9}
                style={styles.previewWrap}
                onPress={() => openProperty(selected.id)}
                accessibilityRole="button"
                accessibilityLabel={`Apri ${selected.name}`}
              >
                <Card padding={false} style={styles.previewCard}>
                  {selected.images[0] ? (
                    <Image source={{ uri: selected.images[0] }} style={styles.previewImage} contentFit="cover" transition={150} />
                  ) : (
                    <View style={[styles.previewImage, styles.imagePlaceholder, { backgroundColor: colors.fill }]}>
                      <Ionicons name="home-outline" size={28} color={colors.secondary} />
                    </View>
                  )}
                  <View style={styles.previewInfo}>
                    <Text style={[styles.previewTitle, { color: colors.text }]} numberOfLines={2}>
                      {selected.name || 'Struttura'}
                    </Text>
                    {!!locationText(selected) && (
                      <Text style={[styles.previewMeta, { color: colors.secondary }]} numberOfLines={1}>
                        {locationText(selected)}
                      </Text>
                    )}
                    {displayPrice(selected) > 0 && (
                      <Text style={styles.previewPrice}>
                        {formatEuro(displayPrice(selected))}
                        <Text style={[styles.previewMeta, { color: colors.secondary }]}> / notte</Text>
                      </Text>
                    )}
                  </View>
                  <TouchableOpacity
                    onPress={() => setSelectedId(null)}
                    hitSlop={10}
                    style={styles.previewClose}
                    accessibilityLabel="Chiudi anteprima"
                  >
                    <Ionicons name="close" size={18} color={colors.secondary} />
                  </TouchableOpacity>
                </Card>
              </TouchableOpacity>
            )}
          </>
        )}

        {viewMode === 'list' && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
            {firstLoad ? (
              <View style={styles.centered}>
                <ActivityIndicator size="large" color={theme.colors.primary.blue} />
              </View>
            ) : (
              <FlatList
                data={filtered}
                keyExtractor={(p) => p.id}
                renderItem={renderListItem}
                contentContainerStyle={styles.listContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => load('refresh')}
                    tintColor={theme.colors.primary.blue}
                  />
                }
                ListHeaderComponent={
                  // SDK 58: ListHeaderComponent non accetta più null (undefined = nessun header)
                  filtered.length > 0 ? (
                    <Text style={[styles.countText, { color: colors.secondary }]}>
                      {filtered.length} {filtered.length === 1 ? 'struttura trovata' : 'strutture trovate'}
                    </Text>
                  ) : undefined
                }
                ListEmptyComponent={
                  <View style={styles.emptyBox}>
                    <Ionicons name="map-outline" size={48} color={colors.secondary} />
                    <Text style={[styles.emptyText, { color: colors.secondary }]}>
                      {error && properties.length === 0
                        ? error
                        : query.trim()
                          ? 'Nessuna struttura trovata per questa ricerca.'
                          : 'Nessuna struttura disponibile.'}
                    </Text>
                    {error && properties.length === 0 && (
                      <TouchableOpacity onPress={() => load('initial')} style={styles.retryButton}>
                        <Text style={styles.retryText}>Riprova</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                }
              />
            )}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.screenPadding,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.md,
  },
  headerTitle: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
  },
  segment: {
    flexDirection: 'row',
    borderRadius: theme.borderRadius.lg,
    padding: 2,
  },
  segmentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.md,
  },
  segmentText: {
    ...theme.typography.footnote,
    fontWeight: '600',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: theme.spacing.screenPadding,
    marginBottom: theme.spacing.md,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: theme.borderRadius.lg,
  },
  searchInput: {
    flex: 1,
    ...theme.typography.body,
    paddingVertical: 0,
  },
  content: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },

  // Mappa
  priceTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  markerWrap: {
    alignItems: 'center',
    width: MARKER_CARD_WIDTH,
  },
  markerCard: {
    width: MARKER_CARD_WIDTH,
    padding: MARKER_CARD_PADDING,
    borderRadius: 12,
    borderWidth: 1.5,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  markerPhoto: {
    width: MARKER_CARD_WIDTH - MARKER_CARD_PADDING * 2 - 3,
    height: MARKER_PHOTO_HEIGHT,
    borderRadius: 9,
    backgroundColor: '#8E8E93',
  },
  markerPriceTag: {
    marginTop: MARKER_GAP,
    height: MARKER_PRICE_HEIGHT,
    justifyContent: 'center',
    paddingVertical: 0,
  },
  priceTagText: {
    ...theme.typography.footnote,
    fontWeight: '700',
  },
  mapTopRow: {
    position: 'absolute',
    top: theme.spacing.md,
    left: theme.spacing.screenPadding,
    right: theme.spacing.screenPadding,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mapChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    ...theme.shadows.card,
  },
  mapChipText: {
    ...theme.typography.footnote,
    fontWeight: '600',
  },
  mapButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
    ...theme.shadows.card,
  },
  noCoordsChip: {
    position: 'absolute',
    top: 60,
    left: theme.spacing.screenPadding,
    right: theme.spacing.screenPadding,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    ...theme.shadows.card,
  },
  noCoordsText: {
    ...theme.typography.footnote,
    flex: 1,
  },
  mapOverlayCenter: {
    position: 'absolute',
    top: '40%',
    left: theme.spacing['3xl'],
    right: theme.spacing['3xl'],
    alignItems: 'center',
    padding: theme.spacing.lg,
    borderRadius: theme.borderRadius.card,
    gap: 8,
    ...theme.shadows.card,
  },
  overlayText: {
    ...theme.typography.subheadline,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.borderRadius.button,
    backgroundColor: theme.colors.primary.blue,
  },
  retryText: {
    ...theme.typography.subheadline,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  previewWrap: {
    position: 'absolute',
    left: theme.spacing.screenPadding,
    right: theme.spacing.screenPadding,
    bottom: theme.spacing.lg,
  },
  previewCard: {
    flexDirection: 'row',
    overflow: 'hidden',
  },
  previewImage: {
    width: 104,
    height: 104,
  },
  previewInfo: {
    flex: 1,
    padding: theme.spacing.md,
    paddingRight: 32,
    justifyContent: 'center',
    gap: 2,
  },
  previewTitle: {
    ...theme.typography.headline,
  },
  previewMeta: {
    ...theme.typography.footnote,
    fontWeight: '400',
  },
  previewPrice: {
    ...theme.typography.subheadline,
    fontWeight: '700',
    color: theme.colors.primary.blue,
    marginTop: 2,
  },
  previewClose: {
    position: 'absolute',
    top: 8,
    right: 8,
  },

  // Elenco
  listContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: theme.spacing['4xl'],
  },
  countText: {
    ...theme.typography.footnote,
    marginBottom: theme.spacing.sm,
  },
  listCard: {
    overflow: 'hidden',
    marginBottom: theme.spacing.lg,
  },
  listImage: {
    width: '100%',
    height: 190,
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  listPriceBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'baseline',
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  listPriceText: {
    ...theme.typography.subheadline,
    fontWeight: '700',
    color: '#000000',
  },
  listPriceUnit: {
    ...theme.typography.caption1,
    color: '#3C3C43',
  },
  kindBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    maxWidth: '60%',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  kindBadgeText: {
    ...theme.typography.caption2,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  listInfo: {
    padding: theme.spacing.md,
    gap: 4,
  },
  listTitle: {
    ...theme.typography.headline,
  },
  listMeta: {
    ...theme.typography.footnote,
  },
  listFooter: {
    gap: theme.spacing.md,
    marginTop: 2,
  },
  ratingRow: { marginLeft: 'auto' },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: theme.spacing['5xl'],
    gap: theme.spacing.sm,
  },
  emptyTitle: {
    ...theme.typography.title3,
    fontWeight: '600',
    marginTop: theme.spacing.md,
  },
  emptyText: {
    ...theme.typography.body,
    textAlign: 'center',
  },
});
