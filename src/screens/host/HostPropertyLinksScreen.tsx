/**
 * Link della struttura (ProfileStack 'HostPropertyLinks', params { propertyId }).
 * Versione nativa delle azioni di condivisione di /properties/[id]/manage del sito
 * (components/host-property-action-menu.tsx). Sono link da DARE AD ALTRI, quindi restano URL del sito:
 * - link pubblico della struttura (`${sito}/properties/<id>`, ExploreService.propertyShareUrl)
 * - link personale per un ospite → POST /api/host/referral-links { kind: 'direct_guest' }
 * - link referral per un creator con la sua percentuale → GET /api/host/search-creators +
 *   POST /api/host/referral-links { kind: 'creator', creator_id, commission_percent }
 *   (percentuale minima e ruolo host verificati dal server; errori mostrati così come arrivano)
 * Ogni link creato è `${sito}/r/<slug>`: viene copiato negli appunti e si può condividere.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Share,
  Platform,
  RefreshControl,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';

import { Avatar, Button } from '../../components/ui';
import { theme } from '../../theme';
import {
  PropertiesService,
  propertyDisplayName,
  sanitizeCreatorQuery,
  type ProductionProperty,
  type ReferralCreator,
} from '../../services/properties.service';
import { ExploreService } from '../../services/explore.service';
import type { ProfileScreenProps } from '../../types/navigation';
import { Notice, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';

type LoadState = 'loading' | 'ready' | 'error';

const DEFAULT_COMMISSION = '10';

function errorMessage(e: unknown, fallback: string): string {
  const msg = (e as { message?: unknown })?.message;
  return typeof msg === 'string' && msg.trim() ? msg.trim() : fallback;
}

function creatorName(c: ReferralCreator): string {
  return c.full_name || c.username || 'Creator';
}

export default function HostPropertyLinksScreen({ navigation, route }: ProfileScreenProps<'HostPropertyLinks'>) {
  const { propertyId } = route.params;
  const p = useBookingPalette();

  const [property, setProperty] = useState<ProductionProperty | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [refreshing, setRefreshing] = useState(false);

  const [guestLink, setGuestLink] = useState<string | null>(null);
  const [creatingGuest, setCreatingGuest] = useState(false);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ReferralCreator[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReferralCreator | null>(null);
  const [commission, setCommission] = useState(DEFAULT_COMMISSION);
  const [creatingReferral, setCreatingReferral] = useState(false);
  const [referralLink, setReferralLink] = useState<{ url: string; creator: string; percent: number } | null>(null);
  const searchSeq = useRef(0);

  const load = useCallback(async () => {
    const prop = await PropertiesService.getProperty(propertyId);
    if (!prop) {
      setLoadState('error');
      return;
    }
    setProperty(prop);
    setLoadState('ready');
  }, [propertyId]);

  useEffect(() => {
    setLoadState('loading');
    load();
  }, [load]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  // Ricerca creator con attesa di 300 ms dopo l'ultima lettera
  useEffect(() => {
    if (selected) {
      searchSeq.current += 1;
      setSearching(false);
      return;
    }
    const q = sanitizeCreatorQuery(query);
    if (q.length < 2) {
      searchSeq.current += 1;
      setResults([]);
      setSearching(false);
      setSearchError(null);
      return;
    }
    const seq = ++searchSeq.current;
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      PropertiesService.searchReferralCreators(q, controller.signal)
        .then((list) => {
          if (seq !== searchSeq.current) return;
          setResults(list);
          setSearchError(null);
        })
        .catch((e) => {
          if (seq !== searchSeq.current || controller.signal.aborted) return;
          setResults([]);
          setSearchError(errorMessage(e, 'Ricerca non riuscita. Riprova.'));
        })
        .finally(() => {
          if (seq === searchSeq.current) setSearching(false);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, selected]);

  const name = propertyDisplayName(property) || 'Struttura';
  const publicUrl = ExploreService.propertyShareUrl(propertyId);

  const copy = async (url: string, message = 'Link copiato negli appunti.') => {
    try {
      await Clipboard.setStringAsync(url);
      Alert.alert('Copiato', message);
    } catch {
      Alert.alert('Errore', 'Impossibile copiare il link.');
    }
  };

  const share = async (url: string, title: string) => {
    try {
      await Share.share(Platform.OS === 'ios' ? { message: title, url } : { message: `${title}\n${url}`, title }, {
        subject: title,
      });
    } catch {
      // Condivisione annullata o non disponibile
    }
  };

  const handleCreateGuestLink = async () => {
    setCreatingGuest(true);
    try {
      const url = await PropertiesService.createPropertyShareLink({ propertyId, kind: 'direct_guest' });
      setGuestLink(url);
      await Clipboard.setStringAsync(url).catch(() => {});
      Alert.alert('Link creato', 'Il link personale è stato copiato negli appunti. Puoi anche condividerlo.', [
        { text: 'OK', style: 'cancel' },
        { text: 'Condividi', onPress: () => share(url, `${name} su Nomadiqe`) },
      ]);
    } catch (e) {
      Alert.alert('Errore', errorMessage(e, 'Impossibile creare il link.'));
    } finally {
      setCreatingGuest(false);
    }
  };

  const createReferral = async (creator: ReferralCreator, percent: number) => {
    setCreatingReferral(true);
    try {
      const url = await PropertiesService.createPropertyShareLink({
        propertyId,
        kind: 'creator',
        creatorId: creator.id,
        commissionPercent: percent,
      });
      setReferralLink({ url, creator: creatorName(creator), percent });
      setSelected(null);
      setQuery('');
      setResults([]);
      await Clipboard.setStringAsync(url).catch(() => {});
      Alert.alert('Link referral creato', `Il link per ${creatorName(creator)} è stato copiato negli appunti.`, [
        { text: 'OK', style: 'cancel' },
        { text: 'Condividi', onPress: () => share(url, `${name} su Nomadiqe`) },
      ]);
    } catch (e) {
      Alert.alert('Errore', errorMessage(e, 'Impossibile creare il link referral.'));
    } finally {
      setCreatingReferral(false);
    }
  };

  const handleCreateReferral = () => {
    if (!selected) {
      Alert.alert('Seleziona un creator', 'Cerca e seleziona il creator a cui assegnare il link.');
      return;
    }
    const percent = parseFloat(commission.replace(',', '.'));
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      Alert.alert('Percentuale non valida', 'Inserisci una percentuale tra 0 e 100 (minimo di solito 10%).');
      return;
    }
    const creator = selected;
    // Conferma: la percentuale riguarda i guadagni sulle prenotazioni arrivate dal link
    Alert.alert(
      'Crea link referral',
      `${creatorName(creator)} riceverà il ${percent}% sulle prenotazioni arrivate da questo link. Confermi?`,
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Crea link', onPress: () => createReferral(creator, percent) },
      ]
    );
  };

  if (loadState !== 'ready') {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <ScreenHeader title="Link della struttura" onBack={() => navigation.goBack()} />
        <View style={bookingStyles.centered}>
          {loadState === 'loading' ? (
            <ActivityIndicator size="large" color={theme.colors.primary.blue} />
          ) : (
            <>
              <Ionicons name="alert-circle-outline" size={44} color={p.secondary} />
              <Text style={[bookingStyles.errorText, { color: p.text }]}>
                Impossibile caricare la struttura. Controlla la connessione e riprova.
              </Text>
              <Button
                variant="outline"
                onPress={() => {
                  setLoadState('loading');
                  load();
                }}
                style={styles.retry}
              >
                Riprova
              </Button>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const linkBox = (url: string, title: string) => (
    <>
      <View style={[styles.urlBox, { backgroundColor: p.isDark ? 'rgba(255,255,255,0.08)' : '#fff', borderColor: p.border }]}>
        <Text style={[styles.urlText, { color: p.text }]} numberOfLines={2} selectable>
          {url}
        </Text>
      </View>
      <View style={bookingStyles.actionsRow}>
        <TouchableOpacity style={[styles.smallBtn, { borderColor: theme.colors.primary.blue }]} onPress={() => copy(url)}>
          <Ionicons name="copy-outline" size={18} color={theme.colors.primary.blue} />
          <Text style={styles.smallBtnText}>Copia</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.smallBtn, { borderColor: theme.colors.primary.blue }]} onPress={() => share(url, title)}>
          <Ionicons name="share-outline" size={18} color={theme.colors.primary.blue} />
          <Text style={styles.smallBtnText}>Condividi</Text>
        </TouchableOpacity>
      </View>
    </>
  );

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title="Link della struttura" onBack={() => navigation.goBack()} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={bookingStyles.scroll}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={theme.colors.primary.blue} />
          }
        >
          <Text style={[styles.propertyName, { color: p.secondary }]} numberOfLines={1}>
            {name}
          </Text>

          {/* Link pubblico */}
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <View style={styles.cardTitleRow}>
              <Ionicons name="link-outline" size={20} color={theme.colors.primary.blue} />
              <Text style={[styles.cardTitle, { color: p.text }]}>Link pubblico della struttura</Text>
            </View>
            <Text style={[styles.cardHint, { color: p.secondary }]}>
              Chi lo apre vede la scheda della struttura e può registrarsi per prenotare.
            </Text>
            {property?.is_active === false ? (
              <Notice icon="eye-off-outline" tone="warning">
                La struttura è disattivata: gli altri non la vedranno finché non la riattivi.
              </Notice>
            ) : null}
            {linkBox(publicUrl, `${name} su Nomadiqe`)}
          </View>

          {/* Link personale per ospiti */}
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <View style={styles.cardTitleRow}>
              <Ionicons name="person-outline" size={20} color={theme.colors.primary.blue} />
              <Text style={[styles.cardTitle, { color: p.text }]}>Link personale per ospiti</Text>
            </View>
            <Text style={[styles.cardHint, { color: p.secondary }]}>
              Un link nuovo da inviare a un tuo ospite per prenotare direttamente questa struttura.
            </Text>
            {guestLink ? linkBox(guestLink, `${name} su Nomadiqe`) : null}
            <Button
              variant={guestLink ? 'outline' : 'primary'}
              onPress={handleCreateGuestLink}
              loading={creatingGuest}
              style={styles.cardBtn}
            >
              {guestLink ? 'Crea un altro link' : 'Crea link personale'}
            </Button>
          </View>

          {/* Link referral per creator */}
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <View style={styles.cardTitleRow}>
              <Ionicons name="person-add-outline" size={20} color={theme.colors.primary.blue} />
              <Text style={[styles.cardTitle, { color: p.text }]}>Link referral per un creator</Text>
            </View>
            <Text style={[styles.cardHint, { color: p.secondary }]}>
              Il creator condivide il link e riceve la percentuale che scegli sulle prenotazioni arrivate da lì.
            </Text>

            {selected ? (
              <View style={[styles.selectedCreator, { borderColor: theme.colors.primary.blue }]}>
                <Avatar uri={selected.avatar_url} size={36} />
                <View style={bookingStyles.flex1}>
                  <Text style={[styles.creatorName, { color: p.text }]} numberOfLines={1}>
                    {creatorName(selected)}
                  </Text>
                  {selected.username ? (
                    <Text style={[styles.creatorMeta, { color: p.secondary }]} numberOfLines={1}>
                      @{selected.username}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  onPress={() => setSelected(null)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Cambia creator"
                >
                  <Ionicons name="close-circle" size={22} color={p.secondary} />
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <View style={[styles.searchBox, { backgroundColor: p.isDark ? 'rgba(255,255,255,0.08)' : '#fff', borderColor: p.border }]}>
                  <Ionicons name="search-outline" size={18} color={p.secondary} />
                  <TextInput
                    style={[styles.searchInput, { color: p.text }]}
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Cerca creator per username o nome"
                    placeholderTextColor={p.secondary}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="search"
                    accessibilityLabel="Cerca creator"
                  />
                  {searching ? <ActivityIndicator size="small" color={theme.colors.primary.blue} /> : null}
                </View>
                {searchError ? (
                  <Text style={[styles.errorLine, { color: theme.colors.error }]}>{searchError}</Text>
                ) : null}
                {!searching && !searchError && sanitizeCreatorQuery(query).length >= 2 && results.length === 0 ? (
                  <Text style={[styles.cardHint, { color: p.secondary }]}>Nessun creator trovato.</Text>
                ) : null}
                {results.length > 0 ? (
                  <View style={[styles.results, { borderColor: p.border }]}>
                    {results.map((c, i) => (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.resultRow, i > 0 && { borderTopColor: p.border, borderTopWidth: StyleSheet.hairlineWidth }]}
                        onPress={() => {
                          setSelected(c);
                          setResults([]);
                        }}
                        accessibilityRole="button"
                      >
                        <Avatar uri={c.avatar_url} size={32} />
                        <View style={bookingStyles.flex1}>
                          <Text style={[styles.creatorName, { color: p.text }]} numberOfLines={1}>
                            {creatorName(c)}
                          </Text>
                          {c.username ? (
                            <Text style={[styles.creatorMeta, { color: p.secondary }]} numberOfLines={1}>
                              @{c.username}
                            </Text>
                          ) : null}
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={p.secondary} />
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}
              </>
            )}

            <View style={styles.commissionRow}>
              <Text style={[styles.commissionLabel, { color: p.text }]}>Percentuale creator (%)</Text>
              <TextInput
                style={[styles.commissionInput, { color: p.text, backgroundColor: p.isDark ? 'rgba(255,255,255,0.08)' : '#fff', borderColor: p.border }]}
                value={commission}
                onChangeText={(v) => setCommission(v.replace(/[^0-9,.]/g, '').slice(0, 5))}
                keyboardType="decimal-pad"
                accessibilityLabel="Percentuale del creator"
              />
            </View>
            <Text style={[styles.cardHint, { color: p.secondary }]}>Il minimo è stabilito da Nomadiqe (di solito 10%).</Text>

            <Button onPress={handleCreateReferral} loading={creatingReferral} disabled={!selected} style={styles.cardBtn}>
              Genera link referral
            </Button>

            {referralLink ? (
              <View style={styles.createdBlock}>
                <Text style={[styles.cardHint, { color: p.secondary }]}>
                  Ultimo link creato per {referralLink.creator} ({referralLink.percent}%):
                </Text>
                {linkBox(referralLink.url, `${name} su Nomadiqe`)}
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  retry: { marginTop: theme.spacing.lg },
  propertyName: { ...theme.typography.subheadline, marginBottom: theme.spacing.md, textAlign: 'center' },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { ...theme.typography.headline, flex: 1 },
  cardHint: { ...theme.typography.footnote, marginTop: 6, marginBottom: 6 },
  cardBtn: { marginTop: theme.spacing.md },
  urlBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 6,
  },
  urlText: { ...theme.typography.footnote },
  smallBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: theme.borderRadius.button,
    borderWidth: 1,
  },
  smallBtnText: { ...theme.typography.subheadline, fontWeight: '600', color: theme.colors.primary.blue },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginTop: 8,
  },
  searchInput: { flex: 1, paddingVertical: 10, ...theme.typography.subheadline },
  errorLine: { ...theme.typography.footnote, marginTop: 6 },
  results: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, marginTop: 8, overflow: 'hidden' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  selectedCreator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
  },
  creatorName: { ...theme.typography.subheadline, fontWeight: '600' },
  creatorMeta: { ...theme.typography.caption1 },
  commissionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: theme.spacing.md },
  commissionLabel: { ...theme.typography.subheadline, flex: 1 },
  commissionInput: {
    width: 80,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    textAlign: 'center',
    ...theme.typography.body,
  },
  createdBlock: { marginTop: theme.spacing.md },
});
