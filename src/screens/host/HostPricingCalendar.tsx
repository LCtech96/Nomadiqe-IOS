/**
 * Calendario e prezzi per data della struttura (sezione di HostStructureScreen).
 *
 * Porting ridotto del calendario host del sito (components/host-airbnb-calendar.tsx):
 * - vista mensile dei prossimi 6 mesi con stato e prezzo di ogni notte
 *   (GET /api/properties/daily-pricing, vedi PropertiesService.getDailyPricing)
 * - selezione di più date → apri / chiudi oppure prezzo per notte in euro (→ price_cents)
 *   salvati con POST /api/properties/daily-pricing (solo proprietario, il server scrive con il
 *   client admin). L'app non scrive MAI direttamente su property_daily_pricing.
 * - notti con prenotazioni (pending / confirmed / completed) e date passate non modificabili
 * - link del feed iCal (/api/calendar/ical/<id>.ics) da importare su Airbnb / Booking.com
 * Se il salvataggio non è ancora attivo sul sito (503 not_enabled) il calendario resta in sola
 * lettura con un messaggio breve.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Share,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  startOfMonth,
} from 'date-fns';
import { it as localeIt } from 'date-fns/locale';

import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { isApiError } from '../../services/api';
import {
  DAILY_PRICING_NOT_ENABLED,
  PropertiesService,
  type PropertyDailyPricingDay,
  type PropertyDailyPricingEntry,
} from '../../services/properties.service';

/** Mesi mostrati: corrente + 5 successivi */
const MONTHS_AHEAD = 6;
/** Prezzo massimo per notte accettato dall'app (euro) */
const MAX_PRICE_EUR = 100000;
const WEEK_DAYS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

type SavingKind = 'status' | 'price' | null;

export interface HostPricingCalendarProps {
  propertyId: string;
  /** Prezzo base per notte in euro (properties.price_per_night): usato per le date senza override */
  basePricePerNight: number;
}

function isoDate(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}

function formatEuro(value: number): string {
  return Number.isInteger(value) ? `€${value}` : `€${value.toFixed(2).replace('.', ',')}`;
}

/** "120" / "89,50" → centesimi; null se non valido */
function parseEuroToCents(input: string): number | null {
  const raw = input.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_PRICE_EUR) return null;
  return Math.round(value * 100);
}

function errorMessage(e: unknown, fallback: string): string {
  const msg = (e as { message?: unknown })?.message;
  return typeof msg === 'string' && msg.trim() ? msg.trim() : fallback;
}

export function HostPricingCalendar({ propertyId, basePricePerNight }: HostPricingCalendarProps) {
  const { isDark } = useTheme();
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';
  const inputBg = isDark ? 'rgba(255,255,255,0.1)' : '#fff';
  const blue = theme.colors.primary.blue;

  const basePriceCents = Math.round((Number(basePricePerNight) || 0) * 100);

  // Intervallo fisso: dal primo giorno del mese corrente alla fine del 6° mese
  const today = isoDate(new Date());
  const firstMonth = useMemo(() => startOfMonth(new Date(`${today}T12:00:00`)), [today]);
  const rangeFrom = isoDate(firstMonth);
  const rangeTo = isoDate(endOfMonth(addMonths(firstMonth, MONTHS_AHEAD - 1)));

  const [monthOffset, setMonthOffset] = useState(0);
  const [days, setDays] = useState<Record<string, PropertyDailyPricingDay>>({});
  const [booked, setBooked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [priceInput, setPriceInput] = useState('');
  const [saving, setSaving] = useState<SavingKind>(null);
  const [readOnlyMessage, setReadOnlyMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [items, nights] = await Promise.all([
        PropertiesService.getDailyPricing(propertyId, rangeFrom, rangeTo),
        PropertiesService.getBookedNights(propertyId, rangeFrom, rangeTo),
      ]);
      const map: Record<string, PropertyDailyPricingDay> = {};
      for (const item of items) map[item.date] = item;
      setDays(map);
      setBooked(nights);
    } catch (e) {
      console.warn('[host-calendar] calendario non caricato:', (e as Error)?.message);
      setLoadError('Impossibile caricare il calendario.');
    } finally {
      setLoading(false);
    }
  }, [propertyId, rangeFrom, rangeTo]);

  // Cambio struttura: si ricarica e si azzera la selezione
  useEffect(() => {
    setSelected([]);
    setNotice(null);
    setMonthOffset(0);
    load();
  }, [load]);

  // Messaggio di conferma temporaneo
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  const priceCentsFor = (date: string): number | null => days[date]?.price_cents ?? null;
  const statusFor = (date: string) => days[date]?.status ?? 'available';
  /** Stato da reinviare quando cambia solo il prezzo (la route accetta solo available / closed) */
  const statusForSave = (date: string): PropertyDailyPricingEntry['status'] =>
    statusFor(date) === 'closed' ? 'closed' : 'available';

  // Prezzo proposto nel campo: quello comune alle date selezionate, altrimenti il base
  useEffect(() => {
    if (selected.length === 0) {
      setPriceInput('');
      return;
    }
    const prices = selected.map((d) => priceCentsFor(d) ?? basePriceCents);
    const first = prices[0];
    const common = prices.every((p) => p === first) ? first : basePriceCents;
    setPriceInput(common > 0 ? String(common / 100).replace('.', ',') : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, basePriceCents]);

  const month = addMonths(firstMonth, monthOffset);
  const monthDays = eachDayOfInterval({ start: startOfMonth(month), end: endOfMonth(month) });
  const padStart = (startOfMonth(month).getDay() + 6) % 7;
  const cells: Array<Date | null> = [...Array(padStart).fill(null), ...monthDays];
  while (cells.length % 7 !== 0) cells.push(null);
  const monthLabel = format(month, 'LLLL yyyy', { locale: localeIt });

  const editable = !readOnlyMessage && saving === null;

  const toggleDate = (date: string) => {
    if (date < today || booked.has(date) || !editable) return;
    setSelected((prev) => (prev.includes(date) ? prev.filter((d) => d !== date) : [...prev, date].sort()));
  };

  const applySaved = (entries: PropertyDailyPricingEntry[]) => {
    setDays((prev) => {
      const next = { ...prev };
      for (const e of entries) next[e.date] = { date: e.date, status: e.status, price_cents: e.price_cents };
      return next;
    });
  };

  const handleSaveError = (e: unknown) => {
    if (isApiError(e) && e.code === DAILY_PRICING_NOT_ENABLED) {
      setReadOnlyMessage(e.message);
      setSelected([]);
      return;
    }
    let message = errorMessage(e, 'Impossibile salvare le modifiche.');
    if (isApiError(e) && e.status === 0) message = 'Connessione assente: riprova.';
    else if (isApiError(e) && (e.status === 401 || e.status === 403)) {
      message = errorMessage(e, 'Non hai i permessi per modificare questa struttura.');
    }
    Alert.alert('Errore', message);
  };

  const save = async (entries: PropertyDailyPricingEntry[], kind: Exclude<SavingKind, null>, done: string) => {
    setSaving(kind);
    try {
      await PropertiesService.saveDailyPricing(propertyId, entries);
      applySaved(entries);
      setSelected([]);
      setNotice(done);
    } catch (e) {
      handleSaveError(e);
    } finally {
      setSaving(null);
    }
  };

  const selectionAll = (status: 'available' | 'closed') =>
    selected.length > 0 && selected.every((d) => statusFor(d) === status);

  const handleSetStatus = (status: 'available' | 'closed') => {
    if (selected.length === 0 || selectionAll(status)) return;
    const entries = selected.map((date) => ({ date, status, price_cents: priceCentsFor(date) }));
    save(entries, 'status', status === 'closed' ? 'Date chiuse.' : 'Date aperte.');
  };

  /** Le date riservate KOL&BED, salvando il prezzo, tornano aperte agli ospiti (come sul sito) */
  const confirmKolbedReopen = (onConfirm: () => void) => {
    if (!selected.some((d) => statusFor(d) === 'kolbed')) {
      onConfirm();
      return;
    }
    Alert.alert(
      'Date riservate KOL&BED',
      'Alcune date selezionate sono riservate a KOL&BED: salvando il prezzo verranno riaperte anche agli ospiti.',
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Continua', onPress: onConfirm },
      ]
    );
  };

  const handleSavePrice = () => {
    if (selected.length === 0) return;
    const cents = parseEuroToCents(priceInput);
    if (cents === null) {
      Alert.alert('Prezzo non valido', `Inserisci un prezzo per notte in euro (es. 120 o 89,50), massimo €${MAX_PRICE_EUR}.`);
      return;
    }
    // Uguale al prezzo base → nessun override (come il sito)
    const priceCents = basePriceCents > 0 && cents === basePriceCents ? null : cents;
    confirmKolbedReopen(() => {
      const entries = selected.map((date) => ({ date, status: statusForSave(date), price_cents: priceCents }));
      save(entries, 'price', selected.length > 1 ? `Prezzo salvato per ${selected.length} date.` : 'Prezzo salvato.');
    });
  };

  const handleResetPrice = () => {
    if (selected.length === 0) return;
    if (selected.every((d) => priceCentsFor(d) === null)) {
      setSelected([]);
      setNotice('Le date selezionate usano già il prezzo base.');
      return;
    }
    confirmKolbedReopen(() => {
      const entries = selected.map((date) => ({ date, status: statusForSave(date), price_cents: null }));
      save(entries, 'price', 'Ripristinato il prezzo base.');
    });
  };

  const icalUrl = PropertiesService.icalExportUrl(propertyId);

  const copyIcal = async () => {
    try {
      await Clipboard.setStringAsync(icalUrl);
      setNotice('Link iCal copiato.');
    } catch {
      Alert.alert('Errore', 'Impossibile copiare il link.');
    }
  };

  const shareIcal = () => {
    Share.share({ message: icalUrl, url: icalUrl }).catch(() => undefined);
  };

  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: textColor }]}>Calendario e prezzi</Text>
      <Text style={[styles.hint, { color: secondary }]}>
        Tocca le date per selezionarle, poi imposta il prezzo per notte oppure aprile o chiudile.
        Le notti già prenotate non si possono modificare.
      </Text>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        {/* Mese */}
        <View style={styles.monthRow}>
          <TouchableOpacity
            onPress={() => setMonthOffset((m) => Math.max(0, m - 1))}
            disabled={monthOffset === 0}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Mese precedente"
          >
            <Ionicons name="chevron-back" size={22} color={monthOffset === 0 ? 'rgba(128,128,128,0.4)' : textColor} />
          </TouchableOpacity>
          <Text style={[styles.monthLabel, { color: textColor }]}>
            {monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1)}
          </Text>
          <TouchableOpacity
            onPress={() => setMonthOffset((m) => Math.min(MONTHS_AHEAD - 1, m + 1))}
            disabled={monthOffset === MONTHS_AHEAD - 1}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Mese successivo"
          >
            <Ionicons
              name="chevron-forward"
              size={22}
              color={monthOffset === MONTHS_AHEAD - 1 ? 'rgba(128,128,128,0.4)' : textColor}
            />
          </TouchableOpacity>
        </View>

        <View style={styles.weekRow}>
          {WEEK_DAYS.map((d) => (
            <Text key={d} style={[styles.weekDay, { color: secondary }]}>
              {d}
            </Text>
          ))}
        </View>

        {loading ? (
          <ActivityIndicator style={styles.loader} color={blue} />
        ) : loadError ? (
          <View style={styles.errorBox}>
            <Text style={[styles.hint, { color: secondary }]}>{loadError}</Text>
            <TouchableOpacity onPress={load} style={styles.retryBtn}>
              <Text style={[styles.linkText, { color: blue }]}>Riprova</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.grid}>
            {cells.map((day, i) => {
              if (!day) return <View key={`pad-${i}`} style={styles.cell} />;
              const date = isoDate(day);
              const past = date < today;
              const isBooked = booked.has(date);
              const status = statusFor(date);
              const override = priceCentsFor(date);
              const isSelected = selected.includes(date);
              const priceCents = override ?? (basePriceCents > 0 ? basePriceCents : null);
              const showOverride = override !== null && !isBooked && status === 'available';

              let cellBg = 'transparent';
              if (isSelected) cellBg = blue;
              else if (isBooked) cellBg = 'rgba(79,70,229,0.16)';
              else if (status === 'closed') cellBg = 'rgba(120,120,128,0.22)';
              else if (status === 'kolbed') cellBg = 'rgba(147,51,234,0.16)';

              const dayColor = isSelected ? '#fff' : textColor;
              let sub = '';
              if (isBooked) sub = 'Prenot.';
              else if (status === 'closed') sub = 'Chiusa';
              else if (priceCents) sub = formatEuro(priceCents / 100);
              if (!isBooked && status === 'kolbed') sub = 'KOL';

              return (
                <TouchableOpacity
                  key={date}
                  style={styles.cell}
                  onPress={() => toggleDate(date)}
                  disabled={past || isBooked || !editable}
                  activeOpacity={0.7}
                  accessibilityLabel={`${format(day, 'd MMMM', { locale: localeIt })}${sub ? `, ${sub}` : ''}`}
                >
                  <View
                    style={[
                      styles.cellInner,
                      { backgroundColor: cellBg },
                      date === today && !isSelected && { borderColor: blue, borderWidth: 1 },
                      past && styles.cellPast,
                    ]}
                  >
                    <Text
                      style={[
                        styles.cellDay,
                        { color: dayColor },
                        status === 'closed' && !isBooked && styles.cellDayClosed,
                      ]}
                    >
                      {day.getDate()}
                    </Text>
                    {!!sub && (
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.cellSub,
                          { color: isSelected ? '#fff' : showOverride ? blue : secondary },
                          showOverride && styles.cellSubOverride,
                        ]}
                      >
                        {sub}
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Legenda */}
        <View style={styles.legend}>
          <LegendItem color="rgba(120,120,128,0.22)" label="Chiusa" textColor={secondary} />
          <LegendItem color="rgba(79,70,229,0.16)" label="Prenotata" textColor={secondary} />
          <LegendItem color="rgba(147,51,234,0.16)" label="Solo KOL&BED" textColor={secondary} />
          <Text style={[styles.legendText, { color: blue, fontWeight: '700' }]}>€ prezzo personalizzato</Text>
        </View>
      </View>

      {readOnlyMessage && (
        <View style={[styles.infoBox, { backgroundColor: cardBg }]}>
          <Ionicons name="information-circle-outline" size={18} color={secondary} />
          <Text style={[styles.infoText, { color: secondary }]}>{readOnlyMessage}</Text>
        </View>
      )}

      {!!notice && (
        <Text style={[styles.notice, { color: theme.colors.success }]}>{notice}</Text>
      )}

      {/* Azioni sulle date selezionate */}
      {selected.length > 0 && (
        <View style={[styles.card, styles.actions, { backgroundColor: cardBg }]}>
          <View style={styles.actionsHeader}>
            <Text style={[styles.actionsTitle, { color: textColor }]}>
              {selected.length === 1
                ? format(new Date(`${selected[0]}T12:00:00`), 'd MMMM yyyy', { locale: localeIt })
                : `${selected.length} date selezionate`}
            </Text>
            <TouchableOpacity onPress={() => setSelected([])} disabled={saving !== null}>
              <Text style={[styles.linkText, { color: secondary }]}>Deseleziona</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.statusRow}>
            <TouchableOpacity
              style={[styles.statusBtn, { borderColor: theme.colors.success }, selectionAll('available') && styles.btnDisabled]}
              onPress={() => handleSetStatus('available')}
              disabled={saving !== null || selectionAll('available')}
            >
              {saving === 'status' ? (
                <ActivityIndicator size="small" color={theme.colors.success} />
              ) : (
                <>
                  <Ionicons name="lock-open-outline" size={18} color={theme.colors.success} />
                  <Text style={[styles.statusBtnText, { color: theme.colors.success }]}>Apri</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.statusBtn, { borderColor: theme.colors.error }, selectionAll('closed') && styles.btnDisabled]}
              onPress={() => handleSetStatus('closed')}
              disabled={saving !== null || selectionAll('closed')}
            >
              {saving === 'status' ? (
                <ActivityIndicator size="small" color={theme.colors.error} />
              ) : (
                <>
                  <Ionicons name="lock-closed-outline" size={18} color={theme.colors.error} />
                  <Text style={[styles.statusBtnText, { color: theme.colors.error }]}>Chiudi</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <Text style={[styles.priceLabel, { color: secondary }]}>Prezzo per notte (€)</Text>
          <View style={styles.priceRow}>
            <TextInput
              value={priceInput}
              onChangeText={(v) => setPriceInput(v.replace(/[^0-9.,]/g, '').slice(0, 9))}
              keyboardType="decimal-pad"
              placeholder={basePriceCents > 0 ? String(basePriceCents / 100).replace('.', ',') : 'es. 120'}
              placeholderTextColor="rgba(128,128,128,0.7)"
              style={[styles.priceInput, { color: textColor, backgroundColor: inputBg }]}
              editable={saving === null}
              returnKeyType="done"
              onSubmitEditing={handleSavePrice}
            />
            <TouchableOpacity
              style={[styles.savePriceBtn, { backgroundColor: blue }, saving !== null && styles.btnDisabled]}
              onPress={handleSavePrice}
              disabled={saving !== null}
            >
              {saving === 'price' ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.savePriceText}>Salva prezzo</Text>
              )}
            </TouchableOpacity>
          </View>
          <TouchableOpacity onPress={handleResetPrice} disabled={saving !== null} style={styles.resetBtn}>
            <Text style={[styles.linkText, { color: blue }]}>
              Usa il prezzo base{basePriceCents > 0 ? ` (${formatEuro(basePriceCents / 100)})` : ''}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Export iCal per Airbnb / Booking.com */}
      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.icalTitle, { color: textColor }]}>Esporta calendario (iCal)</Text>
        <Text style={[styles.hint, { color: secondary }]}>
          Importa questo link su Airbnb o Booking.com: le date chiuse risulteranno non disponibili.
        </Text>
        <Text selectable numberOfLines={2} style={[styles.icalUrl, { color: textColor }]}>
          {icalUrl}
        </Text>
        <View style={styles.icalActions}>
          <TouchableOpacity style={styles.icalBtn} onPress={copyIcal}>
            <Ionicons name="copy-outline" size={18} color={blue} />
            <Text style={[styles.linkText, { color: blue }]}>Copia link</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.icalBtn} onPress={shareIcal}>
            <Ionicons name="share-outline" size={18} color={blue} />
            <Text style={[styles.linkText, { color: blue }]}>Condividi</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function LegendItem({ color, label, textColor }: { color: string; label: string; textColor: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendSwatch, { backgroundColor: color }]} />
      <Text style={[styles.legendText, { color: textColor }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: theme.spacing['2xl'] },
  sectionTitle: { ...theme.typography.headline, fontWeight: '600', marginBottom: 4 },
  hint: { ...theme.typography.caption1, marginBottom: theme.spacing.sm },
  card: { borderRadius: 12, padding: theme.spacing.md, marginTop: theme.spacing.sm },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  monthLabel: { ...theme.typography.headline, fontWeight: '600' },
  weekRow: { flexDirection: 'row', marginBottom: 4 },
  weekDay: { width: '14.2857%', textAlign: 'center', ...theme.typography.caption2, fontWeight: '600' },
  loader: { marginVertical: 40 },
  errorBox: { alignItems: 'center', paddingVertical: 24 },
  retryBtn: { paddingVertical: 6, paddingHorizontal: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', aspectRatio: 0.82, padding: 2 },
  cellInner: { flex: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 1 },
  cellPast: { opacity: 0.35 },
  cellDay: { fontSize: 14, fontWeight: '600' },
  cellDayClosed: { textDecorationLine: 'line-through' },
  cellSub: { fontSize: 9, marginTop: 1 },
  cellSubOverride: { fontWeight: '700' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendSwatch: { width: 12, height: 12, borderRadius: 3 },
  legendText: { ...theme.typography.caption2 },
  infoBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, borderRadius: 10, padding: 10, marginTop: theme.spacing.sm },
  infoText: { ...theme.typography.caption1, flex: 1 },
  notice: { ...theme.typography.caption1, fontWeight: '600', marginTop: theme.spacing.sm },
  actions: { gap: 4 },
  actionsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  actionsTitle: { ...theme.typography.subheadline, fontWeight: '600', flex: 1 },
  statusRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  statusBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    minHeight: 42,
  },
  statusBtnText: { ...theme.typography.subheadline, fontWeight: '600' },
  btnDisabled: { opacity: 0.45 },
  priceLabel: { ...theme.typography.caption1, marginBottom: 6 },
  priceRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  priceInput: {
    flex: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...theme.typography.body,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.3)',
  },
  savePriceBtn: { borderRadius: 10, paddingVertical: 12, paddingHorizontal: 16, minWidth: 120, alignItems: 'center' },
  savePriceText: { color: '#fff', ...theme.typography.subheadline, fontWeight: '600' },
  resetBtn: { paddingVertical: 8, alignSelf: 'flex-start' },
  linkText: { ...theme.typography.subheadline, fontWeight: '600' },
  icalTitle: { ...theme.typography.subheadline, fontWeight: '600', marginBottom: 4 },
  icalUrl: { ...theme.typography.caption1, marginBottom: 8 },
  icalActions: { flexDirection: 'row', gap: 20 },
  icalBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
});

export default HostPricingCalendar;
