/**
 * Catalogo prodotti del servizio (ProfileStack 'JollyServiceCatalog', params { serviceId, title? }).
 * Porting nativo di /dashboard/jolly/services/[id]/catalog del sito (servizi fornitore e farmacista):
 * aggiungi / modifica / attiva-disattiva / elimina prodotti con foto.
 *
 * API (solo proprietario del servizio, tipo fornitore/farmacista):
 *   GET/POST /api/jolly/services/[id]/products, PATCH/DELETE /api/jolly/services/[id]/products/[productId]
 * Foto: POST /api/jolly/upload-service-photo.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';

import { Button, Input } from '../../components/ui';
import { theme } from '../../theme';
import { formatEuro } from '../../services/bookings.service';
import {
  JollyServicesService,
  jollyErrorMessage,
  numberToInput,
  parseDecimalInput,
  parseIntInput,
  type ProductInput,
  type SupplierProduct,
} from '../../services/jollyServices.service';
import type { ProfileScreenProps } from '../../types/navigation';
import {
  EmptyState,
  Notice,
  ScreenHeader,
  StatusPill,
  bookingStyles,
  useBookingPalette,
} from '../bookings/bookingUi';
import { ACCENT, MultilineInput, SheetModal, SinglePhotoField, ToggleRow, formStyles } from './components/jollyFormUi';
import { sanitizeMoneyInput } from './components/ServiceTypeEditors';

const TEXTS = {
  title: 'Catalogo prodotti',
  add: 'Aggiungi prodotto',
  addFirst: 'Aggiungi il primo prodotto',
  empty: 'Nessun prodotto nel catalogo',
  emptyHint: 'I prodotti attivi sono visibili a chi visita il tuo servizio.',
  loadError: 'Impossibile caricare i prodotti.',
  retry: 'Riprova',
  newProduct: 'Nuovo prodotto',
  editProduct: 'Modifica prodotto',
  save: 'Salva',
  edit: 'Modifica',
  activate: 'Attiva',
  deactivate: 'Disattiva',
  deleteTitle: 'Eliminare il prodotto?',
  deleteBody: 'Il prodotto verrà rimosso dal catalogo. L\'operazione non si può annullare.',
  delete: 'Elimina',
  cancel: 'Annulla',
};

interface ProductDraft {
  name: string;
  price: string;
  description: string;
  quantity: string;
  deliveryDays: string;
  minimumOrder: string;
  imageUrl: string | null;
  publishToFeed: boolean;
}

function emptyDraft(): ProductDraft {
  return {
    name: '',
    price: '',
    description: '',
    quantity: '',
    deliveryDays: '',
    minimumOrder: '1',
    imageUrl: null,
    publishToFeed: false,
  };
}

function draftFromProduct(product: SupplierProduct): ProductDraft {
  return {
    name: product.name,
    price: numberToInput(product.price),
    description: product.description || '',
    quantity: String(product.quantity ?? 0),
    deliveryDays: product.delivery_time_days != null ? String(product.delivery_time_days) : '',
    minimumOrder: String(product.minimum_order || 1),
    imageUrl: product.image_url,
    publishToFeed: product.publish_to_feed,
  };
}

function inputFromDraft(d: ProductDraft): { input: ProductInput; error?: undefined } | { input?: undefined; error: string } {
  const name = d.name.trim();
  if (!name) return { error: 'Inserisci il nome del prodotto.' };
  const price = parseDecimalInput(d.price);
  if (price == null) return { error: 'Inserisci un prezzo di vendita valido.' };
  const quantity = d.quantity.trim() ? parseIntInput(d.quantity) : 0;
  if (quantity == null) return { error: 'Quantità disponibile non valida.' };
  const deliveryDays = d.deliveryDays.trim() ? parseIntInput(d.deliveryDays) : null;
  if (d.deliveryDays.trim() && (deliveryDays == null || deliveryDays > 365)) return { error: 'Tempi di consegna non validi.' };
  const minimumOrder = d.minimumOrder.trim() ? parseIntInput(d.minimumOrder) : 1;
  if (minimumOrder == null || minimumOrder < 1) return { error: 'La quantità minima d\'ordine deve essere almeno 1.' };
  return {
    input: {
      name,
      price,
      description: d.description.trim() || null,
      quantity,
      delivery_time_days: deliveryDays,
      minimum_order: minimumOrder,
      image_url: d.imageUrl,
      publish_to_feed: d.publishToFeed,
    },
  };
}

export default function JollyServiceCatalogScreen({ navigation, route }: ProfileScreenProps<'JollyServiceCatalog'>) {
  const p = useBookingPalette();
  const { serviceId } = route.params;

  const [products, setProducts] = useState<SupplierProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierProduct | null>(null);
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await JollyServicesService.listProducts(serviceId);
      setProducts(list);
      setError(null);
    } catch (err) {
      setError(jollyErrorMessage(err, TEXTS.loadError));
    } finally {
      setLoading(false);
    }
  }, [serviceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const openNew = () => {
    setEditing(null);
    setDraft(emptyDraft());
    setEditorOpen(true);
  };

  const openEdit = (product: SupplierProduct) => {
    setEditing(product);
    setDraft(draftFromProduct(product));
    setEditorOpen(true);
  };

  const closeEditor = () => {
    if (saving) return;
    setEditorOpen(false);
  };

  const save = async () => {
    if (saving) return;
    if (uploading) {
      Alert.alert('Attendi', 'Attendi la fine del caricamento della foto.');
      return;
    }
    const built = inputFromDraft(draft);
    if (built.error !== undefined) {
      Alert.alert('Controlla i dati', built.error);
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        const updated = await JollyServicesService.updateProduct(serviceId, editing.id, built.input);
        setProducts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      } else {
        const created = await JollyServicesService.createProduct(serviceId, built.input);
        setProducts((prev) => [created, ...prev]);
      }
      setEditorOpen(false);
    } catch (err) {
      Alert.alert('Errore', jollyErrorMessage(err, 'Impossibile salvare il prodotto.'));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (product: SupplierProduct) => {
    if (busyId) return;
    setBusyId(product.id);
    try {
      const updated = await JollyServicesService.updateProduct(serviceId, product.id, { is_active: !product.is_active });
      setProducts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    } catch (err) {
      Alert.alert('Errore', jollyErrorMessage(err, 'Impossibile aggiornare il prodotto.'));
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = (product: SupplierProduct) => {
    Alert.alert(TEXTS.deleteTitle, TEXTS.deleteBody, [
      { text: TEXTS.cancel, style: 'cancel' },
      {
        text: TEXTS.delete,
        style: 'destructive',
        onPress: async () => {
          setBusyId(product.id);
          try {
            await JollyServicesService.deleteProduct(serviceId, product.id);
            setProducts((prev) => prev.filter((x) => x.id !== product.id));
          } catch (err) {
            Alert.alert('Errore', jollyErrorMessage(err, 'Impossibile eliminare il prodotto.'));
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const headerRight = (
    <TouchableOpacity onPress={openNew} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel={TEXTS.add}>
      <Ionicons name="add-circle-outline" size={26} color={ACCENT} />
    </TouchableOpacity>
  );

  const header = (
    <ScreenHeader title={route.params.title || TEXTS.title} onBack={() => navigation.goBack()} right={loading || (error && products.length === 0) ? undefined : headerRight} />
  );

  if (loading) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        {header}
        <View style={bookingStyles.centered}>
          <ActivityIndicator size="large" color={ACCENT} />
        </View>
      </SafeAreaView>
    );
  }

  if (error && products.length === 0) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        {header}
        <View style={bookingStyles.centered}>
          <EmptyState icon="cloud-offline-outline" text={error} />
          <Button
            variant="outline"
            onPress={() => {
              setLoading(true);
              void load();
            }}
          >
            {TEXTS.retry}
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  const renderItem = ({ item }: { item: SupplierProduct }) => {
    const busy = busyId === item.id;
    return (
      <View style={[bookingStyles.card, { backgroundColor: p.card, opacity: item.is_active ? 1 : 0.6 }]}>
        <View style={bookingStyles.cardRow}>
          {item.image_url ? (
            <Image source={{ uri: item.image_url }} style={bookingStyles.thumb} contentFit="cover" />
          ) : (
            <View style={[bookingStyles.thumb, bookingStyles.thumbPlaceholder]}>
              <Ionicons name="cube-outline" size={26} color={p.secondary} />
            </View>
          )}
          <View style={bookingStyles.cardBody}>
            <View style={bookingStyles.cardTopRow}>
              <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={2}>
                {item.name}
              </Text>
              {!item.is_active ? <StatusPill label="Disattivato" tone="neutral" /> : null}
            </View>
            <Text style={[styles.price, { color: p.text }]}>{formatEuro(item.price)}</Text>
            <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
              {[
                `Quantità: ${item.quantity}`,
                `Min. ordine: ${item.minimum_order}`,
                item.delivery_time_days != null ? `Consegna: ${item.delivery_time_days} gg` : null,
                item.publish_to_feed ? 'Nel feed' : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
        </View>
        {item.description ? (
          <Text style={[bookingStyles.cardSubtitle, { color: p.secondary, marginTop: theme.spacing.sm }]} numberOfLines={3}>
            {item.description}
          </Text>
        ) : null}
        <View style={bookingStyles.actionsRow}>
          <Button variant="outline" size="sm" onPress={() => openEdit(item)} disabled={busy} style={bookingStyles.flex1}>
            {TEXTS.edit}
          </Button>
          <Button variant="outline" size="sm" onPress={() => void toggleActive(item)} loading={busy} disabled={busy} style={bookingStyles.flex1}>
            {item.is_active ? TEXTS.deactivate : TEXTS.activate}
          </Button>
          <TouchableOpacity
            style={[styles.deleteBtn, { borderColor: p.border }]}
            onPress={() => confirmDelete(item)}
            disabled={busy}
            accessibilityLabel={`${TEXTS.delete} ${item.name}`}
          >
            <Ionicons name="trash-outline" size={18} color={theme.colors.error} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      {header}
      <FlatList
        data={products}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ACCENT} />}
        ListHeaderComponent={
          error ? (
            <Notice icon="cloud-offline-outline" tone="error">
              {error}
            </Notice>
          ) : undefined
        }
        ListEmptyComponent={
          <View>
            <EmptyState icon="storefront-outline" text={TEXTS.empty} hint={TEXTS.emptyHint} />
            <Button onPress={openNew}>{TEXTS.addFirst}</Button>
          </View>
        }
      />

      <SheetModal
        visible={editorOpen}
        title={editing ? TEXTS.editProduct : TEXTS.newProduct}
        onClose={closeEditor}
        footer={
          <Button onPress={() => void save()} loading={saving} disabled={saving || uploading}>
            {TEXTS.save}
          </Button>
        }
      >
        <Input
          label="Nome prodotto *"
          value={draft.name}
          onChangeText={(t) => setDraft((d) => ({ ...d, name: t }))}
          placeholder="Es. Asciugamani di lusso"
          maxLength={200}
        />
        <Input
          label="Prezzo di vendita (€) *"
          value={draft.price}
          onChangeText={(t) => setDraft((d) => ({ ...d, price: sanitizeMoneyInput(t) }))}
          keyboardType="decimal-pad"
          placeholder="0,00"
        />
        <MultilineInput
          label="Descrizione"
          value={draft.description}
          onChangeText={(t) => setDraft((d) => ({ ...d, description: t }))}
          placeholder="Descrivi il prodotto…"
          maxLength={2000}
        />
        <View style={formStyles.row2}>
          <Input
            label="Quantità"
            value={draft.quantity}
            onChangeText={(t) => setDraft((d) => ({ ...d, quantity: t.replace(/\D/g, '').slice(0, 7) }))}
            keyboardType="number-pad"
            placeholder="0"
            containerStyle={formStyles.col}
          />
          <Input
            label="Consegna (giorni)"
            value={draft.deliveryDays}
            onChangeText={(t) => setDraft((d) => ({ ...d, deliveryDays: t.replace(/\D/g, '').slice(0, 3) }))}
            keyboardType="number-pad"
            placeholder="Es. 7"
            containerStyle={formStyles.col}
          />
          <Input
            label="Min. ordine"
            value={draft.minimumOrder}
            onChangeText={(t) => setDraft((d) => ({ ...d, minimumOrder: t.replace(/\D/g, '').slice(0, 7) }))}
            keyboardType="number-pad"
            placeholder="1"
            containerStyle={formStyles.col}
          />
        </View>
        <SinglePhotoField
          label="Immagine prodotto"
          url={draft.imageUrl}
          onChange={(url) => setDraft((d) => ({ ...d, imageUrl: url }))}
          onBusyChange={setUploading}
        />
        <ToggleRow
          label="Pubblica sul feed principale"
          value={draft.publishToFeed}
          onValueChange={(v) => setDraft((d) => ({ ...d, publishToFeed: v }))}
        />
      </SheetModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  price: { ...theme.typography.subheadline, fontWeight: '700', marginTop: 4 },
  deleteBtn: {
    width: 36,
    height: 36,
    borderRadius: theme.borderRadius.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
