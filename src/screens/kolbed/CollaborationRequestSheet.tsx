/**
 * Modale: invio richiesta collaborazione con note opzionali.
 * Creator → host: calendario struttura + date richieste.
 *
 * Fase 1 (backend di produzione): le richieste passano dalle API del sito (niente insert dal client):
 * - host → creator/jolly: POST /api/collaborations/request (struttura obbligatoria se l'host
 *   ne ha più di una attiva → scelta nel modale)
 * - creator → host: POST /api/kol-bed/creator-request (la RLS non consente al creator l'insert).
 *   L'API non ha campi per struttura / voli: finiscono nel messaggio insieme alle note.
 * - Stesso modulo del sito (dialog creator → host di app/kol-bed/page.tsx): nessuna selezione di
 *   "Esperienze Jolly dell'host", perché il sito non ha né il campo né un'API che elenchi i Jolly
 *   collaboratori di un host. Dopo l'invio la richiesta compare in "Le mie collaborazioni" (Dashboard).
 *
 * Programma ricavi (P11 PR-2):
 * - creator → host: PaymentPreviewNotice (P5, SPEC §6.6 step 1) sopra il pulsante di invio, con le
 *   date scelte (solo se consecutive; altrimenti l'avviso per unità di notti). Non mostra nulla
 *   finché quota e cauzione non si applicano.
 * - Date inviate come sul sito: requestedEndDate = giorno di partenza (ultima notte + 1), così
 *   end − start = notti scelte (nightsBetween del server e del sito); requestedNights = notti scelte.
 * - Conferma dopo l'invio (SPEC §10 n. 29): "Richiesta inviata" + "L'host ha 10 giorni per
 *   rispondere", con "Vedi" → ProfileTab › CollabList.
 * - Richiesta già aperta: il server risponde 409 { code: 'conflict' } (prima 400): stesso esito
 *   di prima (avviso e profilo tolto dal mazzo).
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Switch,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import {
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  format,
  addDays,
  addMonths,
  subMonths,
  isSameMonth,
  parseISO,
  startOfDay,
} from 'date-fns';
import { it as localeIt, enUS as localeEn } from 'date-fns/locale';

import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { useRevenueT } from '../../i18n/revenue';
import { PaymentPreviewNotice } from '../../components/collaborations/PaymentPreviewNotice';
import { theme } from '../../theme';
import { CollaborationService, type CollaborationPropertyOption } from '../../services/collaboration.service';
import { isApiError } from '../../services/api';
import {
  PropertiesService,
  type AvailabilityStatus,
} from '../../services/properties.service';
import type { UserProfile } from '../../types';
import type { MainTabParamList } from '../../types/navigation';

export interface CollaborationRequestSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Profilo verso cui si richiede la collaborazione */
  target: UserProfile | null;
  /** Chi invia: host (verso creator/jolly) o creator (verso host) */
  initiatedBy: 'host' | 'creator';
  currentUserId: string;
  onSuccess: () => void;
}

const VALID_STATUSES: AvailabilityStatus[] = ['available', 'occupied', 'closed', 'collab_available'];
function normalizeStatus(s: string | undefined): AvailabilityStatus {
  return (s && VALID_STATUSES.includes(s as AvailabilityStatus) ? s : 'available') as AvailabilityStatus;
}

/** true se le date ISO (ordinate) sono giorni consecutivi */
function isContiguousRange(sortedDates: string[]): boolean {
  for (let i = 1; i < sortedDates.length; i++) {
    const prev = new Date(`${sortedDates[i - 1]}T00:00:00Z`).getTime();
    const cur = new Date(`${sortedDates[i]}T00:00:00Z`).getTime();
    if (cur - prev !== 24 * 60 * 60 * 1000) return false;
  }
  return true;
}

/** Attesa tra la chiusura del foglio e l'avviso "Richiesta inviata". */
const SENT_ALERT_DELAY_MS = 450;

/** Giorno di partenza (check-out) dopo l'ultima notte "yyyy-MM-dd". */
function checkoutAfter(lastNight: string): string {
  return format(addDays(parseISO(lastNight), 1), 'yyyy-MM-dd');
}

/**
 * Duplicato segnalato dalle API del sito: 409 { code: 'conflict' } ("Hai già una richiesta aperta
 * con questo host") oppure, per i server precedenti, 400 "Hai già richiesto/inviato…".
 * Mai il 409 dispute_open (contestazione aperta): quello resta un errore.
 */
function isDuplicateRequestError(err: unknown): boolean {
  if (!isApiError(err)) return false;
  if (err.status === 409) return err.code === 'conflict' || (!err.code && /già|already/i.test(err.message));
  return err.status === 400 && /già|already/i.test(err.message);
}

function propertyLabel(p: CollaborationPropertyOption): string {
  return p.title || p.name || '—';
}

export function CollaborationRequestSheet({
  visible,
  onClose,
  target,
  initiatedBy,
  currentUserId,
  onSuccess,
}: CollaborationRequestSheetProps) {
  const { isDark } = useTheme();
  const { t, locale } = useI18n();
  const rt = useRevenueT();
  /** Tab principali (il foglio è montato nella tab KOL&BED): "Vedi" → ProfileTab › CollabList */
  const navigation = useNavigation<NavigationProp<MainTabParamList>>();
  const [notes, setNotes] = useState('');
  const [coverFlights, setCoverFlights] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [hostProperties, setHostProperties] = useState<CollaborationPropertyOption[]>([]);
  const [loadingHostProperties, setLoadingHostProperties] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const [availability, setAvailability] = useState<
    Record<string, { status: AvailabilityStatus; price_override: number | null }>
  >({});
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [selectedCalendarDates, setSelectedCalendarDates] = useState<string[]>([]);

  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? theme.colors.dark.card : theme.colors.light.card;

  const showCreatorHostCalendar = initiatedBy === 'creator' && target?.role === 'host';
  /** Strutture da mostrare: quelle dell'host destinatario (creator → host) o le proprie (host → creator/jolly) */
  const propertiesOwnerId = showCreatorHostCalendar ? target?.id ?? null : initiatedBy === 'host' ? currentUserId : null;
  /** Host: la scelta della struttura serve solo se ne ha più di una attiva (altrimenti la sceglie il server) */
  const showHostPropertyPicker = initiatedBy === 'host' && hostProperties.length > 1;
  /** Host: si attende l'elenco strutture (serve a sapere se la scelta è obbligatoria) */
  const waitingHostProperties = initiatedBy === 'host' && loadingHostProperties;
  const dateLocale = locale === 'it' ? localeIt : localeEn;
  const weekDays =
    locale === 'it'
      ? ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  useEffect(() => {
    if (!visible || !propertiesOwnerId) {
      setHostProperties([]);
      setSelectedPropertyId(null);
      return;
    }
    setLoadingHostProperties(true);
    CollaborationService.getActivePropertiesOfHost(propertiesOwnerId)
      .then((list) => {
        setHostProperties(list);
        setSelectedPropertyId(list[0]?.id ?? null);
      })
      .catch(() => {
        setHostProperties([]);
        setSelectedPropertyId(null);
      })
      .finally(() => setLoadingHostProperties(false));
  }, [visible, propertiesOwnerId]);

  useEffect(() => {
    setSelectedCalendarDates([]);
    setAvailability({});
  }, [selectedPropertyId]);

  useEffect(() => {
    if (!visible || !selectedPropertyId || !showCreatorHostCalendar) return;
    let cancelled = false;
    setLoadingAvailability(true);
    const month = calendarMonth;
    const rangeStart = startOfMonth(month);
    const rangeEnd = endOfMonth(month);
    const start = format(rangeStart, 'yyyy-MM-dd');
    const end = format(rangeEnd, 'yyyy-MM-dd');
    PropertiesService.getAvailability(selectedPropertyId, start, end)
      .then((rows) => {
        if (cancelled) return;
        const days = eachDayOfInterval({ start: rangeStart, end: rangeEnd });
        const rowMap = new Map(rows.map((r) => [r.date, r]));
        setAvailability((prev) => {
          const next = { ...prev };
          days.forEach((d) => {
            delete next[format(d, 'yyyy-MM-dd')];
          });
          days.forEach((d) => {
            const k = format(d, 'yyyy-MM-dd');
            const r = rowMap.get(k);
            next[k] = r
              ? { status: normalizeStatus(r.status), price_override: r.price_override ?? null }
              : { status: 'available', price_override: null };
          });
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) setAvailability({});
      })
      .finally(() => {
        if (!cancelled) setLoadingAvailability(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, selectedPropertyId, calendarMonth, showCreatorHostCalendar]);

  useEffect(() => {
    if (!visible) {
      setNotes('');
      setCoverFlights(false);
      setHostProperties([]);
      setSelectedPropertyId(null);
      setCalendarMonth(new Date());
      setAvailability({});
      setSelectedCalendarDates([]);
    }
  }, [visible]);

  const monthStart = startOfMonth(calendarMonth);
  const monthEnd = endOfMonth(calendarMonth);
  const days = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const startPad = (monthStart.getDay() + 6) % 7;
  const paddedDays = [...Array(startPad).fill(null), ...days];

  const handleCalendarDayPress = useCallback(
    (date: Date) => {
      const key = format(date, 'yyyy-MM-dd');
      const today = startOfDay(new Date());
      if (startOfDay(date) < today) {
        Alert.alert(t('common.error'), t('kolbed.collabPastDate'));
        return;
      }
      const info = availability[key];
      const status = normalizeStatus(info?.status);
      if (status === 'occupied' || status === 'closed') {
        Alert.alert(t('common.error'), t('kolbed.collabDateNotSelectable'));
        return;
      }
      setSelectedCalendarDates((prev) =>
        prev.includes(key) ? prev.filter((d) => d !== key) : [...prev, key].sort()
      );
    },
    [availability, t]
  );

  /** Date per l'avviso di quota e cauzione: solo un intervallo consecutivo (fine = giorno di partenza). */
  const sortedSelectedDates = [...selectedCalendarDates].sort();
  const previewRange =
    sortedSelectedDates.length > 0 && isContiguousRange(sortedSelectedDates)
      ? { start: sortedSelectedDates[0], end: checkoutAfter(sortedSelectedDates[sortedSelectedDates.length - 1]) }
      : null;

  /** Conferma dopo l'invio (SPEC §10 n. 29). */
  const showSentConfirmation = () => {
    Alert.alert(
      rt('onboarding.collabRequestSentTitle'),
      initiatedBy === 'creator' ? rt('onboarding.collabRequestSentCreatorBody') : rt('onboarding.collabRequestSentHostBody'),
      [
        {
          text: rt('onboarding.collabRequestSentView'),
          onPress: () => navigation.navigate('ProfileTab', { screen: 'CollabList', initial: false }),
        },
        { text: rt('onboarding.collabRequestSentOk'), style: 'cancel' },
      ]
    );
  };

  const handleSubmit = async () => {
    if (!target) return;
    if (showCreatorHostCalendar && hostProperties.length > 0) {
      if (!selectedPropertyId || selectedCalendarDates.length === 0) {
        Alert.alert(t('common.error'), t('kolbed.collabErrorSelectDates'));
        return;
      }
    }
    setSubmitting(true);
    try {
      if (initiatedBy === 'host') {
        await CollaborationService.hostRequestCollaboration(target.id, {
          propertyId: showHostPropertyPicker ? selectedPropertyId : undefined,
          message: notes.trim() || undefined,
        });
      } else {
        // L'API creator → host non ha campi per struttura / voli: vanno nel messaggio con le note
        const dates = showCreatorHostCalendar && hostProperties.length > 0 ? [...selectedCalendarDates].sort() : [];
        const property = hostProperties.find((p) => p.id === selectedPropertyId);
        const lines: string[] = [];
        if (notes.trim()) lines.push(notes.trim());
        if (dates.length > 0 && property) lines.push(`${t('kolbed.collabSelectStructure')}: ${propertyLabel(property)}`);
        if (dates.length > 1 && !isContiguousRange(dates)) {
          lines.push(`${t('kolbed.collabCalendarTitle')}: ${dates.join(', ')}`);
        }
        if (coverFlights) lines.push(`✓ ${t('kolbed.collabCoverFlights')}`);
        await CollaborationService.creatorRequestCollaboration(target.id, {
          message: lines.join('\n') || undefined,
          requestedStartDate: dates[0],
          // Come il sito: fine = giorno di partenza (end − start = notti scelte)
          requestedEndDate: dates.length > 0 ? checkoutAfter(dates[dates.length - 1]) : undefined,
          requestedNights: dates.length || undefined,
        });
      }
      onSuccess();
      onClose();
      // Dopo la chiusura del foglio: su iOS un avviso aperto mentre il Modal si chiude può perdersi
      setTimeout(showSentConfirmation, SENT_ALERT_DELAY_MS);
    } catch (e: unknown) {
      if (isDuplicateRequestError(e)) {
        // Richiesta già inviata a questo profilo: si toglie dal mazzo come prima
        Alert.alert('', (e as Error).message);
        onSuccess();
        onClose();
        return;
      }
      console.error(e);
      Alert.alert(t('common.error'), (e as Error)?.message || t('kolbed.collabRequestError'));
    } finally {
      setSubmitting(false);
    }
  };

  if (!target) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: bg }]}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: textColor }]}>{t('kolbed.collabSheetTitle')}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <Ionicons name="close" size={24} color={textColor} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.targetHint, { color: secondary }]}>
            {target.full_name || target.username || '—'}
          </Text>

          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
            {initiatedBy === 'creator' && target.role === 'host' && (
              <>
                <View style={styles.switchRow}>
                  <Text style={[styles.label, { color: textColor }]}>{t('kolbed.collabCoverFlights')}</Text>
                  <Switch value={coverFlights} onValueChange={setCoverFlights} />
                </View>

                <Text style={[styles.sectionLabel, { color: secondary, marginTop: theme.spacing.md }]}>
                  {t('kolbed.collabCalendarTitle')}
                </Text>
                {loadingHostProperties ? (
                  <Text style={[styles.hint, { color: secondary }]}>{t('kolbed.collabLoadingStructures')}</Text>
                ) : hostProperties.length === 0 ? (
                  <Text style={[styles.hint, { color: secondary }]}>{t('kolbed.collabNoStructuresForHost')}</Text>
                ) : (
                  <>
                    <Text style={[styles.hint, { color: secondary, marginBottom: 8 }]}>
                      {t('kolbed.collabSelectStructure')}
                    </Text>
                    <View style={styles.chips}>
                      {hostProperties.map((p) => (
                        <TouchableOpacity
                          key={p.id}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: cardBg,
                              borderColor: selectedPropertyId === p.id ? theme.colors.primary.blue : secondary,
                            },
                            selectedPropertyId === p.id && { backgroundColor: 'rgba(79,70,229,0.2)' },
                          ]}
                          onPress={() => setSelectedPropertyId(p.id)}
                        >
                          <Text style={[styles.chipText, { color: textColor }]} numberOfLines={2}>
                            {propertyLabel(p)}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {loadingAvailability ? (
                      <ActivityIndicator color={theme.colors.primary.blue} style={{ marginVertical: 16 }} />
                    ) : (
                      <>
                        <View style={styles.calendarNav}>
                          <TouchableOpacity onPress={() => setCalendarMonth((m) => subMonths(m, 1))}>
                            <Ionicons name="chevron-back" size={24} color={textColor} />
                          </TouchableOpacity>
                          <Text style={[styles.monthTitle, { color: textColor }]}>
                            {format(calendarMonth, 'MMMM yyyy', { locale: dateLocale })}
                          </Text>
                          <TouchableOpacity onPress={() => setCalendarMonth((m) => addMonths(m, 1))}>
                            <Ionicons name="chevron-forward" size={24} color={textColor} />
                          </TouchableOpacity>
                        </View>
                        <View style={styles.weekdayRow}>
                          {weekDays.map((w) => (
                            <Text key={w} style={[styles.weekday, { color: secondary }]}>
                              {w}
                            </Text>
                          ))}
                        </View>
                        <View style={styles.daysGrid}>
                          {paddedDays.map((date, i) => {
                            if (!date) return <View key={`pad-${i}`} style={styles.dayCell} />;
                            const key = format(date, 'yyyy-MM-dd');
                            const isSelected = selectedCalendarDates.includes(key);
                            const info = availability[key];
                            const status = normalizeStatus(info?.status);
                            const isCurrentMonth = isSameMonth(date, calendarMonth);
                            const dayBg =
                              status === 'occupied'
                                ? styles.dayOccupied
                                : status === 'closed'
                                  ? styles.dayClosed
                                  : status === 'collab_available'
                                    ? styles.dayCollab
                                    : null;
                            const dayTextColor =
                              status === 'closed'
                                ? '#fff'
                                : status === 'collab_available'
                                  ? '#fff'
                                  : status === 'occupied'
                                    ? isDark
                                      ? '#ffb3ae'
                                      : '#8b0000'
                                    : isCurrentMonth
                                      ? textColor
                                      : secondary;
                            return (
                              <TouchableOpacity
                                key={key}
                                style={[
                                  styles.dayCell,
                                  !isCurrentMonth && styles.dayOtherMonth,
                                  dayBg,
                                  isSelected && styles.daySelected,
                                ]}
                                onPress={() => handleCalendarDayPress(date)}
                              >
                                <Text
                                  style={[styles.dayText, { color: isSelected ? '#fff' : dayTextColor }]}
                                >
                                  {format(date, 'd')}
                                </Text>
                                {info?.price_override != null && (
                                  <Text
                                    style={[
                                      styles.dayPrice,
                                      {
                                        color: isSelected
                                          ? '#fff'
                                          : status === 'closed' || status === 'collab_available'
                                            ? 'rgba(255,255,255,0.9)'
                                            : secondary,
                                      },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    €{info.price_override}
                                  </Text>
                                )}
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                        <View style={styles.legendRow}>
                          <View style={styles.legendItem}>
                            <View
                              style={[styles.legendDot, { borderWidth: 1, borderColor: secondary, backgroundColor: '#fff' }]}
                            />
                            <Text style={[styles.legendText, { color: secondary }]}>
                              {t('kolbed.collabLegendFree')}
                            </Text>
                          </View>
                          <View style={styles.legendItem}>
                            <View style={[styles.legendDot, { backgroundColor: '#c0392b' }]} />
                            <Text style={[styles.legendText, { color: secondary }]}>
                              {t('kolbed.collabLegendBooked')}
                            </Text>
                          </View>
                          <View style={styles.legendItem}>
                            <View style={[styles.legendDot, { backgroundColor: '#1a1a1a' }]} />
                            <Text style={[styles.legendText, { color: secondary }]}>
                              {t('kolbed.collabLegendClosed')}
                            </Text>
                          </View>
                          <View style={styles.legendItem}>
                            <View style={[styles.legendDot, { backgroundColor: '#27ae60' }]} />
                            <Text style={[styles.legendText, { color: secondary }]}>
                              {t('kolbed.collabLegendCollab')}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.hint, { color: secondary, marginTop: 8 }]}>
                          {t('kolbed.collabSelectDatesHint')}
                        </Text>
                        {selectedCalendarDates.length > 0 && (
                          <Text style={[styles.selectedHint, { color: textColor }]}>
                            {t('kolbed.collabSelectedDatesCount', { count: selectedCalendarDates.length })}
                          </Text>
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            )}

            {showHostPropertyPicker && (
              <>
                <Text style={[styles.sectionLabel, { color: secondary }]}>{t('kolbed.collabSelectStructure')}</Text>
                <View style={styles.chips}>
                  {hostProperties.map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: cardBg,
                          borderColor: selectedPropertyId === p.id ? theme.colors.primary.blue : secondary,
                        },
                        selectedPropertyId === p.id && { backgroundColor: 'rgba(79,70,229,0.2)' },
                      ]}
                      onPress={() => setSelectedPropertyId(p.id)}
                    >
                      <Text style={[styles.chipText, { color: textColor }]} numberOfLines={2}>
                        {propertyLabel(p)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}

            <Text style={[styles.sectionLabel, { color: secondary }]}>{t('kolbed.collabNotes')}</Text>
            <TextInput
              style={[styles.input, { color: textColor, borderColor: secondary, backgroundColor: cardBg }]}
              placeholder={t('kolbed.collabNotesPlaceholder')}
              placeholderTextColor={secondary}
              value={notes}
              onChangeText={setNotes}
              multiline
              maxLength={500}
            />

            {/* Quota di servizio e cauzione del creator (P5): niente finché non si applicano */}
            {initiatedBy === 'creator' ? (
              <PaymentPreviewNotice
                hostId={target.id}
                creatorId={currentUserId}
                startDate={previewRange?.start ?? null}
                endDate={previewRange?.end ?? null}
                style={styles.paymentNotice}
              />
            ) : null}
          </ScrollView>

          <TouchableOpacity
            style={[styles.primaryBtn, { opacity: submitting || waitingHostProperties ? 0.7 : 1 }]}
            onPress={handleSubmit}
            disabled={submitting || waitingHostProperties}
          >
            {submitting ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>{t('kolbed.collabSendRequest')}</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    borderTopLeftRadius: theme.borderRadius.xl,
    borderTopRightRadius: theme.borderRadius.xl,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: theme.spacing.xl,
    maxHeight: '88%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.md,
  },
  sheetTitle: { ...theme.typography.title3, fontWeight: '700' },
  targetHint: { ...theme.typography.subheadline, marginBottom: theme.spacing.sm },
  scroll: { maxHeight: 520 },
  sectionLabel: { ...theme.typography.subheadline, fontWeight: '600', marginTop: theme.spacing.md, marginBottom: theme.spacing.sm },
  label: { ...theme.typography.body, flex: 1 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.sm,
  },
  hint: { ...theme.typography.caption1, marginBottom: theme.spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: theme.borderRadius.full,
    borderWidth: 1,
    maxWidth: '100%',
  },
  chipText: { ...theme.typography.caption1, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    minHeight: 100,
    padding: 12,
    textAlignVertical: 'top',
    marginBottom: theme.spacing.lg,
  },
  paymentNotice: { marginTop: -theme.spacing.sm },
  primaryBtn: {
    backgroundColor: theme.colors.primary.blue,
    paddingVertical: 16,
    borderRadius: theme.borderRadius.lg,
    alignItems: 'center',
    marginTop: theme.spacing.sm,
  },
  primaryBtnText: { color: '#fff', ...theme.typography.headline, fontWeight: '600' },
  calendarNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    marginTop: 4,
  },
  monthTitle: { ...theme.typography.headline, fontWeight: '600' },
  weekdayRow: { flexDirection: 'row', marginBottom: 4 },
  weekday: { flex: 1, textAlign: 'center', ...theme.typography.caption1 },
  daysGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 2,
  },
  dayOtherMonth: { opacity: 0.4 },
  daySelected: { backgroundColor: theme.colors.primary.blue, borderRadius: 8 },
  dayOccupied: { backgroundColor: '#c0392b', borderRadius: 8 },
  dayClosed: { backgroundColor: '#1a1a1a', borderRadius: 8 },
  dayCollab: { backgroundColor: '#27ae60', borderRadius: 8 },
  dayText: { ...theme.typography.footnote, fontWeight: '600' },
  dayPrice: { fontSize: 9, marginTop: 0 },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 12, height: 12, borderRadius: 4 },
  legendText: { ...theme.typography.caption1 },
  selectedHint: { ...theme.typography.caption1, marginTop: 10, fontWeight: '600' },
});
