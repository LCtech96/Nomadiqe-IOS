/**
 * Link tracciati del jolly (ProfileStack 'JollyLinks').
 * Porting nativo della sezione "Link condivisione e referral" della dashboard jolly del sito
 * (components/jolly-tracked-links-section.tsx):
 *  - elenco link referral e di condivisione con click, prenotazioni, prezzo personalizzato e data;
 *  - Copia (appunti), Condividi (foglio di condivisione iOS), Elimina (con conferma);
 *  - nuovo link di condivisione (servizio → pacchetto, prezzo promo facoltativo);
 *  - nuovo link referral (ricerca creator, servizio, percentuale: il minimo lo verifica il server).
 * API: GET/POST /api/jolly/links, DELETE /api/jolly/links/[id], GET /api/jolly/search-creators,
 *      GET /api/jolly/services (servizi e pacchetti per i selettori).
 * I link /j/<slug> sono link da dare ad altre persone: l'app li copia o li condivide.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Alert,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';

import { Avatar, Button, Input } from '../../components/ui';
import { theme } from '../../theme';
import { formatDateIt, formatEuro } from '../../services/bookings.service';
import {
  JollyServicesService,
  jollyErrorMessage,
  parseDecimalInput,
  shareLinkUrl,
  type JollyLink,
  type JollyServicesList,
  type PersonSummary,
} from '../../services/jollyServices.service';
import type { ProfileScreenProps } from '../../types/navigation';
import {
  EmptyState,
  Notice,
  ScreenHeader,
  SectionTitle,
  bookingStyles,
  useBookingPalette,
} from '../bookings/bookingUi';
import { ACCENT, FieldLabel, SelectField, SheetModal, formStyles } from './components/jollyFormUi';
import { sanitizeMoneyInput } from './components/ServiceTypeEditors';

const TEXTS = {
  title: 'Link tracciati',
  intro:
    'Crea link univoci per condividere i tuoi servizi o assegnarli a una content creator (referral): click e prenotazioni vengono contati qui.',
  newShare: 'Nuovo link condivisione',
  newReferral: 'Nuovo link referral',
  referralSection: 'Link referral',
  shareSection: 'Link di condivisione',
  emptyReferral: 'Nessun link referral',
  emptyShare: 'Nessun link di condivisione',
  loadError: 'Impossibile caricare i link.',
  retry: 'Riprova',
  migration: 'La funzione link non è ancora attiva sul server.',
  allServices: 'Tutti i servizi',
  wholeService: 'Tutto il servizio',
  copy: 'Copia',
  share: 'Condividi',
  delete: 'Elimina',
  deleteTitle: 'Eliminare il link?',
  deleteBody: 'Il link smetterà di funzionare per chi lo ha già ricevuto.',
  cancel: 'Annulla',
  copied: 'Link copiato negli appunti',
  create: 'Crea link',
};

function linkTitle(link: JollyLink): string {
  const service = link.service?.title || (link.service_id ? 'Servizio' : TEXTS.allServices);
  return link.package ? `${service} — ${link.package.title}` : service;
}

export default function JollyLinksScreen({ navigation }: ProfileScreenProps<'JollyLinks'>) {
  const p = useBookingPalette();
  const [links, setLinks] = useState<JollyLink[]>([]);
  const [services, setServices] = useState<JollyServicesList | null>(null);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [referralOpen, setReferralOpen] = useState(false);
  const loadedOnce = useRef(false);

  const load = useCallback(async () => {
    const [linksRes, servicesRes] = await Promise.allSettled([
      JollyServicesService.listLinks(),
      JollyServicesService.listMyServices(),
    ]);
    if (linksRes.status === 'fulfilled') {
      setLinks(linksRes.value.links);
      setMigrationMissing(linksRes.value.migrationMissing);
      setError(null);
    } else {
      setError(jollyErrorMessage(linksRes.reason, TEXTS.loadError));
    }
    if (servicesRes.status === 'fulfilled') setServices(servicesRes.value);
    loadedOnce.current = true;
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const copyLink = async (slug: string) => {
    try {
      await Clipboard.setStringAsync(shareLinkUrl(slug));
      Alert.alert(TEXTS.copied);
    } catch {
      Alert.alert('Errore', 'Impossibile copiare il link.');
    }
  };

  const shareLink = async (link: JollyLink) => {
    const url = shareLinkUrl(link.slug);
    try {
      await Share.share({ message: url, url });
    } catch {
      // foglio di condivisione chiuso o non disponibile
    }
  };

  const confirmDelete = (link: JollyLink) => {
    Alert.alert(TEXTS.deleteTitle, TEXTS.deleteBody, [
      { text: TEXTS.cancel, style: 'cancel' },
      {
        text: TEXTS.delete,
        style: 'destructive',
        onPress: async () => {
          setBusyId(link.id);
          try {
            await JollyServicesService.deleteLink(link.id);
            setLinks((prev) => prev.filter((l) => l.id !== link.id));
          } catch (err) {
            Alert.alert('Errore', jollyErrorMessage(err, 'Impossibile eliminare il link.'));
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const onCreated = async (slug: string) => {
    setShareOpen(false);
    setReferralOpen(false);
    try {
      await Clipboard.setStringAsync(shareLinkUrl(slug));
      Alert.alert('Link pronto', 'Il link è stato creato e copiato negli appunti.');
    } catch {
      Alert.alert('Link pronto', 'Il link è stato creato.');
    }
    void load();
  };

  const header = <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} />;

  if (loading && !loadedOnce.current) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        {header}
        <View style={bookingStyles.centered}>
          <ActivityIndicator size="large" color={ACCENT} />
        </View>
      </SafeAreaView>
    );
  }

  const referral = links.filter((l) => l.link_type === 'referral');
  const share = links.filter((l) => l.link_type !== 'referral');

  const renderLink = (link: JollyLink) => {
    const busy = busyId === link.id;
    return (
      <View key={link.id} style={[bookingStyles.card, { backgroundColor: p.card }]}>
        <Text style={[bookingStyles.cardTitle, { color: p.text }]} numberOfLines={2}>
          {linkTitle(link)}
        </Text>
        {link.link_type === 'referral' ? (
          <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
            {`Creator: ${link.creator?.full_name || link.creator?.username || '—'}${
              link.commission_percent != null ? ` · ${link.commission_percent}%` : ''
            }`}
          </Text>
        ) : null}
        <Text style={[styles.url, { color: ACCENT }]} numberOfLines={1}>
          {shareLinkUrl(link.slug)}
        </Text>
        <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
          {[
            `${link.click_count} click`,
            `${link.booking_count} prenotazioni`,
            link.custom_price != null && link.custom_price > 0 ? `Prezzo: ${formatEuro(link.custom_price)}` : null,
            link.created_at ? `Creato il ${formatDateIt(link.created_at.slice(0, 10))}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <View style={bookingStyles.actionsRow}>
          <LinkAction icon="copy-outline" label={TEXTS.copy} onPress={() => void copyLink(link.slug)} />
          <LinkAction icon="share-outline" label={TEXTS.share} onPress={() => void shareLink(link)} />
          <LinkAction
            icon="trash-outline"
            label={TEXTS.delete}
            color={theme.colors.error}
            onPress={() => confirmDelete(link)}
            busy={busy}
          />
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      {header}
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ACCENT} />}
      >
        <Text style={[styles.intro, { color: p.secondary }]}>{TEXTS.intro}</Text>
        {error ? (
          <Notice icon="cloud-offline-outline" tone="error">
            {`${error} Trascina verso il basso per riprovare.`}
          </Notice>
        ) : null}
        {migrationMissing ? <Notice tone="warning">{TEXTS.migration}</Notice> : null}

        <View style={styles.createRow}>
          <Button onPress={() => setShareOpen(true)} style={styles.flex1} disabled={migrationMissing}>
            {TEXTS.newShare}
          </Button>
        </View>
        <Button variant="outline" onPress={() => setReferralOpen(true)} disabled={migrationMissing}>
          {TEXTS.newReferral}
        </Button>

        <SectionTitle>{TEXTS.shareSection}</SectionTitle>
        {share.length === 0 ? <EmptyState icon="link-outline" text={TEXTS.emptyShare} /> : share.map(renderLink)}

        <SectionTitle>{TEXTS.referralSection}</SectionTitle>
        {referral.length === 0 ? <EmptyState icon="people-outline" text={TEXTS.emptyReferral} /> : referral.map(renderLink)}
      </ScrollView>

      <NewShareLinkModal
        visible={shareOpen}
        services={services}
        onClose={() => setShareOpen(false)}
        onCreated={(slug) => void onCreated(slug)}
      />
      <NewReferralLinkModal
        visible={referralOpen}
        services={services}
        onClose={() => setReferralOpen(false)}
        onCreated={(slug) => void onCreated(slug)}
      />
    </SafeAreaView>
  );
}

function LinkAction({
  icon,
  label,
  onPress,
  color = ACCENT,
  busy,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  color?: string;
  busy?: boolean;
}) {
  const p = useBookingPalette();
  return (
    <TouchableOpacity
      style={[styles.linkAction, { borderColor: p.border }]}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {busy ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={icon} size={16} color={color} />}
      <Text style={[styles.linkActionText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function serviceOptions(services: JollyServicesList | null) {
  return [
    { value: '', label: TEXTS.allServices },
    ...(services?.services || []).map((s) => ({ value: s.id, label: s.title })),
  ];
}

function NewShareLinkModal({
  visible,
  services,
  onClose,
  onCreated,
}: {
  visible: boolean;
  services: JollyServicesList | null;
  onClose: () => void;
  onCreated: (slug: string) => void;
}) {
  const p = useBookingPalette();
  const [serviceId, setServiceId] = useState('');
  const [packageId, setPackageId] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (visible) {
      setServiceId('');
      setPackageId('');
      setCustomPrice('');
    }
  }, [visible]);

  const packages = (services?.packages || []).filter((pkg) => pkg.service_id === serviceId);

  const create = async () => {
    if (creating) return;
    let price: number | null = null;
    if (serviceId && customPrice.trim()) {
      price = parseDecimalInput(customPrice);
      if (price == null || price <= 0) {
        Alert.alert('Prezzo non valido', 'Inserisci un prezzo maggiore di zero oppure lascia il campo vuoto.');
        return;
      }
      price = Math.round(price * 100) / 100;
    }
    setCreating(true);
    try {
      const res = await JollyServicesService.createShareLink({
        serviceId: serviceId || null,
        packageId: serviceId && packageId ? packageId : null,
        customPrice: price,
      });
      onCreated(res.slug);
    } catch (err) {
      Alert.alert('Errore', jollyErrorMessage(err, 'Impossibile creare il link.'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <SheetModal
      visible={visible}
      title={TEXTS.newShare}
      onClose={() => !creating && onClose()}
      footer={
        <Button onPress={() => void create()} loading={creating} disabled={creating}>
          {TEXTS.create}
        </Button>
      }
    >
      <Text style={[formStyles.hint, { color: p.secondary }]}>
        Il link porta al servizio scelto (o a tutti i tuoi servizi). Con un servizio specifico puoi impostare un prezzo
        promozionale valido solo per chi usa questo link.
      </Text>
      <SelectField
        label="Servizio"
        value={serviceId}
        options={serviceOptions(services)}
        onChange={(v) => {
          setServiceId(v);
          setPackageId('');
          if (!v) setCustomPrice('');
        }}
      />
      {serviceId && packages.length > 0 ? (
        <SelectField
          label="Pacchetto (facoltativo)"
          value={packageId}
          options={[{ value: '', label: TEXTS.wholeService }, ...packages.map((pkg) => ({ value: pkg.id, label: pkg.title }))]}
          onChange={setPackageId}
        />
      ) : null}
      {serviceId ? (
        <Input
          label="Prezzo personalizzato (€, facoltativo)"
          value={customPrice}
          onChangeText={(t) => setCustomPrice(sanitizeMoneyInput(t))}
          keyboardType="decimal-pad"
          placeholder="Es. 80,00"
          helperText="Vuoto = prezzo standard del servizio"
        />
      ) : null}
    </SheetModal>
  );
}

function NewReferralLinkModal({
  visible,
  services,
  onClose,
  onCreated,
}: {
  visible: boolean;
  services: JollyServicesList | null;
  onClose: () => void;
  onCreated: (slug: string) => void;
}) {
  const p = useBookingPalette();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PersonSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PersonSummary | null>(null);
  const [serviceId, setServiceId] = useState('');
  const [percent, setPercent] = useState('10');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (visible) {
      setQuery('');
      setResults([]);
      setSelected(null);
      setServiceId('');
      setPercent('10');
      setSearchError(null);
    }
  }, [visible]);

  // Ricerca creator con debounce (~300 ms); annulla la richiesta precedente
  useEffect(() => {
    if (!visible || selected) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const list = await JollyServicesService.searchCreators(q, controller.signal);
        setResults(list);
        setSearchError(null);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setSearchError(jollyErrorMessage(err, 'Ricerca non riuscita.'));
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, visible, selected]);

  const create = async () => {
    if (creating) return;
    if (!selected) {
      Alert.alert('Seleziona una creator', 'Cerca e seleziona la content creator a cui assegnare il link.');
      return;
    }
    const pct = parseDecimalInput(percent);
    if (pct == null || pct > 100) {
      Alert.alert('Percentuale non valida', 'Inserisci una percentuale tra il minimo consentito e 100.');
      return;
    }
    setCreating(true);
    try {
      const res = await JollyServicesService.createReferralLink({
        creatorId: selected.id,
        serviceId: serviceId || null,
        commissionPercent: pct,
      });
      onCreated(res.slug);
    } catch (err) {
      // Il minimo (10% o override admin) lo verifica il server: si mostra il suo messaggio
      Alert.alert('Errore', jollyErrorMessage(err, 'Impossibile creare il link.'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <SheetModal
      visible={visible}
      title={TEXTS.newReferral}
      onClose={() => !creating && onClose()}
      footer={
        <Button onPress={() => void create()} loading={creating} disabled={creating}>
          {TEXTS.create}
        </Button>
      }
    >
      <Text style={[formStyles.hint, { color: p.secondary }]}>
        Assegna un link a una content creator: per ogni prenotazione arrivata dal suo link riceve la percentuale
        indicata.
      </Text>

      <FieldLabel>Creator *</FieldLabel>
      {selected ? (
        <View style={[styles.selectedCreator, { borderColor: ACCENT }]}>
          <Avatar uri={selected.avatar_url} size={36} />
          <View style={styles.flex1}>
            <Text style={[styles.creatorName, { color: p.text }]} numberOfLines={1}>
              {selected.full_name || selected.username || 'Creator'}
            </Text>
            {selected.username ? (
              <Text style={[styles.creatorUser, { color: p.secondary }]} numberOfLines={1}>
                @{selected.username}
              </Text>
            ) : null}
          </View>
          <TouchableOpacity onPress={() => setSelected(null)} accessibilityLabel="Cambia creator">
            <Ionicons name="close-circle" size={22} color={p.secondary} />
          </TouchableOpacity>
        </View>
      ) : (
        <View>
          <Input
            value={query}
            onChangeText={setQuery}
            placeholder="Cerca per nome o username"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searching ? <ActivityIndicator color={ACCENT} style={styles.searching} /> : null}
          {searchError ? <Text style={[styles.searchError]}>{searchError}</Text> : null}
          {!searching && query.trim().length >= 2 && results.length === 0 && !searchError ? (
            <Text style={[formStyles.hint, { color: p.secondary }]}>Nessuna creator trovata.</Text>
          ) : null}
          {results.map((c) => (
            <TouchableOpacity
              key={c.id}
              style={[styles.creatorRow, { borderBottomColor: p.border }]}
              onPress={() => setSelected(c)}
            >
              <Avatar uri={c.avatar_url} size={36} />
              <View style={styles.flex1}>
                <Text style={[styles.creatorName, { color: p.text }]} numberOfLines={1}>
                  {c.full_name || c.username || 'Creator'}
                </Text>
                {c.username ? (
                  <Text style={[styles.creatorUser, { color: p.secondary }]} numberOfLines={1}>
                    @{c.username}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <View style={styles.spacer} />
      <SelectField label="Servizio" value={serviceId} options={serviceOptions(services)} onChange={setServiceId} />
      <Input
        label="Percentuale per la creator (%)"
        value={percent}
        onChangeText={(t) => setPercent(sanitizeMoneyInput(t))}
        keyboardType="decimal-pad"
        placeholder="10"
        helperText="Minimo 10% (salvo accordi diversi con Nomadiqe)"
      />
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  intro: { ...theme.typography.footnote, marginBottom: theme.spacing.md },
  createRow: { flexDirection: 'row', marginBottom: theme.spacing.sm },
  url: { ...theme.typography.footnote, marginTop: 6 },
  linkAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: theme.borderRadius.button,
    paddingVertical: 8,
  },
  linkActionText: { ...theme.typography.footnote, fontWeight: '600' },
  selectedCreator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  creatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  creatorName: { ...theme.typography.subheadline, fontWeight: '600' },
  creatorUser: { ...theme.typography.caption1 },
  searching: { marginVertical: theme.spacing.sm },
  searchError: { ...theme.typography.footnote, color: theme.colors.error, marginBottom: theme.spacing.sm },
  spacer: { height: theme.spacing.sm },
});
