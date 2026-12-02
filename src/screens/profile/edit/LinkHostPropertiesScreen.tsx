/**
 * Strutture di un host da link condiviso (LinkOnlyStack 'AccountLinkHostProperties',
 * params { hostId, refSlug? }): versione nativa di /share/<hostId> del sito, la pagina a cui
 * portano i link /r/<slug> senza struttura specifica.
 *
 * Dati: GET /api/share/<hostId> (route pubblica, la stessa della pagina del sito): host
 * (nome, username, avatar; 404 se nascosto o inesistente) e strutture attive con foto approvate
 * (o senza stato). Tocco su una struttura → PropertyDetail dello stesso stack.
 * Il refSlug (attribuzione referral) arriva come parametro e passa alla scheda struttura e da
 * lì alla richiesta di prenotazione (bookingReferralSlug), come ?ref_slug= sul sito.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

import { Avatar, Button } from '../../../components/ui';
import { useAuth } from '../../../contexts/AuthContext';
import { theme } from '../../../theme';
import { apiGet, isApiError } from '../../../services/api';
import { formatEuro, normalizeDisplayName, resolveMediaUrl, visiblePropertyImages } from '../../../services/explore.service';
import { propertyDisplayName } from '../../../services/properties.service';
import type { LinkOnlyScreenProps } from '../../../types/navigation';
import { EmptyState, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

const TEXTS = {
  title: "Strutture dell'host",
  loading: 'Caricamento…',
  heading: (name: string) => `Strutture di ${name}`,
  subtitle: 'Scegli una struttura per vedere foto, disponibilità e prezzi.',
  hostFallback: 'Host',
  viewProfile: "Profilo dell'host",
  empty: 'Nessuna struttura disponibile',
  emptyHint: 'Questo host al momento non ha strutture pubblicate.',
  notFound: 'Host non trovato',
  notFoundHint: 'Il link non è più valido oppure il profilo non è pubblico.',
  error: 'Impossibile caricare le strutture.',
  retry: 'Riprova',
  perNight: '/ notte',
  guests: (n: number) => (n === 1 ? '1 ospite' : `${n} ospiti`),
} as const;

/** Id accettato nel percorso della route (niente caratteri che cambierebbero l'URL). */
const HOST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

interface ShareHost {
  id: string;
  full_name?: string | null;
  username?: string | null;
  avatar_url?: string | null;
}

interface ShareProperty {
  id: string;
  name?: string | null;
  title?: string | null;
  city?: string | null;
  country?: string | null;
  price_per_night?: number | string | null;
  max_guests?: number | null;
  images?: unknown;
  media_approval_status?: string | null;
  owner_id?: string | null;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error'; message: string | null }
  | { status: 'ready'; host: ShareHost; properties: ShareProperty[] };

export default function LinkHostPropertiesScreen({ navigation, route }: LinkOnlyScreenProps<'AccountLinkHostProperties'>) {
  const { hostId, refSlug } = route.params;
  const { user } = useAuth();
  const p = useBookingPalette();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (mode: 'initial' | 'refresh') => {
      if (!HOST_ID_RE.test(String(hostId ?? ''))) {
        setState({ status: 'notFound' });
        return;
      }
      if (mode === 'initial') setState({ status: 'loading' });
      else setRefreshing(true);
      try {
        const res = await apiGet<{ host?: ShareHost | null; properties?: ShareProperty[] | null }>(
          `/api/share/${encodeURIComponent(hostId)}`,
          undefined,
          { auth: false }
        );
        if (!res?.host?.id) {
          setState({ status: 'notFound' });
        } else {
          const properties = (Array.isArray(res.properties) ? res.properties : []).filter(
            (row): row is ShareProperty => !!row && typeof row.id === 'string'
          );
          setState({ status: 'ready', host: res.host, properties });
        }
      } catch (err) {
        if (isApiError(err) && err.status === 404) {
          setState({ status: 'notFound' });
        } else if (mode === 'initial') {
          setState({ status: 'error', message: isApiError(err) || err instanceof Error ? err.message : null });
        }
        // Pull-to-refresh fallito: restano i dati già mostrati
      } finally {
        if (mode === 'refresh') setRefreshing(false);
      }
    },
    [hostId]
  );

  useEffect(() => {
    load('initial');
  }, [load]);

  // Come /share/<hostId> del sito, che aggiunge ?ref_slug= ai link delle strutture: lo slug
  // arriva fino alla richiesta di prenotazione (bookingReferralSlug)
  const openProperty = (propertyId: string) => {
    navigation.navigate('PropertyDetail', { propertyId, ...(refSlug ? { refSlug } : {}) });
  };

  const renderHeader = (host: ShareHost) => {
    const name = normalizeDisplayName(host.full_name) || host.username || TEXTS.hostFallback;
    return (
      <View style={styles.hostBlock}>
        <View style={styles.hostRow}>
          <Avatar uri={resolveMediaUrl(host.avatar_url) || null} size={56} />
          <View style={styles.hostInfo}>
            <Text style={[styles.hostName, { color: p.text }]} numberOfLines={2}>
              {TEXTS.heading(name)}
            </Text>
            {host.username ? (
              <Text style={[styles.hostUsername, { color: p.secondary }]} numberOfLines={1}>
                @{host.username}
              </Text>
            ) : null}
          </View>
        </View>
        <Text style={[styles.subtitle, { color: p.secondary }]}>{TEXTS.subtitle}</Text>
        <Button
          variant="outline"
          size="sm"
          onPress={() => navigation.navigate('UserProfile', { userId: host.id })}
          style={styles.profileButton}
        >
          {TEXTS.viewProfile}
        </Button>
      </View>
    );
  };

  const renderProperty = ({ item }: { item: ShareProperty }) => {
    const image = visiblePropertyImages(item, user?.id ?? null)[0];
    const name = normalizeDisplayName(propertyDisplayName(item)) || TEXTS.title;
    const location = [item.city, item.country].filter((v) => typeof v === 'string' && v.trim()).join(', ');
    const price = Number(item.price_per_night);
    const guests = Number(item.max_guests);
    return (
      <TouchableOpacity
        style={[styles.propertyCard, { backgroundColor: p.card }]}
        onPress={() => openProperty(item.id)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={name}
      >
        {image ? (
          <Image source={{ uri: image }} style={styles.propertyImage} contentFit="cover" />
        ) : (
          <View style={[styles.propertyImage, styles.imagePlaceholder]}>
            <Ionicons name="business-outline" size={32} color={p.secondary} />
          </View>
        )}
        <View style={styles.propertyBody}>
          <Text style={[styles.propertyName, { color: p.text }]} numberOfLines={2}>
            {name}
          </Text>
          {location ? (
            <View style={styles.metaRow}>
              <Ionicons name="location-outline" size={14} color={p.secondary} />
              <Text style={[styles.metaText, { color: p.secondary }]} numberOfLines={1}>
                {location}
              </Text>
            </View>
          ) : null}
          <View style={styles.priceRow}>
            {Number.isFinite(price) && price > 0 ? (
              <Text style={[styles.price, { color: p.text }]}>
                {formatEuro(price)} <Text style={[styles.perNight, { color: p.secondary }]}>{TEXTS.perNight}</Text>
              </Text>
            ) : (
              <View />
            )}
            {Number.isFinite(guests) && guests > 0 ? (
              <Text style={[styles.metaText, { color: p.secondary }]}>{TEXTS.guests(guests)}</Text>
            ) : null}
          </View>
        </View>
        <Ionicons name="chevron-forward" size={20} color={p.secondary} style={styles.chevron} />
      </TouchableOpacity>
    );
  };

  let content: React.ReactNode;
  if (state.status === 'loading') {
    content = (
      <View style={bookingStyles.centered}>
        <ActivityIndicator color={theme.colors.primary.blue} />
        <Text style={[styles.loadingText, { color: p.secondary }]}>{TEXTS.loading}</Text>
      </View>
    );
  } else if (state.status === 'notFound') {
    content = (
      <View style={bookingStyles.centered}>
        <EmptyState icon="person-circle-outline" text={TEXTS.notFound} hint={TEXTS.notFoundHint} />
        <Button variant="outline" onPress={() => load('initial')} style={styles.retryButton}>
          {TEXTS.retry}
        </Button>
      </View>
    );
  } else if (state.status === 'error') {
    content = (
      <View style={bookingStyles.centered}>
        <EmptyState icon="cloud-offline-outline" text={TEXTS.error} hint={state.message ?? undefined} />
        <Button onPress={() => load('initial')} style={styles.retryButton}>
          {TEXTS.retry}
        </Button>
      </View>
    );
  } else {
    const { host, properties } = state;
    content = (
      <FlatList
        data={properties}
        keyExtractor={(item) => item.id}
        renderItem={renderProperty}
        contentContainerStyle={bookingStyles.scroll}
        ListHeaderComponent={renderHeader(host)}
        ListEmptyComponent={<EmptyState icon="business-outline" text={TEXTS.empty} hint={TEXTS.emptyHint} />}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load('refresh')}
            tintColor={theme.colors.primary.blue}
          />
        }
      />
    );
  }

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} />
      {content}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingText: { ...theme.typography.footnote, marginTop: theme.spacing.md },
  retryButton: { marginTop: theme.spacing.md, alignSelf: 'stretch' },
  hostBlock: { marginBottom: theme.spacing.lg },
  hostRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  hostInfo: { flex: 1 },
  hostName: { ...theme.typography.title3, fontWeight: '700' },
  hostUsername: { ...theme.typography.footnote, marginTop: 2 },
  subtitle: { ...theme.typography.subheadline, marginTop: theme.spacing.md },
  profileButton: { marginTop: theme.spacing.md, alignSelf: 'flex-start' },
  propertyCard: {
    borderRadius: theme.borderRadius.xl,
    marginBottom: theme.spacing.md,
    overflow: 'hidden',
  },
  propertyImage: { width: '100%', height: 180, backgroundColor: 'rgba(120,120,128,0.2)' },
  imagePlaceholder: { justifyContent: 'center', alignItems: 'center' },
  propertyBody: { padding: theme.spacing.md, paddingRight: theme.spacing['2xl'] },
  propertyName: { ...theme.typography.headline },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  metaText: { ...theme.typography.footnote, flexShrink: 1 },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: theme.spacing.sm,
  },
  price: { ...theme.typography.headline },
  perNight: { ...theme.typography.footnote },
  chevron: { position: 'absolute', right: theme.spacing.md, bottom: theme.spacing.md + 2 },
});
