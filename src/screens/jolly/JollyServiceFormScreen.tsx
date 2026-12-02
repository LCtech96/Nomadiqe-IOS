/**
 * Crea / modifica un servizio jolly (ProfileStack 'JollyServiceForm', params { serviceId?: string } | undefined).
 * Porting nativo di /dashboard/jolly/services/new e /dashboard/jolly/services/[id] del sito
 * (app/dashboard/manager/services/*): nessun rimando al sito.
 *
 * - Creazione: POST /api/jolly/create-service (tutti i tipi; Paese e Città obbligatori come richiede l'API).
 *   Fornitore / farmacista → al termine si apre il catalogo prodotti (come il sito).
 * - Modifica: GET /api/jolly/services/[id] per i dati, POST /api/jolly/update-service con tutti i campi
 *   del form (il server applica solo le chiavi inviate). Il tipo non si cambia in modifica.
 * - Foto: POST /api/jolly/upload-service-photo (JPEG ridimensionato, vedi jollyServices.service).
 * - Pulizie: prezzo fisso piattaforma (€35 minimo per 2 ore) non modificabile, come il sito.
 * - Shuttle: documento d'identità e patente restano URL di testo come sul sito (nessun upload pubblico
 *   di documenti personali).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePreventRemove } from '@react-navigation/native';

import { Button, Input } from '../../components/ui';
import { theme } from '../../theme';
import {
  AVAILABILITY_OPTIONS,
  CATALOG_TYPES,
  CLEANING_MIN_HOURS,
  CLEANING_PLATFORM_MIN_EUR,
  CLEANING_PRICE_PER_HOUR,
  DAY_KEYS,
  JollyServicesService,
  MAX_GALLERY_PHOTOS,
  SERVICE_TYPES,
  STANDARD_PRICE_TYPES,
  VEHICLE_TYPES,
  jollyErrorMessage,
  normalizePriceTiers,
  numberToInput,
  parseDecimalInput,
  parseIntInput,
  serviceTypeLabel,
  type AvailabilityType,
  type JollyServiceDetail,
  type OperatingHours,
  type ServicePayload,
} from '../../services/jollyServices.service';
import type { ProfileScreenProps } from '../../types/navigation';
import { EmptyState, Notice, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';
import {
  ChipListInput,
  FieldLabel,
  FormCard,
  MultilineInput,
  PhotoGalleryField,
  SegmentedControl,
  SelectField,
  ToggleRow,
} from './components/jollyFormUi';
import {
  MenuEditor,
  OperatingHoursEditor,
  OrderedSkillsPicker,
  ShuttleEditor,
  emptyShuttleDraft,
  isValidTime,
  newDraftKey,
  sanitizeMoneyInput,
  type MenuCategoryDraft,
  type ShuttleDraft,
} from './components/ServiceTypeEditors';
import { ExperiencePackagesEditor, emptyPackageDraft, type PackageDraft } from './components/ExperiencePackagesEditor';

const TEXTS = {
  newTitle: 'Nuovo servizio',
  editTitle: 'Modifica servizio',
  loadError: 'Impossibile caricare il servizio.',
  retry: 'Riprova',
  typeLabel: 'Tipo di servizio *',
  typePlaceholder: 'Scegli il tipo di servizio',
  typeLocked: 'Il tipo di servizio non si può cambiare dopo la creazione.',
  availability: 'Disponibilità',
  title: 'Titolo del servizio *',
  titlePlaceholder: 'Es. Servizio pulizie professionali',
  description: 'Descrizione',
  descriptionPlaceholder: 'Descrivi il servizio che offri…',
  country: 'Paese *',
  city: 'Città *',
  cities: 'Città di operazione',
  countries: 'Paesi di operazione',
  skills: 'Competenze',
  active: 'Servizio attivo',
  activeHint: 'I servizi disattivati non sono visibili né prenotabili',
  save: 'Salva modifiche',
  create: 'Crea servizio',
  cancel: 'Annulla',
  uploading: 'Attendi la fine del caricamento delle foto.',
  discardTitle: 'Uscire senza salvare?',
  discardBody: 'Le modifiche non salvate andranno perse.',
  discard: 'Esci',
  stay: 'Resta',
};

const PHARMACY_DEFAULT_HOURS = { open: '09:00', close: '19:00', closed: false };

interface FormState {
  serviceType: string | null;
  title: string;
  description: string;
  availability: AvailabilityType;
  country: string;
  city: string;
  cities: string[];
  countries: string[];
  skills: string[];
  isActive: boolean;
  pricePerHour: string;
  pricePerService: string;
  experienceYears: string;
  percentageCommission: string;
  address: string;
  operatingHours: OperatingHours;
  deliveryAreas: string;
  whatsapp: string;
  vehicleType: string;
  galleryUrls: string[];
  expSubtype: 'boat' | 'quad';
  expTimeSlots: string;
  expCurrency: string;
  expLegacyPricePerDay: number | null;
  packages: PackageDraft[];
  menu: MenuCategoryDraft[];
  shuttle: ShuttleDraft;
}

function initialState(): FormState {
  return {
    serviceType: null,
    title: '',
    description: '',
    availability: 'flexible',
    country: '',
    city: '',
    cities: [],
    countries: [],
    skills: [],
    isActive: true,
    pricePerHour: '',
    pricePerService: '',
    experienceYears: '',
    percentageCommission: '',
    address: '',
    operatingHours: {},
    deliveryAreas: '',
    whatsapp: '',
    vehicleType: '',
    galleryUrls: [],
    expSubtype: 'boat',
    expTimeSlots: '',
    expCurrency: 'EUR',
    expLegacyPricePerDay: null,
    packages: [emptyPackageDraft()],
    menu: [],
    shuttle: emptyShuttleDraft(),
  };
}

/** Dettaglio dal server → stato del form. */
function stateFromDetail(detail: JollyServiceDetail): FormState {
  const s = detail.service;
  const base = initialState();
  const cover = s.cover_image_url;
  const portfolio = s.portfolio_images;
  const gallery = cover && !portfolio.includes(cover) ? [cover, ...portfolio] : portfolio;
  const sh = detail.shuttle;
  return {
    ...base,
    serviceType: s.service_type,
    title: s.title,
    description: s.description || '',
    availability: s.availability_type,
    country: s.location_country || s.operating_countries[0] || '',
    city: s.location_city || s.operating_cities[0] || '',
    cities: s.operating_cities,
    countries: s.operating_countries,
    skills: s.skills,
    isActive: s.is_active,
    pricePerHour: numberToInput(s.price_per_hour),
    pricePerService: numberToInput(s.price_per_service),
    experienceYears: s.experience_years != null ? String(s.experience_years) : '',
    percentageCommission: numberToInput(s.percentage_commission),
    address: s.location_address || '',
    operatingHours: s.operating_hours || {},
    deliveryAreas: s.delivery_areas || '',
    whatsapp: s.whatsapp_number || '',
    vehicleType: s.vehicle_type || '',
    galleryUrls: gallery.slice(0, MAX_GALLERY_PHOTOS),
    expSubtype: detail.experience?.experience_subtype || 'boat',
    expTimeSlots: detail.experience?.available_time_slots || '',
    expCurrency: detail.experience?.currency || 'EUR',
    expLegacyPricePerDay: detail.experience?.price_per_day ?? null,
    packages: detail.packages.map((pkg) => ({
      key: newDraftKey(),
      id: pkg.id,
      title: pkg.title,
      packageType: pkg.package_type,
      price: numberToInput(pkg.price),
      description: pkg.description || '',
      timeSlots: pkg.time_slots || '',
      maxParticipants: pkg.max_participants != null ? String(pkg.max_participants) : '',
      tiers: pkg.price_tiers.map((t) => ({ key: newDraftKey(), guests: String(t.guests), price: numberToInput(t.price) })),
      photoUrls: pkg.photo_urls,
      isPublished: pkg.is_published,
    })),
    menu: detail.menu_categories.map((c) => ({
      key: newDraftKey(),
      name: c.name,
      items: c.items.map((i) => ({
        key: newDraftKey(),
        name: i.name,
        description: i.description || '',
        price: numberToInput(i.price),
        imageUrl: i.image_url,
      })),
    })),
    shuttle: sh
      ? {
          workDays: sh.work_days,
          timeSlots: sh.work_time_slots.map((t) => ({ key: newDraftKey(), start: t.start, end: t.end })),
          routes: sh.routes.map((r) => ({ key: newDraftKey(), from: r.from, to: r.to })),
          pricePer10Km: numberToInput(sh.price_per_10_km),
          pricePer10MinWaiting: numberToInput(sh.price_per_10_min_waiting),
          carPhotoUrl: sh.car_photo_url,
          driverName: sh.driver_display_name || '',
          whatsapp: sh.whatsapp_number || '',
          idDocUrl: sh.id_document_url || '',
          licenseUrl: sh.driver_license_url || '',
          termsAcceptedAt: sh.terms_accepted_at,
          privacyAcceptedAt: sh.privacy_accepted_at,
          reviewStatus: sh.admin_review_status,
        }
      : emptyShuttleDraft(),
  };
}

type BuildResult = { payload: ServicePayload; error?: undefined } | { payload?: undefined; error: string };

/** Valida il form e costruisce il payload per create-service / update-service. */
function buildPayload(f: FormState, isEdit: boolean): BuildResult {
  const type = f.serviceType;
  if (!type) return { error: 'Scegli il tipo di servizio.' };
  const title = f.title.trim();
  if (!title) return { error: 'Inserisci il titolo del servizio.' };
  const country = f.country.trim();
  const city = f.city.trim();
  if (!country || !city) return { error: 'Inserisci paese e città del servizio.' };

  const payload: ServicePayload = {
    service_type: type,
    title,
    description: f.description.trim() || null,
    availability_type: f.availability,
    operating_cities: f.cities,
    operating_countries: f.countries,
    skills: f.skills,
    location_country: country,
    location_city: city,
  };
  if (isEdit) payload.is_active = f.isActive;

  // Prezzi per tipo (come le pagine del sito)
  if (type === 'cleaning') {
    payload.price_per_hour = CLEANING_PRICE_PER_HOUR;
    payload.price_per_service = CLEANING_PLATFORM_MIN_EUR;
    if (f.experienceYears.trim()) {
      const years = parseIntInput(f.experienceYears);
      if (years == null || years > 99) return { error: 'Anni di esperienza: inserisci un numero da 0 a 99.' };
      payload.experience_years = years;
    } else {
      payload.experience_years = null;
    }
  } else if (STANDARD_PRICE_TYPES.has(type)) {
    const hour = f.pricePerHour.trim() ? parseDecimalInput(f.pricePerHour) : null;
    const service = f.pricePerService.trim() ? parseDecimalInput(f.pricePerService) : null;
    if (f.pricePerHour.trim() && hour == null) return { error: 'Prezzo per ora non valido.' };
    if (f.pricePerService.trim() && service == null) return { error: 'Prezzo per servizio non valido.' };
    payload.price_per_hour = hour;
    payload.price_per_service = service;
  } else {
    payload.price_per_hour = null;
    payload.price_per_service = null;
  }

  if (type === 'property_management') {
    if (f.percentageCommission.trim()) {
      const pct = parseDecimalInput(f.percentageCommission);
      if (pct == null || pct > 100) return { error: 'Percentuale commissione: inserisci un valore da 0 a 100.' };
      payload.percentage_commission = pct;
    } else {
      payload.percentage_commission = null;
    }
  }

  if (type === 'supplier' || type === 'pharmacist') {
    const address = f.address.trim();
    if (type === 'pharmacist' && !address) return { error: 'Inserisci l\'indirizzo completo della farmacia.' };
    payload.location_address = address || null;
  }

  if (type === 'pharmacist') {
    const hours: OperatingHours = {};
    for (const day of DAY_KEYS) {
      const d = f.operatingHours[day] || PHARMACY_DEFAULT_HOURS;
      if (!d.closed && (!isValidTime(d.open) || !isValidTime(d.close))) {
        return { error: 'Controlla gli orari di apertura: usa il formato HH:MM.' };
      }
      hours[day] = { open: d.open, close: d.close, closed: d.closed };
    }
    payload.operating_hours = hours;
  }

  if (type === 'cooking') {
    const categories: { name: string; sort_order: number; items: Record<string, unknown>[] }[] = [];
    for (const cat of f.menu) {
      const name = cat.name.trim();
      if (!name && cat.items.length === 0) continue;
      if (!name) return { error: 'Dai un nome a ogni categoria del menu.' };
      const items: Record<string, unknown>[] = [];
      for (const item of cat.items) {
        const itemName = item.name.trim();
        if (!itemName && !item.price.trim() && !item.description.trim() && !item.imageUrl) continue;
        if (!itemName) return { error: `Categoria "${name}": dai un nome a ogni piatto.` };
        const price = parseDecimalInput(item.price);
        if (price == null) return { error: `Inserisci il prezzo di "${itemName}".` };
        items.push({
          name: itemName,
          description: item.description.trim() || null,
          image_url: item.imageUrl || null,
          price,
          sort_order: items.length,
        });
      }
      categories.push({ name, sort_order: categories.length, items });
    }
    payload.menu_categories = categories;
    payload.delivery_areas = f.deliveryAreas.trim() || null;
    payload.whatsapp_number = f.whatsapp.trim() || null;
  }

  if (type === 'driver') {
    const sh = f.shuttle;
    const slots: { start: string; end: string }[] = [];
    for (const s of sh.timeSlots) {
      if (!s.start.trim() && !s.end.trim()) continue;
      if (!isValidTime(s.start) || !isValidTime(s.end)) return { error: 'Fasce orarie: usa il formato HH:MM (es. 08:00).' };
      slots.push({ start: s.start.trim(), end: s.end.trim() });
    }
    const routes: { from: string; to: string }[] = [];
    for (const r of sh.routes) {
      if (!r.from.trim() && !r.to.trim()) continue;
      if (!r.from.trim() || !r.to.trim()) return { error: 'Completa partenza e arrivo di ogni tratta.' };
      routes.push({ from: r.from.trim(), to: r.to.trim() });
    }
    const km = sh.pricePer10Km.trim() ? parseDecimalInput(sh.pricePer10Km) : null;
    const waiting = sh.pricePer10MinWaiting.trim() ? parseDecimalInput(sh.pricePer10MinWaiting) : null;
    if (sh.pricePer10Km.trim() && km == null) return { error: 'Prezzo ogni 10 km non valido.' };
    if (sh.pricePer10MinWaiting.trim() && waiting == null) return { error: 'Prezzo attesa non valido.' };
    payload.vehicle_type = f.vehicleType || null;
    payload.shuttle = {
      work_time_slots: slots.length ? slots : null,
      work_days: sh.workDays.length ? sh.workDays : null,
      routes: routes.length ? routes : null,
      price_per_10_km: km,
      price_per_10_min_waiting: waiting,
      car_photo_url: sh.carPhotoUrl || null,
      driver_display_name: sh.driverName.trim() || null,
      whatsapp_number: sh.whatsapp.trim() || null,
      id_document_url: sh.idDocUrl.trim() || null,
      driver_license_url: sh.licenseUrl.trim() || null,
      terms_accepted_at: sh.termsAcceptedAt,
      privacy_accepted_at: sh.privacyAcceptedAt,
    };
  }

  if (type === 'experiences') {
    const packages: Record<string, unknown>[] = [];
    for (let i = 0; i < f.packages.length; i++) {
      const pkg = f.packages[i];
      const pkgTitle = pkg.title.trim();
      const hasContent = pkgTitle || pkg.price.trim() || pkg.description.trim() || pkg.tiers.length || pkg.photoUrls.length;
      if (!hasContent) continue;
      if (!pkgTitle) return { error: `Dai un titolo al pacchetto ${i + 1}.` };
      for (const t of pkg.tiers) {
        const g = parseIntInput(t.guests);
        const pr = parseDecimalInput(t.price);
        if (g == null || g < 1 || pr == null || pr <= 0) {
          return { error: `"${pkgTitle}": completa ogni scaglione con persone (almeno 1) e prezzo.` };
        }
      }
      const tiers = normalizePriceTiers(pkg.tiers.map((t) => ({ guests: t.guests, price: t.price })));
      const fixed = parseDecimalInput(pkg.price);
      const minTier = tiers.length ? Math.min(...tiers.map((t) => t.price)) : null;
      const price = minTier ?? fixed;
      if (price == null || price <= 0) return { error: `Inserisci il prezzo di "${pkgTitle}".` };
      const maxP = pkg.maxParticipants.trim() ? parseIntInput(pkg.maxParticipants) : null;
      packages.push({
        ...(isEdit && pkg.id ? { id: pkg.id } : {}),
        title: pkgTitle,
        description: pkg.description.trim() || null,
        package_type: pkg.packageType,
        price,
        time_slots: pkg.timeSlots.trim() || null,
        max_participants: maxP && maxP > 0 ? maxP : null,
        price_tiers: tiers,
        photo_urls: pkg.photoUrls,
        is_published: pkg.isPublished,
        sort_order: packages.length,
      });
    }
    const legacy = f.expLegacyPricePerDay;
    if (packages.length === 0 && !(isEdit && legacy != null && legacy > 0)) {
      return { error: 'Aggiungi almeno un pacchetto con titolo e prezzo.' };
    }
    const firstPkgPhoto = (packages[0]?.photo_urls as string[] | undefined)?.[0] || null;
    payload.currency = f.expCurrency || 'EUR';
    payload.cover_image_url = f.galleryUrls[0] || firstPkgPhoto || null;
    payload.portfolio_images = f.galleryUrls;
    payload.service_metadata = { currency: f.expCurrency || 'EUR' };
    payload.experience = {
      experience_subtype: f.expSubtype,
      currency: f.expCurrency || 'EUR',
      available_time_slots: f.expTimeSlots.trim() || null,
      ...(isEdit && legacy != null && legacy > 0 ? { price_per_day: legacy } : {}),
      packages,
    };
  }

  return { payload };
}

export default function JollyServiceFormScreen({ navigation, route }: ProfileScreenProps<'JollyServiceForm'>) {
  const p = useBookingPalette();
  const serviceId = route.params?.serviceId;
  const isEdit = !!serviceId;

  const [form, setForm] = useState<FormState>(initialState);
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploads, setUploads] = useState(0);
  // Stato (non ref): usePreventRemove si rivaluta a ogni render e disattiva lo swipe indietro
  const [dirty, setDirty] = useState(false);
  const [allowLeave, setAllowLeave] = useState(false);
  // Uscita consentita già nello stesso tick (replace subito dopo il salvataggio, prima del re-render)
  const allowLeaveRef = useRef(false);

  const patch = useCallback((changes: Partial<FormState>) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, ...changes }));
  }, []);

  const permitLeave = useCallback(() => {
    allowLeaveRef.current = true;
    setAllowLeave(true);
  }, []);

  const onBusyChange = useCallback((busy: boolean) => {
    setUploads((n) => Math.max(0, n + (busy ? 1 : -1)));
  }, []);

  const load = useCallback(async () => {
    if (!serviceId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const detail = await JollyServicesService.getService(serviceId);
      setForm(stateFromDetail(detail));
      setDirty(false);
    } catch (err) {
      setLoadError(jollyErrorMessage(err, TEXTS.loadError));
    } finally {
      setLoading(false);
    }
  }, [serviceId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Conferma prima di uscire con modifiche non salvate. usePreventRemove (non 'beforeRemove' +
  // preventDefault) perché nello stack nativo blocca anche lo swipe indietro PRIMA che la schermata
  // venga tolta, senza disallineare lo stato nativo e quello di React Navigation.
  usePreventRemove(dirty && !allowLeave, ({ data }) => {
    if (allowLeaveRef.current) {
      // Salvataggio appena riuscito (replace/goBack nello stesso tick): si esce senza chiedere
      navigation.dispatch(data.action);
      return;
    }
    Alert.alert(TEXTS.discardTitle, TEXTS.discardBody, [
      { text: TEXTS.stay, style: 'cancel' },
      {
        text: TEXTS.discard,
        style: 'destructive',
        onPress: () => {
          permitLeave();
          navigation.dispatch(data.action);
        },
      },
    ]);
  });

  const submit = async () => {
    if (saving) return;
    if (uploads > 0) {
      Alert.alert('Attendi', TEXTS.uploading);
      return;
    }
    const built = buildPayload(form, isEdit);
    if (built.error !== undefined) {
      Alert.alert('Controlla i dati', built.error);
      return;
    }
    setSaving(true);
    try {
      if (isEdit && serviceId) {
        const { warning } = await JollyServicesService.updateService(serviceId, built.payload);
        permitLeave();
        Alert.alert('Servizio aggiornato', warning || 'Le modifiche sono state salvate.', [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
      } else {
        const newId = await JollyServicesService.createService(built.payload);
        permitLeave();
        if (form.serviceType && CATALOG_TYPES.has(form.serviceType)) {
          Alert.alert('Servizio creato', 'Ora aggiungi i prodotti al catalogo.');
          navigation.replace('JollyServiceCatalog', { serviceId: newId, title: form.title.trim() });
        } else {
          Alert.alert('Servizio creato', 'Il servizio è stato creato con successo.', [
            { text: 'OK', onPress: () => navigation.goBack() },
          ]);
        }
      }
    } catch (err) {
      Alert.alert('Errore', jollyErrorMessage(err, isEdit ? 'Errore nell\'aggiornamento del servizio.' : 'Errore nella creazione del servizio.'));
    } finally {
      setSaving(false);
    }
  };

  const header = <ScreenHeader title={isEdit ? TEXTS.editTitle : TEXTS.newTitle} onBack={() => navigation.goBack()} />;

  if (loading) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        {header}
        <View style={bookingStyles.centered}>
          <ActivityIndicator size="large" color={theme.colors.primary.blue} />
        </View>
      </SafeAreaView>
    );
  }

  if (loadError) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        {header}
        <View style={bookingStyles.centered}>
          <EmptyState icon="cloud-offline-outline" text={loadError} />
          <Button variant="outline" onPress={() => void load()}>
            {TEXTS.retry}
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  const type = form.serviceType;
  const typeOptions = SERVICE_TYPES.map((t) => ({ value: t, label: serviceTypeLabel(t) }));

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      {header}
      <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={bookingStyles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <FormCard title="Informazioni servizio">
            {isEdit ? (
              <View style={styles.block}>
                <FieldLabel hint={TEXTS.typeLocked}>Tipo di servizio</FieldLabel>
                <Text style={[styles.lockedType, { color: p.text }]}>{serviceTypeLabel(type)}</Text>
              </View>
            ) : (
              <SelectField
                label={TEXTS.typeLabel}
                value={type}
                options={typeOptions}
                placeholder={TEXTS.typePlaceholder}
                onChange={(v) => patch({ serviceType: v, skills: v === 'property_management' || type === 'property_management' ? [] : form.skills })}
              />
            )}

            <View style={styles.block}>
              <FieldLabel>{TEXTS.availability}</FieldLabel>
              <SegmentedControl options={AVAILABILITY_OPTIONS} value={form.availability} onChange={(v) => patch({ availability: v })} />
            </View>

            <Input
              label={TEXTS.title}
              value={form.title}
              onChangeText={(t) => patch({ title: t })}
              placeholder={TEXTS.titlePlaceholder}
              maxLength={150}
            />
            <MultilineInput
              label={TEXTS.description}
              value={form.description}
              onChangeText={(t) => patch({ description: t })}
              placeholder={TEXTS.descriptionPlaceholder}
              maxLength={3000}
            />

            <View style={styles.row2}>
              <Input
                label={TEXTS.country}
                value={form.country}
                onChangeText={(t) => patch({ country: t })}
                placeholder="Es. Italia"
                containerStyle={styles.col}
                maxLength={80}
              />
              <Input
                label={TEXTS.city}
                value={form.city}
                onChangeText={(t) => patch({ city: t })}
                placeholder="Es. Palermo"
                containerStyle={styles.col}
                maxLength={80}
              />
            </View>

            {isEdit ? (
              <ToggleRow label={TEXTS.active} hint={TEXTS.activeHint} value={form.isActive} onValueChange={(v) => patch({ isActive: v })} />
            ) : null}
          </FormCard>

          {type ? <TypeSection form={form} patch={patch} onBusyChange={onBusyChange} /> : null}

          {type ? (
            <FormCard title="Zona di lavoro e competenze">
              <ChipListInput
                label={TEXTS.cities}
                values={form.cities}
                onChange={(v) => patch({ cities: v })}
                placeholder="Aggiungi una città"
              />
              <ChipListInput
                label={TEXTS.countries}
                values={form.countries}
                onChange={(v) => patch({ countries: v })}
                placeholder="Aggiungi un paese"
              />
              {type === 'property_management' ? (
                <OrderedSkillsPicker selected={form.skills} onChange={(v) => patch({ skills: v })} />
              ) : (
                <ChipListInput
                  label={TEXTS.skills}
                  values={form.skills}
                  onChange={(v) => patch({ skills: v })}
                  placeholder="Aggiungi una competenza"
                />
              )}
            </FormCard>
          ) : null}

          <Button onPress={() => void submit()} loading={saving} disabled={saving || uploads > 0} style={styles.submit}>
            {isEdit ? TEXTS.save : TEXTS.create}
          </Button>
          <Button variant="ghost" onPress={() => navigation.goBack()} disabled={saving}>
            {TEXTS.cancel}
          </Button>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Sezione con i campi specifici del tipo di servizio. */
function TypeSection({
  form,
  patch,
  onBusyChange,
}: {
  form: FormState;
  patch: (changes: Partial<FormState>) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const p = useBookingPalette();
  const type = form.serviceType || '';

  if (type === 'cleaning') {
    return (
      <FormCard title="Prezzo e esperienza">
        <Notice icon="pricetag-outline" tone="info">
          {`Prezzo piattaforma per le pulizie: minimo €${CLEANING_PLATFORM_MIN_EUR} per ${CLEANING_MIN_HOURS} ore di prenotazione. Il prezzo non è modificabile.`}
        </Notice>
        <Input
          label="Anni di esperienza (facoltativo)"
          value={form.experienceYears}
          onChangeText={(t) => patch({ experienceYears: t.replace(/\D/g, '').slice(0, 2) })}
          keyboardType="number-pad"
          placeholder="Es. 5"
        />
      </FormCard>
    );
  }

  if (type === 'property_management') {
    return (
      <FormCard title="Commissione">
        <Input
          label="Percentuale commissione richiesta idealmente (%)"
          value={form.percentageCommission}
          onChangeText={(t) => patch({ percentageCommission: sanitizeMoneyInput(t) })}
          keyboardType="decimal-pad"
          placeholder="Es. 15"
          helperText="La percentuale che desideri per la gestione della proprietà"
        />
      </FormCard>
    );
  }

  if (type === 'driver') {
    return (
      <FormCard title="Shuttle service">
        <SelectField
          label="Tipo di vettura"
          value={form.vehicleType || null}
          options={[{ value: '', label: 'Non specificato' }, ...VEHICLE_TYPES.map((v) => ({ value: v, label: v }))]}
          placeholder="Seleziona tipo di vettura"
          onChange={(v) => patch({ vehicleType: v })}
        />
        <ShuttleEditor value={form.shuttle} onChange={(shuttle) => patch({ shuttle })} onBusyChange={onBusyChange} />
      </FormCard>
    );
  }

  if (type === 'cooking') {
    return (
      <FormCard title="Menu" subtitle="Categorie e piatti con prezzo, ingredienti e foto.">
        <MenuEditor categories={form.menu} onChange={(menu) => patch({ menu })} onBusyChange={onBusyChange} />
        <View style={styles.spacer} />
        <MultilineInput
          label="Zone di consegna a domicilio (facoltativo)"
          value={form.deliveryAreas}
          onChangeText={(t) => patch({ deliveryAreas: t })}
          placeholder="Es. Roma centro, Municipio I e II"
          minHeight={60}
          maxLength={1000}
        />
        <Input
          label="WhatsApp prenotazioni / asporto (facoltativo)"
          value={form.whatsapp}
          onChangeText={(t) => patch({ whatsapp: t })}
          placeholder="Es. +39 333 1234567"
          keyboardType="phone-pad"
          maxLength={40}
        />
      </FormCard>
    );
  }

  if (type === 'experiences') {
    return (
      <>
        <FormCard title="Esperienza">
          <View style={styles.block}>
            <FieldLabel>Tipo di esperienza</FieldLabel>
            <SegmentedControl
              options={[
                { value: 'boat', label: 'Escursione in barca' },
                { value: 'quad', label: 'Escursione in quad' },
              ]}
              value={form.expSubtype}
              onChange={(v) => patch({ expSubtype: v })}
            />
          </View>
          <MultilineInput
            label="Fasce orarie disponibili"
            value={form.expTimeSlots}
            onChangeText={(t) => patch({ expTimeSlots: t })}
            placeholder="Es. 9:00–13:00, 15:00–19:00"
            minHeight={60}
            maxLength={500}
          />
          <PhotoGalleryField
            label="Foto (es. dell'imbarcazione)"
            hint="Saranno mostrate a chi prenota dal tuo profilo. La prima foto è la copertina."
            urls={form.galleryUrls}
            onChange={(galleryUrls) => patch({ galleryUrls })}
            max={MAX_GALLERY_PHOTOS}
            coverFirst
            onBusyChange={onBusyChange}
          />
        </FormCard>
        <FormCard title="Pacchetti / tour offerti">
          <ExperiencePackagesEditor
            packages={form.packages}
            currency={form.expCurrency || 'EUR'}
            onChange={(packages) => patch({ packages })}
            onBusyChange={onBusyChange}
          />
        </FormCard>
      </>
    );
  }

  if (type === 'supplier' || type === 'pharmacist') {
    return (
      <FormCard title="Informazioni sul luogo">
        <Input
          label={type === 'pharmacist' ? 'Indirizzo completo *' : 'Indirizzo completo'}
          value={form.address}
          onChangeText={(t) => patch({ address: t })}
          placeholder="Es. Via Roma 123"
          maxLength={300}
        />
        {type === 'pharmacist' ? (
          <>
            <FieldLabel>Orari operativi</FieldLabel>
            <OperatingHoursEditor value={form.operatingHours} onChange={(operatingHours) => patch({ operatingHours })} />
          </>
        ) : null}
        <Text style={[styles.note, { color: p.secondary }]}>
          I prodotti si gestiscono dal catalogo del servizio, disponibile dopo la creazione.
        </Text>
      </FormCard>
    );
  }

  if (STANDARD_PRICE_TYPES.has(type)) {
    return (
      <FormCard title="Prezzi">
        <View style={styles.row2}>
          <Input
            label="Prezzo per ora (€)"
            value={form.pricePerHour}
            onChangeText={(t) => patch({ pricePerHour: sanitizeMoneyInput(t) })}
            keyboardType="decimal-pad"
            placeholder="0,00"
            containerStyle={styles.col}
          />
          <Input
            label="Prezzo per servizio (€)"
            value={form.pricePerService}
            onChangeText={(t) => patch({ pricePerService: sanitizeMoneyInput(t) })}
            keyboardType="decimal-pad"
            placeholder="0,00"
            containerStyle={styles.col}
          />
        </View>
      </FormCard>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  block: { marginBottom: theme.spacing.md },
  row2: { flexDirection: 'row', gap: theme.spacing.sm },
  col: { flex: 1 },
  lockedType: { ...theme.typography.body, fontWeight: '600' },
  submit: { marginTop: theme.spacing.md, marginBottom: theme.spacing.sm },
  spacer: { height: theme.spacing.md },
  note: { ...theme.typography.footnote, marginTop: theme.spacing.sm },
});
