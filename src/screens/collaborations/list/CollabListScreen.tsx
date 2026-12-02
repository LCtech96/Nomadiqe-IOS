/**
 * Le mie collaborazioni (ProfileStack 'CollabList', params { initialStatus?: string } | undefined).
 * Versione nativa di app/collaborations/page.tsx del sito (components/collaborations/collab-list-client.tsx),
 * per ogni ruolo (host, creator, jolly, viaggiatore con prenotazioni di servizi).
 *
 * - Filtri per stato (Tutte, In attesa, Accordo in corso, Contratto in corso, Attiva, Completata,
 *   Rifiutata, Annullata, Scaduta) inviati al server come ?status= (GET /api/collaborations/mine).
 *   initialStatus viene validato ('all' se sconosciuto).
 * - Ogni riga: controparte, ruolo · obiettivo, data · step x di 5, prossima azione, stato.
 *   Il tocco apre il dettaglio nativo (COLLAB_DETAIL_ROUTE).
 * - Ricarica a ogni ritorno sulla schermata (dopo un'azione nel dettaglio) e con pull-to-refresh;
 *   errore con "Riprova".
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';

import { Button } from '../../../components/ui';
import { theme } from '../../../theme';
import {
  COLLAB_DETAIL_ROUTE,
  COLLAB_STATUS_FILTERS,
  collabDetailParams,
  getMyCollabList,
  parseCollabStatusFilter,
  type CollabListItem,
  type CollabStatusFilter,
} from '../../../services/collaborationLists.service';
import type { ProfileScreenProps } from '../../../types/navigation';
import { EmptyState, Notice, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';
import { CollabRow } from './CollabRow';

const TEXTS = {
  title: 'Le mie collaborazioni',
  empty: 'Nessuna collaborazione ancora.',
  emptyHint: 'Le richieste di collaborazione che invii o ricevi compaiono qui.',
  emptyFiltered: 'Nessuna collaborazione con questo stato.',
  emptyFilteredHint: 'Prova un altro filtro oppure "Tutte".',
  loadError: 'Impossibile caricare le collaborazioni. Trascina verso il basso per riprovare.',
  refreshError: 'Aggiornamento non riuscito: i dati potrebbero non essere aggiornati.',
  retry: 'Riprova',
};

export default function CollabListScreen({ navigation, route }: ProfileScreenProps<'CollabList'>) {
  const p = useBookingPalette();
  const initialStatus = route.params?.initialStatus;
  const [filter, setFilter] = useState<CollabStatusFilter>(() => parseCollabStatusFilter(initialStatus));
  const [items, setItems] = useState<CollabListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  /** Solo l'ultima richiesta aggiorna lo stato (cambio filtro rapido, smontaggio) */
  const requestRef = useRef(0);

  useEffect(
    () => () => {
      requestRef.current += 1;
    },
    []
  );

  // Riaperta da una notifica con un altro filtro mentre è già nello stack
  useEffect(() => {
    if (initialStatus !== undefined) setFilter(parseCollabStatusFilter(initialStatus));
  }, [initialStatus]);

  const load = useCallback(async (status: CollabStatusFilter) => {
    const requestId = ++requestRef.current;
    try {
      const res = await getMyCollabList({ status, limit: 200 });
      if (requestId !== requestRef.current) return;
      setItems(res.items);
      setError(false);
    } catch (e) {
      if (requestId !== requestRef.current) return;
      console.warn('[collab-list] caricamento non riuscito:', (e as Error)?.message);
      setError(true);
    } finally {
      if (requestId === requestRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // Al focus e a ogni cambio di filtro
  useFocusEffect(
    useCallback(() => {
      load(filter);
    }, [load, filter])
  );

  const selectFilter = (value: CollabStatusFilter) => {
    if (value === filter) return;
    setItems([]);
    setError(false);
    setLoading(true);
    setFilter(value);
  };

  const onRefresh = () => {
    setRefreshing(true);
    load(filter);
  };

  const retry = () => {
    setLoading(true);
    setError(false);
    load(filter);
  };

  const openDetail = (collaborationId: string) => {
    navigation.navigate(COLLAB_DETAIL_ROUTE, collabDetailParams(collaborationId));
  };

  const listEmpty = loading ? (
    <View style={styles.loader}>
      <ActivityIndicator size="large" color={theme.colors.primary.blue} />
    </View>
  ) : error ? (
    <View style={styles.errorBlock}>
      <Notice icon="cloud-offline-outline" tone="error">
        {TEXTS.loadError}
      </Notice>
      <Button variant="outline" size="sm" onPress={retry}>
        {TEXTS.retry}
      </Button>
    </View>
  ) : filter === 'all' ? (
    <EmptyState icon="file-tray-outline" text={TEXTS.empty} hint={TEXTS.emptyHint} />
  ) : (
    <EmptyState icon="file-tray-outline" text={TEXTS.emptyFiltered} hint={TEXTS.emptyFilteredHint} />
  );

  const listHeader =
    error && items.length > 0 ? (
      <Notice icon="cloud-offline-outline" tone="warning">
        {TEXTS.refreshError}
      </Notice>
    ) : undefined;

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} />

      <View>
        <ScrollView
          horizontal
          style={styles.chipsScroll}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
          keyboardShouldPersistTaps="handled"
        >
          {COLLAB_STATUS_FILTERS.map((f) => {
            const selected = f.value === filter;
            return (
              <TouchableOpacity
                key={f.value}
                style={[
                  styles.chip,
                  selected
                    ? styles.chipSelected
                    : { borderColor: p.border, backgroundColor: p.card },
                ]}
                onPress={() => selectFilter(f.value)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <Text style={[styles.chipText, { color: selected ? '#FFFFFF' : p.text }]} numberOfLines={1}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <CollabRow item={item} onPress={openDetail} />}
        contentContainerStyle={styles.list}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  chipsScroll: { flexGrow: 0 },
  chips: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  chip: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.full,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
  },
  chipSelected: {
    backgroundColor: theme.colors.primary.blue,
    borderColor: theme.colors.primary.blue,
  },
  chipText: { ...theme.typography.footnote, fontWeight: '600' },
  list: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: 48,
    flexGrow: 1,
  },
  loader: { paddingVertical: theme.spacing['3xl'], alignItems: 'center' },
  errorBlock: { paddingTop: theme.spacing.lg, alignItems: 'stretch' },
});
