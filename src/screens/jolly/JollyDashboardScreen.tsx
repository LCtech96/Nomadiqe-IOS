/**
 * Jolly Dashboard Screen — porting nativo di /dashboard/jolly del sito (nessun rimando al sito).
 *
 * Dati (API del sito con il Bearer Supabase, vedi services/jollyServices.service.ts):
 * - I tuoi servizi: GET /api/jolly/services (+ stato approvazione). Azioni: Modifica (JollyServiceForm),
 *   Disponibilità (JollyServiceAvailability), Catalogo per fornitore/farmacista (JollyServiceCatalog),
 *   Elimina (DELETE /api/jolly/services/[id], con conferma).
 * - Richieste di servizio: GET /api/service-requests/mine (sola lettura anche sul sito: si risponde
 *   all'host in chat o dal suo profilo).
 * - Prenotazioni e collaborazioni: GET /api/jolly/inbox. Prenotazione pagata → JollyBookingDetail;
 *   richiesta non pagata o collaborazione → CollabDetail (collaborazioni native).
 * - Host nella tua zona: GET /api/jolly/hosts-in-area per il primo servizio con area impostata.
 * - Link tracciati → JollyLinks. Pagamenti → card Stripe (pagina di Stripe nel browser in-app).
 */

import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, ActivityIndicator, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '../../components/ui';
import { theme } from '../../theme';
import { formatDateIt, formatEuro } from '../../services/bookings.service';
import {
  CATALOG_TYPES,
  CLEANING_MIN_HOURS,
  CLEANING_PLATFORM_MIN_EUR,
  JollyServicesService,
  jollyErrorMessage,
  serviceTypeLabel,
  type HostInArea,
  type JollyInboxBooking,
  type JollyInboxData,
  type JollyServiceRequest,
  type JollyServiceRow,
  type JollyServicesList,
} from '../../services/jollyServices.service';
import type { ProfileScreenProps } from '../../types/navigation';
import {
  EmptyState,
  Notice,
  ScreenHeader,
  SectionTitle,
  StatusPill,
  bookingStyles,
  genericStatusInfo,
  useBookingPalette,
} from '../bookings/bookingUi';
import { JollyPayoutsCard } from './components/JollyPayoutsCard';

const DIRECTION_LABELS: Record<string, string> = {
  h2j: 'Host → te',
  j2h: 'Tu → host',
  c2j: 'Creator → te',
  j2c: 'Tu → creator',
  j2j: 'Tra jolly',
  t2j: 'Viaggiatore → te',
};

const TEXTS = {
  title: 'Dashboard jolly',
  newService: 'Nuovo servizio',
  pendingTitle: 'Registrazione completata',
  pendingBody:
    'La tua richiesta è in attesa di approvazione dal team Nomadiqe. Stiamo revisionando il tuo profilo e i servizi che offri: ti contatteremo via email non appena verrai approvato.',
  rejected: 'La tua candidatura jolly non è stata approvata: non puoi creare nuovi servizi. Contatta l\'assistenza per maggiori informazioni.',
  services: 'I tuoi servizi',
  noServices: 'Non hai ancora servizi',
  noServicesHint: 'Crea il tuo primo servizio per farti trovare da host e viaggiatori.',
  createFirst: 'Crea il primo servizio',
  bookings: 'Prenotazioni dei servizi',
  noBookings: 'Nessuna prenotazione',
  noBookingsHint: 'Le prenotazioni pagate e le richieste dei viaggiatori compariranno qui.',
  collaborations: 'Collaborazioni',
  noCollaborations: 'Nessuna collaborazione',
  requests: 'Richieste di servizio',
  requestsHint: 'Le richieste che gli host ti hanno inviato.',
  noRequests: 'Nessuna richiesta ricevuta',
  noRequestsHint: 'Le richieste degli host per i tuoi servizi compariranno qui.',
  hosts: 'Host nella tua zona',
  hostsHint: 'Host che potrebbero richiedere i tuoi servizi.',
  noHosts: 'Nessun host attivo al momento nella tua zona.',
  links: 'Link tracciati',
  linksHint: 'Link di condivisione e referral con click e prenotazioni.',
  edit: 'Modifica',
  availability: 'Disponibilità',
  catalog: 'Catalogo',
  delete: 'Elimina',
  deleteTitle: 'Eliminare il servizio?',
  deleteBody:
    'L\'operazione non può essere annullata. Verranno eliminati anche pacchetti, menu, prodotti, date chiuse e link del servizio.',
  cancel: 'Annulla',
  write: 'Scrivi',
  profile: 'Profilo',
  toManage: 'Da gestire',
  loadErrorServices: 'Impossibile caricare i servizi. Trascina verso il basso per riprovare.',
  loadErrorRequests: 'Impossibile caricare le richieste. Trascina verso il basso per riprovare.',
  loadErrorInbox: 'Impossibile caricare prenotazioni e collaborazioni. Trascina verso il basso per riprovare.',
};

/** Stati di collaboration_requests (lib/collab-funnel.ts) non coperti da genericStatusInfo. */
function collabStatusInfo(status: string): ReturnType<typeof genericStatusInfo> {
  switch (String(status).toLowerCase()) {
    case 'approved':
      return { label: 'Approvata', tone: 'success' };
    case 'negotiation':
      return { label: 'In trattativa', tone: 'info' };
    case 'contract_pending':
      return { label: 'Da firmare', tone: 'warning' };
    case 'active':
      return { label: 'Attiva', tone: 'info' };
    default:
      return genericStatusInfo(status);
  }
}

function servicePriceLine(s: JollyServiceRow, packagesCount: number): string | null {
  if (s.service_type === 'cleaning') return `Da €${CLEANING_PLATFORM_MIN_EUR} (min. ${CLEANING_MIN_HOURS} ore)`;
  if (s.service_type === 'property_management') {
    return s.percentage_commission != null ? `${String(s.percentage_commission).replace('.', ',')}% commissione` : null;
  }
  if (s.service_type === 'experiences') {
    return packagesCount > 0 ? `${packagesCount} ${packagesCount === 1 ? 'pacchetto' : 'pacchetti'}` : null;
  }
  const parts: string[] = [];
  if (s.price_per_hour != null) parts.push(`${formatEuro(s.price_per_hour)}/ora`);
  if (s.price_per_service != null) parts.push(`${formatEuro(s.price_per_service)}/servizio`);
  return parts.length ? parts.join(' · ') : null;
}

export default function JollyDashboardScreen({ navigation }: ProfileScreenProps<'JollyDashboard'>) {
  const p = useBookingPalette();
  const [servicesData, setServicesData] = useState<JollyServicesList | null>(null);
  const [servicesError, setServicesError] = useState<string | null>(null);
  const [requests, setRequests] = useState<JollyServiceRequest[]>([]);
  const [completedCounts, setCompletedCounts] = useState<Record<string, number>>({});
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [inbox, setInbox] = useState<JollyInboxData | null>(null);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [hosts, setHosts] = useState<HostInArea[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [payoutsKey, setPayoutsKey] = useState(0);
  const loadedOnce = useRef(false);

  const loadHosts = useCallback(async (services: JollyServiceRow[]) => {
    const withArea = services.find(
      (s) =>
        s.location_latitude != null &&
        s.location_longitude != null &&
        s.service_area_radius_km != null &&
        s.service_area_radius_km > 0
    );
    if (!withArea) {
      setHosts(null);
      return;
    }
    try {
      setHosts(await JollyServicesService.getHostsInArea(withArea.id));
    } catch {
      setHosts([]);
    }
  }, []);

  const load = useCallback(async () => {
    const [servicesRes, requestsRes, inboxRes] = await Promise.allSettled([
      JollyServicesService.listMyServices(),
      JollyServicesService.getServiceRequests(),
      JollyServicesService.getInbox(),
    ]);
    if (servicesRes.status === 'fulfilled') {
      setServicesData(servicesRes.value);
      setServicesError(null);
      void loadHosts(servicesRes.value.services);
    } else {
      console.warn('[jolly-dashboard] servizi non caricati:', (servicesRes.reason as Error)?.message);
      setServicesError(jollyErrorMessage(servicesRes.reason, TEXTS.loadErrorServices));
    }
    if (requestsRes.status === 'fulfilled') {
      setRequests(requestsRes.value.requests);
      setCompletedCounts(requestsRes.value.completedCounts);
      setRequestsError(null);
    } else {
      console.warn('[jolly-dashboard] richieste non caricate:', (requestsRes.reason as Error)?.message);
      setRequestsError(TEXTS.loadErrorRequests);
    }
    if (inboxRes.status === 'fulfilled') {
      setInbox(inboxRes.value);
      setInboxError(null);
    } else {
      console.warn('[jolly-dashboard] inbox non caricata:', (inboxRes.reason as Error)?.message);
      setInboxError(TEXTS.loadErrorInbox);
    }
    loadedOnce.current = true;
    setLoading(false);
  }, [loadHosts]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    setPayoutsKey((k) => k + 1);
    await load();
    setRefreshing(false);
  };

  const openBooking = (b: JollyInboxBooking) => {
    // Stessa logica di bookingHref (components/jolly/jolly-inbox-panels.tsx del sito)
    if (b.payment_status === 'paid' && b.transaction_id) {
      navigation.navigate('JollyBookingDetail', { transactionId: b.transaction_id });
    } else {
      navigation.navigate('CollabDetail', { collaborationId: b.id });
    }
  };

  const confirmDelete = (s: JollyServiceRow) => {
    Alert.alert(TEXTS.deleteTitle, `"${s.title}"\n\n${TEXTS.deleteBody}`, [
      { text: TEXTS.cancel, style: 'cancel' },
      {
        text: TEXTS.delete,
        style: 'destructive',
        onPress: async () => {
          setDeletingId(s.id);
          try {
            await JollyServicesService.deleteService(s.id);
            setServicesData((prev) => (prev ? { ...prev, services: prev.services.filter((x) => x.id !== s.id) } : prev));
            void load();
          } catch (err) {
            Alert.alert('Errore', jollyErrorMessage(err, 'Impossibile eliminare il servizio.'));
          } finally {
            setDeletingId(null);
          }
        },
      },
    ]);
  };

  if (loading && !loadedOnce.current) {
    return (
      <View style={[bookingStyles.centered, { backgroundColor: p.bg }]}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  }

  const services = servicesData?.services || [];
  const packages = servicesData?.packages || [];
  const approval = (servicesData?.approvalStatus || '').toLowerCase();
  const canCreate = approval !== 'pending' && approval !== 'rejected';
  const serviceTitleById: Record<string, string> = {};
  services.forEach((s) => {
    serviceTitleById[s.id] = s.title;
  });
  const pendingRequests = requests.filter((r) => r.status === 'pending').length;

  const headerRight = canCreate ? (
    <TouchableOpacity
      onPress={() => navigation.navigate('JollyServiceForm')}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      accessibilityRole="button"
      accessibilityLabel={TEXTS.newService}
    >
      <Ionicons name="add-circle-outline" size={26} color={theme.colors.primary.blue} />
    </TouchableOpacity>
  ) : undefined;

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} right={headerRight} />
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />}
      >
        {approval === 'pending' ? (
          <Notice icon="time-outline" tone="warning">
            {`${TEXTS.pendingTitle}. ${TEXTS.pendingBody}`}
          </Notice>
        ) : approval === 'rejected' ? (
          <Notice icon="alert-circle-outline" tone="error">
            {TEXTS.rejected}
          </Notice>
        ) : null}

        {/* Riepilogo */}
        <View style={styles.statsRow}>
          <Stat label="Richieste" value={requests.length} />
          <Stat label="In attesa" value={pendingRequests} />
          <Stat label="Servizi attivi" value={services.filter((s) => s.is_active).length} />
          <Stat label="Servizi totali" value={services.length} />
          {inbox ? <Stat label="Prenotazioni" value={inbox.stats.bookings_total} /> : null}
          {inbox ? <Stat label="Collaborazioni" value={inbox.stats.collaborations_total} /> : null}
        </View>

        {/* I tuoi servizi */}
        <SectionTitle>{TEXTS.services}</SectionTitle>
        {servicesError ? (
          <Notice icon="cloud-offline-outline" tone="error">
            {servicesError}
          </Notice>
        ) : services.length === 0 ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <EmptyState icon="briefcase-outline" text={TEXTS.noServices} hint={canCreate ? TEXTS.noServicesHint : undefined} />
            {canCreate ? <Button onPress={() => navigation.navigate('JollyServiceForm')}>{TEXTS.createFirst}</Button> : null}
          </View>
        ) : (
          services.map((s) => {
            const pkgCount = packages.filter((x) => x.service_id === s.id).length;
            const priceLine = servicePriceLine(s, pkgCount);
            const completed = completedCounts[s.id] || 0;
            const deleting = deletingId === s.id;
            return (
              <View key={s.id} style={[bookingStyles.card, { backgroundColor: p.card, opacity: deleting ? 0.5 : 1 }]}>
                <View style={bookingStyles.cardTopRow}>
                  <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={2}>
                    {s.title}
                  </Text>
                  <StatusPill label={s.is_active ? 'Attivo' : 'Disattivato'} tone={s.is_active ? 'success' : 'neutral'} />
                </View>
                <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>{serviceTypeLabel(s.service_type)}</Text>
                {s.description ? (
                  <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={2}>
                    {s.description}
                  </Text>
                ) : null}
                {priceLine ? <Text style={[styles.priceLine, { color: p.text }]}>{priceLine}</Text> : null}
                <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
                  {`${completed} ${completed === 1 ? 'richiesta completata' : 'richieste completate'}`}
                </Text>
                <View style={styles.serviceActions}>
                  <ServiceAction
                    icon="create-outline"
                    label={TEXTS.edit}
                    onPress={() => navigation.navigate('JollyServiceForm', { serviceId: s.id })}
                    disabled={deleting}
                  />
                  <ServiceAction
                    icon="calendar-outline"
                    label={TEXTS.availability}
                    onPress={() => navigation.navigate('JollyServiceAvailability', { serviceId: s.id, title: s.title })}
                    disabled={deleting}
                  />
                  {CATALOG_TYPES.has(s.service_type) ? (
                    <ServiceAction
                      icon="storefront-outline"
                      label={TEXTS.catalog}
                      onPress={() => navigation.navigate('JollyServiceCatalog', { serviceId: s.id, title: s.title })}
                      disabled={deleting}
                    />
                  ) : null}
                  <ServiceAction
                    icon="trash-outline"
                    label={TEXTS.delete}
                    color={theme.colors.error}
                    onPress={() => confirmDelete(s)}
                    disabled={deleting}
                  />
                </View>
              </View>
            );
          })
        )}

        {/* Prenotazioni servizi (inbox) */}
        <SectionTitle>{TEXTS.bookings}</SectionTitle>
        {inboxError ? (
          <Notice icon="cloud-offline-outline" tone="error">
            {inboxError}
          </Notice>
        ) : !inbox || inbox.bookings.length === 0 ? (
          <EmptyState icon="calendar-outline" text={TEXTS.noBookings} hint={TEXTS.noBookingsHint} />
        ) : (
          inbox.bookings.slice(0, 50).map((b) => {
            const status = b.payment_status === 'paid' ? genericStatusInfo('paid') : collabStatusInfo(b.status);
            const toManage = b.payment_status !== 'paid' && b.status === 'pending';
            const date = b.requested_start_date
              ? formatDateIt(b.requested_start_date)
              : formatDateIt(b.created_at.slice(0, 10));
            return (
              <TouchableOpacity
                key={`b-${b.id}`}
                style={[bookingStyles.card, { backgroundColor: p.card }]}
                onPress={() => openBooking(b)}
                activeOpacity={0.7}
              >
                <View style={bookingStyles.cardTopRow}>
                  <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={2}>
                    {b.service_label}
                  </Text>
                  {toManage ? <StatusPill label={TEXTS.toManage} tone="warning" /> : <StatusPill label={status.label} tone={status.tone} />}
                </View>
                <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
                  {b.customer_name} · {date}
                </Text>
                <View style={styles.rowBetween}>
                  <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
                    {b.amount != null ? formatEuro(b.amount) : ''}
                  </Text>
                  <Ionicons name="chevron-forward" size={18} color={p.secondary} />
                </View>
              </TouchableOpacity>
            );
          })
        )}

        {/* Collaborazioni */}
        {inbox ? (
          <>
            <SectionTitle>{TEXTS.collaborations}</SectionTitle>
            {inbox.collaborations.length === 0 ? (
              <EmptyState icon="people-outline" text={TEXTS.noCollaborations} />
            ) : (
              inbox.collaborations.slice(0, 50).map((c) => {
                const status = collabStatusInfo(c.status);
                const direction = c.direction ? DIRECTION_LABELS[c.direction] : null;
                return (
                  <TouchableOpacity
                    key={`c-${c.id}`}
                    style={[bookingStyles.card, { backgroundColor: p.card }]}
                    onPress={() => navigation.navigate('CollabDetail', { collaborationId: c.id })}
                    activeOpacity={0.7}
                  >
                    <View style={bookingStyles.cardTopRow}>
                      <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={1}>
                        {c.counterpart_name}
                      </Text>
                      <StatusPill label={status.label} tone={status.tone} />
                    </View>
                    <View style={styles.rowBetween}>
                      <Text style={[bookingStyles.cardSubtitle, bookingStyles.flex1, { color: p.secondary }]} numberOfLines={2}>
                        {[direction, c.goal, formatDateIt(c.created_at.slice(0, 10))].filter(Boolean).join(' · ')}
                      </Text>
                      <Ionicons name="chevron-forward" size={18} color={p.secondary} />
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </>
        ) : null}

        {/* Richieste di servizio */}
        <SectionTitle>{TEXTS.requests}</SectionTitle>
        {requestsError ? (
          <Notice icon="cloud-offline-outline" tone="error">
            {requestsError}
          </Notice>
        ) : requests.length === 0 ? (
          <EmptyState icon="file-tray-outline" text={TEXTS.noRequests} hint={TEXTS.noRequestsHint} />
        ) : (
          requests.slice(0, 50).map((r) => {
            const status = genericStatusInfo(r.status);
            const hostName = r.host?.full_name || r.host?.username || 'Host';
            const serviceTitle = r.service_id ? serviceTitleById[r.service_id] : undefined;
            const hostId = r.host_id;
            return (
              <View key={r.id} style={[bookingStyles.card, { backgroundColor: p.card }]}>
                <View style={bookingStyles.cardTopRow}>
                  <Text style={[bookingStyles.cardTitle, bookingStyles.flex1, { color: p.text }]} numberOfLines={1}>
                    {serviceTitle || 'Servizio'}
                  </Text>
                  <StatusPill label={status.label} tone={status.tone} />
                </View>
                <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
                  {hostName}
                </Text>
                {r.description ? (
                  <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={3}>
                    {r.description}
                  </Text>
                ) : null}
                <Text style={[bookingStyles.cardMeta, { color: p.secondary }]}>
                  {[
                    r.requested_date ? `Data: ${formatDateIt(r.requested_date)}` : null,
                    r.created_at ? `Ricevuta il ${formatDateIt(r.created_at.slice(0, 10))}` : null,
                    r.price != null ? formatEuro(r.price) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {hostId ? (
                  <View style={bookingStyles.actionsRow}>
                    <Button
                      variant="outline"
                      size="sm"
                      style={bookingStyles.flex1}
                      onPress={() => navigation.navigate('Conversation', { recipientId: hostId, recipientName: hostName })}
                    >
                      {TEXTS.write}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      style={bookingStyles.flex1}
                      onPress={() => navigation.navigate('ViewUserProfile', { userId: hostId })}
                    >
                      {TEXTS.profile}
                    </Button>
                  </View>
                ) : null}
              </View>
            );
          })
        )}

        {/* Link tracciati */}
        <SectionTitle>{TEXTS.links}</SectionTitle>
        <TouchableOpacity
          style={[bookingStyles.card, bookingStyles.cardRow, { backgroundColor: p.card }]}
          onPress={() => navigation.navigate('JollyLinks')}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Ionicons name="link-outline" size={24} color={theme.colors.primary.blue} />
          <View style={bookingStyles.cardBody}>
            <Text style={[bookingStyles.cardTitle, { color: p.text }]}>{TEXTS.links}</Text>
            <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]}>{TEXTS.linksHint}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={p.secondary} />
        </TouchableOpacity>

        {/* Pagamenti */}
        <SectionTitle>Pagamenti</SectionTitle>
        <JollyPayoutsCard refreshKey={payoutsKey} />

        {/* Host nella tua zona */}
        {hosts ? (
          <>
            <SectionTitle>{TEXTS.hosts}</SectionTitle>
            <Text style={[styles.sectionHint, { color: p.secondary }]}>{TEXTS.hostsHint}</Text>
            {hosts.length === 0 ? (
              <EmptyState icon="location-outline" text={TEXTS.noHosts} />
            ) : (
              hosts.map((h) => (
                <TouchableOpacity
                  key={`${h.property_id}-${h.host_id}`}
                  style={[bookingStyles.card, bookingStyles.cardRow, { backgroundColor: p.card }]}
                  onPress={() => navigation.navigate('ViewUserProfile', { userId: h.host_id })}
                  activeOpacity={0.7}
                >
                  <View style={bookingStyles.flex1}>
                    <Text style={[bookingStyles.cardTitle, { color: p.text }]} numberOfLines={1}>
                      {h.property_name}
                    </Text>
                    <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
                      {[h.property_city, h.property_country].filter(Boolean).join(', ')} · ~{Math.round(h.distance_km)} km
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={p.secondary} />
                </TouchableOpacity>
              ))
            )}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  const p = useBookingPalette();
  return (
    <View style={[styles.stat, { backgroundColor: p.card }]}>
      <Text style={[styles.statValue, { color: p.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: p.secondary }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function ServiceAction({
  icon,
  label,
  onPress,
  color = theme.colors.primary.blue,
  disabled,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
}) {
  const p = useBookingPalette();
  return (
    <TouchableOpacity
      style={[styles.serviceAction, { borderColor: p.border, opacity: disabled ? 0.5 : 1 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={16} color={color} />
      <Text style={[styles.serviceActionText, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, marginBottom: theme.spacing.sm },
  stat: {
    flexGrow: 1,
    flexBasis: '30%',
    borderRadius: theme.borderRadius.xl,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.sm,
    alignItems: 'center',
  },
  statValue: { ...theme.typography.title2, fontWeight: '700' },
  statLabel: { ...theme.typography.caption1, marginTop: 2 },
  priceLine: { ...theme.typography.subheadline, fontWeight: '600', marginTop: 6 },
  serviceActions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs, marginTop: theme.spacing.md },
  serviceAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: theme.borderRadius.button,
    paddingVertical: 7,
    paddingHorizontal: theme.spacing.sm,
  },
  serviceActionText: { ...theme.typography.footnote, fontWeight: '600' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  sectionHint: { ...theme.typography.footnote, marginTop: -theme.spacing.sm, marginBottom: theme.spacing.md },
});
