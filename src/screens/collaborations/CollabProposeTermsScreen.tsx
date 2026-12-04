/**
 * Proposta / modifica dei termini (ProfileStack 'CollabProposeTerms', params { collaborationId, mode }).
 *
 *  - mode 'counter': controproposta gialla dallo step 1 (solo destinatario, richiesta in attesa):
 *      accept + propose, cioè accetta la richiesta e invia subito le proprie condizioni.
 *  - mode 'edit': "Modifica termini" dello step 2 (propose; annulla le firme già date).
 *
 * Campi strutturati (programma KOL&BED parziale, date proposte, servizi extra, collaborazione a
 * pagamento, copertura viaggio, contenuti) + testo libero, ricomposti in un testo leggibile in
 * `terms.proposal` (l'unico campo che mostra il wizard del sito). I campi strutturati viaggiano
 * anche in `terms.app_form` (sempre completo: il server fa un merge superficiale di negotiated_terms)
 * e si ripropongono solo se `app_form.proposal_snapshot` coincide con la proposta attuale
 * (altrimenti i termini sono stati cambiati dal sito e si riparte dal loro testo).
 * Le regole (chi può proporre e in quale step) restano sul server.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { isApiError } from '../../services/api';
import {
  CollaborationService,
  collabCurrentTerms,
  collabTermsToText,
  isTerminalCollabStatus,
  type CollaborationDetail,
  type CollaborationTerms,
} from '../../services/collaboration.service';
import type { ProfileScreenProps } from '../../types/navigation';
import { EmptyState, Notice, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';
import { COUNTER_YELLOW, CollabActionButton, collabNightsBetween, formatCollabDate } from './collabUi';
import { COLLAB_EXTRAS, CT, KOLBED_PROGRAMS } from './collabTexts';
import { CollabDateRangePicker } from './CollabDateRangePicker';

const SHORT_MAX = 300;
const PROPOSAL_MAX = 2000;

interface FormState {
  kolbedProgram: string | null;
  startDate: string | null;
  endDate: string | null;
  extras: string[];
  extrasOther: string;
  paid: boolean;
  paidNotes: string;
  travelCovered: boolean;
  travelNotes: string;
  contents: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  kolbedProgram: null,
  startDate: null,
  endDate: null,
  extras: [],
  extrasOther: '',
  paid: false,
  paidNotes: '',
  travelCovered: false,
  travelNotes: '',
  contents: '',
  notes: '',
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function str(v: unknown, max = SHORT_MAX): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** Campi del form da negotiated_terms.app_form, solo se è lo stesso della proposta attuale. */
function prefillForm(detail: CollaborationDetail): FormState {
  const current = collabCurrentTerms(detail.collab);
  const negotiated = (detail.collab.negotiated_terms || {}) as CollaborationTerms;
  const raw = negotiated.app_form;
  if (
    raw &&
    typeof raw === 'object' &&
    typeof negotiated.proposal === 'string' &&
    (raw as Record<string, unknown>).proposal_snapshot === negotiated.proposal
  ) {
    const f = raw as Record<string, unknown>;
    const rawProgram = f.kolbedProgram;
    const rawExtras: unknown = f.extras;
    const rawStart = f.startDate;
    const rawEnd = f.endDate;
    const program =
      typeof rawProgram === 'string' && KOLBED_PROGRAMS.some((k) => k.value === rawProgram) ? rawProgram : null;
    const extras = Array.isArray(rawExtras)
      ? rawExtras.filter(
          (e: unknown): e is string => typeof e === 'string' && COLLAB_EXTRAS.some((x) => x.value === e)
        )
      : [];
    const startDate = typeof rawStart === 'string' && DATE_RE.test(rawStart) ? rawStart : null;
    const endDate = typeof rawEnd === 'string' && DATE_RE.test(rawEnd) ? rawEnd : null;
    return {
      kolbedProgram: program,
      startDate,
      endDate: startDate ? endDate : null,
      extras,
      extrasOther: str(f.extrasOther),
      paid: f.paid === true,
      paidNotes: str(f.paidNotes),
      travelCovered: f.travelCovered === true,
      travelNotes: str(f.travelNotes),
      contents: str(f.contents),
      notes: str(f.notes, PROPOSAL_MAX),
    };
  }
  return { ...EMPTY_FORM, notes: collabTermsToText(current).slice(0, PROPOSAL_MAX) };
}

/** Testo leggibile della proposta: una riga per campo compilato, una riga vuota, poi il testo libero. */
function composeProposal(form: FormState, showKolbed: boolean): string {
  const L = CT.editor.proposalLabels;
  const lines: string[] = [];
  if (showKolbed && form.kolbedProgram) {
    const label = KOLBED_PROGRAMS.find((k) => k.value === form.kolbedProgram)?.label;
    if (label) lines.push(`${L.kolbed}: ${label}`);
  }
  if (form.startDate) {
    const nights = collabNightsBetween(form.startDate, form.endDate);
    const range = form.endDate
      ? `${formatCollabDate(form.startDate)} – ${formatCollabDate(form.endDate)}`
      : formatCollabDate(form.startDate);
    lines.push(`${L.dates}: ${range}${nights ? ` (${nights} ${nights === 1 ? CT.night : CT.nights})` : ''}`);
  }
  if (form.extras.length > 0) {
    const labels = form.extras
      .map((e) => {
        if (e === 'other') return form.extrasOther.trim() || COLLAB_EXTRAS.find((x) => x.value === e)?.label || '';
        return COLLAB_EXTRAS.find((x) => x.value === e)?.label || '';
      })
      .filter(Boolean);
    if (labels.length > 0) lines.push(`${L.extras}: ${labels.join(', ')}`);
  }
  if (form.paid) lines.push(`${L.paid}: ${form.paidNotes.trim() || L.yes}`);
  if (form.travelCovered) lines.push(`${L.travel}: ${form.travelNotes.trim() || L.yes}`);
  if (form.contents.trim()) lines.push(`${L.contents}: ${form.contents.trim()}`);
  const notes = form.notes.trim();
  if (lines.length === 0) return notes;
  return notes ? `${lines.join('\n')}\n\n${notes}` : lines.join('\n');
}

function errorText(err: unknown, fallback: string): string {
  if (isApiError(err) && err.message) return err.message;
  return (err as Error)?.message || fallback;
}

export default function CollabProposeTermsScreen({ navigation, route }: ProfileScreenProps<'CollabProposeTerms'>) {
  const { collaborationId, mode } = route.params;
  const { refreshProfile } = useAuth();
  const p = useBookingPalette();
  const [detail, setDetail] = useState<CollaborationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const d = await CollaborationService.getCollaborationById(collaborationId);
      if (!mounted.current) return;
      setDetail(d);
      if (d) setForm(prefillForm(d));
      else setLoadError(CT.notFound);
    } catch (err) {
      if (mounted.current) setLoadError(errorText(err, CT.loadError));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [collaborationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const title = mode === 'counter' ? CT.editor.titleCounter : CT.editor.titleEdit;
  const showKolbed = !!detail?.guarantee;
  const proposal = useMemo(() => composeProposal(form, showKolbed), [form, showKolbed]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const toggleExtra = (value: string) =>
    setForm((prev) => ({
      ...prev,
      extras: prev.extras.includes(value) ? prev.extras.filter((e) => e !== value) : [...prev.extras, value],
    }));

  // ── Caricamento / errore ────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <ScreenHeader title={title} onBack={() => navigation.goBack()} />
        <View style={bookingStyles.centered}>
          <ActivityIndicator size="large" color={theme.colors.primary.blue} />
        </View>
      </SafeAreaView>
    );
  }

  if (!detail) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <ScreenHeader title={title} onBack={() => navigation.goBack()} />
        <View style={bookingStyles.centered}>
          <EmptyState icon="alert-circle-outline" text={loadError || CT.loadError} />
          <CollabActionButton label={CT.retry} icon="refresh" variant="outline" onPress={() => void load()} />
        </View>
      </SafeAreaView>
    );
  }

  const { collab, viewer } = detail;
  const status = collab.status || 'pending';
  const available =
    detail.source === 'm4' &&
    !detail.isServiceBooking &&
    (mode === 'counter'
      ? viewer.role === 'target' && status === 'pending'
      : (collab.current_step ?? 1) === 2 && !isTerminalCollabStatus(status));

  if (!available) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <ScreenHeader title={title} onBack={() => navigation.goBack()} />
        <View style={[bookingStyles.scroll, styles.unavailable]}>
          <Notice icon="alert-circle-outline" tone="warning">
            {mode === 'counter' ? CT.editor.notAvailableCounter : CT.editor.notAvailableEdit}
          </Notice>
          <CollabActionButton label={CT.back} icon="arrow-back" variant="outline" onPress={() => navigation.goBack()} />
        </View>
      </SafeAreaView>
    );
  }

  const signaturesExist = !!(collab.initiator_accepted_at || collab.target_accepted_at);

  const buildTerms = (text: string): CollaborationTerms => ({
    proposal: text,
    // Date concordate del soggiorno al primo livello (SPEC §6.1: le legge il server per la
    // cauzione e la scadenza di consegna; senza date la firma host ↔ creator risponde
    // dates_required). Solo con entrambe le date: mai null, per non cancellare date già concordate
    ...(form.startDate && form.endDate ? { start_date: form.startDate, end_date: form.endDate } : {}),
    // Sempre l'oggetto completo: negotiated_terms viene unito in modo superficiale dal server
    app_form: {
      v: 1,
      kolbedProgram: showKolbed ? form.kolbedProgram : null,
      startDate: form.startDate,
      endDate: form.startDate ? form.endDate : null,
      extras: form.extras,
      extrasOther: form.extras.includes('other') ? form.extrasOther.trim() : '',
      paid: form.paid,
      paidNotes: form.paid ? form.paidNotes.trim() : '',
      travelCovered: form.travelCovered,
      travelNotes: form.travelCovered ? form.travelNotes.trim() : '',
      contents: form.contents.trim(),
      notes: form.notes.trim(),
      proposal_snapshot: text,
    },
  });

  const doSubmit = async (text: string) => {
    if (saving) return;
    setSaving(true);
    const terms = buildTerms(text);
    if (mode === 'counter') {
      try {
        await CollaborationService.performAction(collaborationId, 'accept');
      } catch (err) {
        if (mounted.current) setSaving(false);
        Alert.alert(CT.error, errorText(err, CT.actionError));
        return;
      }
      // L'accettazione può assegnare punti lato server
      void refreshProfile().catch(() => null);
      try {
        await CollaborationService.proposeTerms(collaborationId, terms);
      } catch (err) {
        if (mounted.current) setSaving(false);
        const msg = errorText(err, '');
        Alert.alert(CT.error, msg ? `${CT.editor.partialFail}\n\n${msg}` : CT.editor.partialFail, [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
        return;
      }
    } else {
      try {
        await CollaborationService.proposeTerms(collaborationId, terms);
      } catch (err) {
        if (mounted.current) setSaving(false);
        Alert.alert(CT.error, errorText(err, CT.actionError));
        return;
      }
    }
    if (mounted.current) setSaving(false);
    Alert.alert(CT.editor.sentTitle, CT.editor.sentBody, [{ text: 'OK', onPress: () => navigation.goBack() }]);
  };

  const submit = () => {
    const text = proposal.trim();
    if (!text) {
      Alert.alert(CT.error, CT.editor.empty);
      return;
    }
    if (mode === 'counter') {
      Alert.alert(CT.editor.confirmCounterTitle, CT.editor.confirmCounterBody, [
        { text: CT.back, style: 'cancel' },
        { text: CT.editor.confirmSend, onPress: () => void doSubmit(text) },
      ]);
      return;
    }
    if (signaturesExist) {
      Alert.alert(CT.editor.confirmEditTitle, CT.editor.confirmEditBody, [
        { text: CT.back, style: 'cancel' },
        { text: CT.editor.confirmSend, style: 'destructive', onPress: () => void doSubmit(text) },
      ]);
      return;
    }
    void doSubmit(text);
  };

  const inputStyle = [styles.input, { color: p.text, borderColor: p.border }];

  const chip = (label: string, selected: boolean, onPress: () => void, key: string) => (
    <TouchableOpacity
      key={key}
      onPress={onPress}
      disabled={saving}
      style={[
        styles.chip,
        { borderColor: selected ? theme.colors.primary.blue : p.border },
        selected && { backgroundColor: `${theme.colors.primary.blue}22` },
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      {selected ? <Ionicons name="checkmark" size={14} color={theme.colors.primary.blue} style={styles.chipIcon} /> : null}
      <Text style={[styles.chipText, { color: selected ? theme.colors.primary.blue : p.text }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={title} onBack={() => navigation.goBack()} />
      <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={bookingStyles.scroll} keyboardShouldPersistTaps="handled">
          <View
            style={[
              styles.intro,
              mode === 'counter'
                ? { backgroundColor: `${COUNTER_YELLOW}22`, borderColor: `${COUNTER_YELLOW}88` }
                : { backgroundColor: p.card, borderColor: p.border },
            ]}
          >
            <Ionicons
              name={mode === 'counter' ? 'swap-horizontal' : 'create-outline'}
              size={20}
              color={mode === 'counter' ? '#B38F00' : theme.colors.primary.blue}
              style={styles.introIcon}
            />
            <Text style={[styles.introText, { color: p.text }]}>
              {mode === 'counter' ? CT.editor.introCounter : CT.editor.introEdit}
            </Text>
          </View>

          {mode === 'edit' && signaturesExist ? (
            <Notice icon="alert-circle-outline" tone="warning">
              {CT.editor.editWarning}
            </Notice>
          ) : null}

          {showKolbed ? (
            <View style={styles.section}>
              <Text style={[styles.label, { color: p.text }]}>{CT.editor.kolbedProgram}</Text>
              <Text style={[styles.hint, { color: p.secondary }]}>{CT.editor.kolbedHint}</Text>
              <View style={styles.chips}>
                {KOLBED_PROGRAMS.map((k) =>
                  chip(
                    k.label,
                    form.kolbedProgram === k.value,
                    () => update('kolbedProgram', form.kolbedProgram === k.value ? null : k.value),
                    k.value
                  )
                )}
              </View>
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={[styles.label, { color: p.text }]}>{CT.editor.proposedDates}</Text>
            <Text style={[styles.hint, { color: p.secondary }]}>{CT.editor.proposedDatesHint}</Text>
            <View style={styles.datesRow}>
              <View style={[styles.dateBox, { borderColor: p.border }]}>
                <Text style={[styles.dateLabel, { color: p.secondary }]}>{CT.editor.from}</Text>
                <Text style={[styles.dateValue, { color: p.text }]}>
                  {form.startDate ? formatCollabDate(form.startDate) : '—'}
                </Text>
              </View>
              <View style={[styles.dateBox, { borderColor: p.border }]}>
                <Text style={[styles.dateLabel, { color: p.secondary }]}>{CT.editor.to}</Text>
                <Text style={[styles.dateValue, { color: p.text }]}>
                  {form.endDate ? formatCollabDate(form.endDate) : '—'}
                </Text>
              </View>
            </View>
            <CollabDateRangePicker
              start={form.startDate}
              end={form.endDate}
              disabled={saving}
              onChange={(start, end) => setForm((prev) => ({ ...prev, startDate: start, endDate: end }))}
            />
            {form.startDate ? (
              <TouchableOpacity
                onPress={() => setForm((prev) => ({ ...prev, startDate: null, endDate: null }))}
                disabled={saving}
                style={styles.clearLink}
                accessibilityRole="button"
              >
                <Text style={styles.clearLinkText}>{CT.editor.clearDates}</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: p.text }]}>{CT.editor.extras}</Text>
            <View style={styles.chips}>
              {COLLAB_EXTRAS.map((x) => chip(x.label, form.extras.includes(x.value), () => toggleExtra(x.value), x.value))}
            </View>
            {form.extras.includes('other') ? (
              <TextInput
                style={inputStyle}
                placeholder={CT.editor.extrasOtherPlaceholder}
                placeholderTextColor={p.secondary}
                value={form.extrasOther}
                onChangeText={(v) => update('extrasOther', v)}
                maxLength={SHORT_MAX}
                editable={!saving}
              />
            ) : null}
          </View>

          <View style={styles.section}>
            <View style={styles.switchRow}>
              <View style={styles.flex1}>
                <Text style={[styles.label, styles.noMb, { color: p.text }]}>{CT.editor.paid}</Text>
                <Text style={[styles.hint, styles.noMb, { color: p.secondary }]}>{CT.editor.paidHint}</Text>
              </View>
              <Switch value={form.paid} onValueChange={(v) => update('paid', v)} disabled={saving} />
            </View>
            {form.paid ? (
              <TextInput
                style={inputStyle}
                placeholder={CT.editor.paidNotesPlaceholder}
                placeholderTextColor={p.secondary}
                value={form.paidNotes}
                onChangeText={(v) => update('paidNotes', v)}
                maxLength={SHORT_MAX}
                editable={!saving}
              />
            ) : null}
          </View>

          <View style={styles.section}>
            <View style={styles.switchRow}>
              <Text style={[styles.label, styles.noMb, styles.flex1, { color: p.text }]}>{CT.editor.travel}</Text>
              <Switch value={form.travelCovered} onValueChange={(v) => update('travelCovered', v)} disabled={saving} />
            </View>
            {form.travelCovered ? (
              <TextInput
                style={inputStyle}
                placeholder={CT.editor.travelNotesPlaceholder}
                placeholderTextColor={p.secondary}
                value={form.travelNotes}
                onChangeText={(v) => update('travelNotes', v)}
                maxLength={SHORT_MAX}
                editable={!saving}
              />
            ) : null}
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: p.text }]}>{CT.editor.contents}</Text>
            <TextInput
              style={inputStyle}
              placeholder={CT.editor.contentsPlaceholder}
              placeholderTextColor={p.secondary}
              value={form.contents}
              onChangeText={(v) => update('contents', v)}
              maxLength={SHORT_MAX}
              editable={!saving}
            />
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: p.text }]}>{CT.editor.proposal}</Text>
            <Text style={[styles.hint, { color: p.secondary }]}>{CT.editor.proposalHint}</Text>
            <TextInput
              style={[...inputStyle, styles.multiline]}
              placeholder={CT.editor.proposalPlaceholder}
              placeholderTextColor={p.secondary}
              value={form.notes}
              onChangeText={(v) => update('notes', v)}
              multiline
              maxLength={PROPOSAL_MAX}
              editable={!saving}
            />
            <Text style={[styles.counter, { color: p.secondary }]}>
              {form.notes.length}/{PROPOSAL_MAX}
            </Text>
          </View>

          {proposal.trim() ? (
            <View style={[styles.preview, { backgroundColor: p.card }]}>
              <Text style={[styles.previewTitle, { color: p.secondary }]}>{CT.editor.preview}</Text>
              <Text style={[styles.previewText, { color: p.text }]}>{proposal}</Text>
            </View>
          ) : null}

          <CollabActionButton
            label={mode === 'counter' ? CT.editor.submitCounter : CT.editor.submitEdit}
            icon={mode === 'counter' ? 'swap-horizontal' : 'checkmark'}
            variant={mode === 'counter' ? 'yellow' : 'primary'}
            loading={saving}
            disabled={saving || !proposal.trim()}
            onPress={submit}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  unavailable: { paddingTop: theme.spacing.lg },
  intro: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  introIcon: { marginRight: theme.spacing.sm, marginTop: 1 },
  introText: { ...theme.typography.footnote, flex: 1 },
  section: { marginBottom: theme.spacing.xl },
  label: { ...theme.typography.headline, marginBottom: 4 },
  noMb: { marginBottom: 0 },
  hint: { ...theme.typography.footnote, marginBottom: theme.spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: theme.borderRadius.full,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  chipIcon: { marginRight: 4 },
  chipText: { ...theme.typography.subheadline, fontWeight: '600' },
  datesRow: { flexDirection: 'row', gap: theme.spacing.sm, marginBottom: theme.spacing.sm },
  dateBox: { flex: 1, borderWidth: 1, borderRadius: theme.borderRadius.lg, padding: theme.spacing.sm },
  dateLabel: { ...theme.typography.caption1, fontWeight: '600' },
  dateValue: { ...theme.typography.subheadline, marginTop: 2 },
  clearLink: { alignSelf: 'flex-start', marginTop: theme.spacing.sm },
  clearLinkText: { ...theme.typography.subheadline, fontWeight: '600', color: theme.colors.error },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  input: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    marginTop: theme.spacing.sm,
    minHeight: 44,
    ...theme.typography.subheadline,
  },
  multiline: { minHeight: 140, textAlignVertical: 'top', paddingTop: theme.spacing.md },
  counter: { ...theme.typography.caption1, textAlign: 'right', marginTop: 4 },
  preview: { borderRadius: theme.borderRadius.lg, padding: theme.spacing.md, marginBottom: theme.spacing.md },
  previewTitle: {
    ...theme.typography.caption1,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: theme.spacing.xs,
  },
  previewText: { ...theme.typography.subheadline },
});
