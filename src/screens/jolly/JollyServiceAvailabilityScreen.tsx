/**
 * Disponibilità del servizio (ProfileStack 'JollyServiceAvailability', params { serviceId, packageId?, title? }).
 * Porting nativo di /services/[id]/manage del sito: calendario mensile per aprire/chiudere le date.
 *
 * - Dati: GET /api/jolly/services/[id] (titolo, tipo, pacchetti; solo il proprietario),
 *   GET /api/services/[id]/availability (date occupate: il sito ci unisce anche le chiuse, che qui
 *   vengono tolte) e GET /api/services/[id]/blocked-dates (chiusure con il pacchetto).
 * - Tocco su un giorno: POST /api/services/[id]/blocked-dates { date, blocked, packageId? }
 *   con aggiornamento ottimistico (ripristino + avviso se fallisce).
 * - Esperienze: chip dei pacchetti; "Tutto il servizio" chiude la data per ogni pacchetto.
 *   Una chiusura di tutto il servizio si riapre solo dalla vista "Tutto il servizio".
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '../../components/ui';
import { theme } from '../../theme';
import {
  JollyServicesService,
  jollyErrorMessage,
  type BlockedDateEntry,
  type ExperiencePackage,
} from '../../services/jollyServices.service';
import type { ProfileScreenProps } from '../../types/navigation';
import { EmptyState, Notice, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';
import { ACCENT, Chip } from './components/jollyFormUi';

const MONTHS = [
  'Gennaio',
  'Febbraio',
  'Marzo',
  'Aprile',
  'Maggio',
  'Giugno',
  'Luglio',
  'Agosto',
  'Settembre',
  'Ottobre',
  'Novembre',
  'Dicembre',
];
const WEEKDAYS = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
const MAX_MONTHS_AHEAD = 24;

const TEXTS = {
  title: 'Disponibilità',
  intro: 'Tocca un giorno per chiuderlo o riaprirlo alle prenotazioni.',
  wholeService: 'Tutto il servizio',
  legendOpen: 'Libero',
  legendClosed: 'Chiuso',
  legendClosedAll: 'Chiuso per tutto il servizio',
  legendBooked: 'Prenotato',
  inactive: 'Il servizio è disattivato: non è prenotabile finché non lo riattivi dalla modifica del servizio.',
  loadError: 'Impossibile caricare la disponibilità.',
  retry: 'Riprova',
};

const RED = theme.colors.error;
const ORANGE = theme.colors.warning;

function toKey(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function todayKey(): string {
  const now = new Date();
  return toKey(now.getFullYear(), now.getMonth(), now.getDate());
}

type CellState = 'past' | 'open' | 'closed' | 'closedAll' | 'booked';

export default function JollyServiceAvailabilityScreen({ navigation, route }: ProfileScreenProps<'JollyServiceAvailability'>) {
  const p = useBookingPalette();
  const { serviceId } = route.params;

  const [serviceTitle, setServiceTitle] = useState(route.params.title || '');
  const [isActive, setIsActive] = useState(true);
  const [packages, setPackages] = useState<ExperiencePackage[]>([]);
  const [packageId, setPackageId] = useState<string | null>(route.params.packageId || null);
  const [entries, setEntries] = useState<BlockedDateEntry[]>([]);
  const [bookedRaw, setBookedRaw] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const today = todayKey();

  const load = useCallback(async () => {
    try {
      const [detail, booked, blocked] = await Promise.all([
        JollyServicesService.getService(serviceId),
        JollyServicesService.getAvailability(serviceId),
        JollyServicesService.getBlockedDates(serviceId),
      ]);
      setServiceTitle((prev) => prev || detail.service.title);
      setIsActive(detail.service.is_active);
      const pkgs = detail.service.service_type === 'experiences' ? detail.packages.filter((x) => !!x.id) : [];
      setPackages(pkgs);
      setPackageId((prev) => (prev && pkgs.some((x) => x.id === prev) ? prev : null));
      // Le date "occupate" del sito (GET /api/services/[id]/availability) includono le chiuse:
      // si tolgono qui, una volta, con le chiuse lette nello STESSO caricamento. Così riaprire una
      // data chiusa non la fa diventare "Prenotato" (le chiuse cambiano, le prenotazioni no).
      const blockedAtLoad = new Set(blocked.map((e) => e.date));
      setBookedRaw(booked.filter((d) => !blockedAtLoad.has(d)));
      setEntries(blocked);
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

  const { serviceWide, packageBlocked, booked } = useMemo(() => {
    return {
      serviceWide: new Set(entries.filter((e) => !e.package_id).map((e) => e.date)),
      packageBlocked: new Set(entries.filter((e) => packageId && e.package_id === packageId).map((e) => e.date)),
      // Solo prenotazioni approvate: le chiuse sono già state tolte in load(), non dalle `entries`
      // modificate dopo (altrimenti una data riaperta risulterebbe prenotata)
      booked: new Set(bookedRaw),
    };
  }, [entries, bookedRaw, packageId]);

  const cellState = (key: string): CellState => {
    if (key < today) return 'past';
    if (booked.has(key)) return 'booked';
    if (serviceWide.has(key)) return packageId ? 'closedAll' : 'closed';
    if (packageId && packageBlocked.has(key)) return 'closed';
    return 'open';
  };

  const cells = useMemo(() => {
    const first = new Date(year, month, 1);
    const startPad = (first.getDay() + 6) % 7; // lunedì = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const out: ({ key: string; day: number } | null)[] = [];
    for (let i = 0; i < startPad; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) out.push({ key: toKey(year, month, d), day: d });
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [year, month]);

  const monthIndex = year * 12 + month;
  const currentIndex = now.getFullYear() * 12 + now.getMonth();
  const canPrev = monthIndex > currentIndex;
  const canNext = monthIndex < currentIndex + MAX_MONTHS_AHEAD;

  const shiftMonth = (dir: -1 | 1) => {
    const idx = monthIndex + dir;
    setYear(Math.floor(idx / 12));
    setMonth(idx % 12);
  };

  const toggle = async (key: string) => {
    const state = cellState(key);
    if (state === 'past' || pending.has(key)) return;
    if (state === 'booked') {
      Alert.alert('Data prenotata', 'Per questa data c\'è già una prenotazione approvata.');
      return;
    }
    if (state === 'closedAll') {
      Alert.alert(
        'Chiuso per tutto il servizio',
        'Questa data è chiusa per tutto il servizio. Per riaprirla seleziona "Tutto il servizio".'
      );
      return;
    }
    const closing = state === 'open';
    const pkg = packageId;
    const previous = entries;
    // Aggiornamento ottimistico
    setEntries((prev) =>
      closing
        ? [...prev, { date: key, package_id: pkg }]
        : prev.filter((e) => !(e.date === key && (e.package_id || null) === (pkg || null)))
    );
    setPending((prev) => new Set(prev).add(key));
    try {
      await JollyServicesService.setBlockedDate(serviceId, key, closing, pkg);
    } catch (err) {
      setEntries(previous);
      Alert.alert('Errore', jollyErrorMessage(err, 'Impossibile aggiornare la data. Riprova.'));
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const header = <ScreenHeader title={serviceTitle || TEXTS.title} onBack={() => navigation.goBack()} />;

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

  if (error && entries.length === 0 && bookedRaw.length === 0) {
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

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      {header}
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ACCENT} />}
      >
        {error ? (
          <Notice icon="cloud-offline-outline" tone="error">
            {error}
          </Notice>
        ) : null}
        {!isActive ? (
          <Notice icon="eye-off-outline" tone="warning">
            {TEXTS.inactive}
          </Notice>
        ) : null}

        {packages.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pkgRow}>
            <Chip label={TEXTS.wholeService} selected={!packageId} onPress={() => setPackageId(null)} />
            {packages.map((pkg) => (
              <Chip
                key={pkg.id as string}
                label={pkg.title || 'Pacchetto'}
                selected={packageId === pkg.id}
                onPress={() => setPackageId(pkg.id)}
              />
            ))}
          </ScrollView>
        ) : null}

        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <Text style={[styles.intro, { color: p.secondary }]}>{TEXTS.intro}</Text>

          <View style={styles.monthRow}>
            <TouchableOpacity
              onPress={() => shiftMonth(-1)}
              disabled={!canPrev}
              style={[styles.monthBtn, { opacity: canPrev ? 1 : 0.3 }]}
              accessibilityLabel="Mese precedente"
            >
              <Ionicons name="chevron-back" size={22} color={p.text} />
            </TouchableOpacity>
            <Text style={[styles.monthTitle, { color: p.text }]}>
              {MONTHS[month]} {year}
            </Text>
            <TouchableOpacity
              onPress={() => shiftMonth(1)}
              disabled={!canNext}
              style={[styles.monthBtn, { opacity: canNext ? 1 : 0.3 }]}
              accessibilityLabel="Mese successivo"
            >
              <Ionicons name="chevron-forward" size={22} color={p.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.grid}>
            {WEEKDAYS.map((d, i) => (
              <View key={`w-${i}`} style={styles.cell}>
                <Text style={[styles.weekday, { color: p.secondary }]}>{d}</Text>
              </View>
            ))}
            {cells.map((cell, idx) => {
              if (!cell) return <View key={`e-${idx}`} style={styles.cell} />;
              const state = cellState(cell.key);
              const busy = pending.has(cell.key);
              const bg =
                state === 'booked'
                  ? `${ORANGE}33`
                  : state === 'closed'
                    ? `${RED}26`
                    : state === 'closedAll'
                      ? `${RED}14`
                      : 'transparent';
              const color =
                state === 'past' ? p.secondary : state === 'booked' ? ORANGE : state === 'open' ? p.text : RED;
              return (
                <View key={cell.key} style={styles.cell}>
                  <TouchableOpacity
                    style={[
                      styles.day,
                      { backgroundColor: bg, borderColor: cell.key === today ? ACCENT : 'transparent' },
                      state === 'past' && styles.dayPast,
                    ]}
                    onPress={() => void toggle(cell.key)}
                    disabled={state === 'past' || busy}
                    accessibilityRole="button"
                    accessibilityLabel={`${cell.day} ${MONTHS[month]}: ${
                      state === 'booked'
                        ? TEXTS.legendBooked
                        : state === 'closed'
                          ? TEXTS.legendClosed
                          : state === 'closedAll'
                            ? TEXTS.legendClosedAll
                            : TEXTS.legendOpen
                    }`}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={ACCENT} />
                    ) : (
                      <Text
                        style={[
                          styles.dayText,
                          { color },
                          (state === 'closed' || state === 'closedAll') && styles.dayStrike,
                        ]}
                      >
                        {cell.day}
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>

          <View style={styles.legend}>
            <LegendItem color={p.border} label={TEXTS.legendOpen} />
            <LegendItem color={`${RED}55`} label={TEXTS.legendClosed} />
            {packageId ? <LegendItem color={`${RED}26`} label={TEXTS.legendClosedAll} /> : null}
            <LegendItem color={`${ORANGE}66`} label={TEXTS.legendBooked} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  const p = useBookingPalette();
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={[styles.legendText, { color: p.secondary }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pkgRow: { gap: theme.spacing.xs, paddingBottom: theme.spacing.md },
  intro: { ...theme.typography.footnote, marginBottom: theme.spacing.md },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: theme.spacing.sm },
  monthBtn: { padding: 6 },
  monthTitle: { ...theme.typography.headline },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', aspectRatio: 1, padding: 2 },
  weekday: { ...theme.typography.caption1, fontWeight: '600', textAlign: 'center', marginTop: 8 },
  day: {
    flex: 1,
    borderRadius: theme.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  dayPast: { opacity: 0.35 },
  dayText: { ...theme.typography.subheadline, fontWeight: '600' },
  dayStrike: { textDecorationLine: 'line-through' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md, marginTop: theme.spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 12, height: 12, borderRadius: 3 },
  legendText: { ...theme.typography.caption1 },
});
