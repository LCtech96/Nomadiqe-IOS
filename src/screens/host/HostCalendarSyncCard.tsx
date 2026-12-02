/**
 * Sincronizzazione con Airbnb e Booking.com (sezione di HostStructureScreen, sotto il calendario).
 * Versione nativa del passo 2 del dialog del sito (components/property-calendar-link-dialog.tsx):
 * - link iCal di export di Airbnb / Booking.com → PATCH /api/properties/[id]/calendar-sync
 *   (PropertiesService.updatePropertyCalendarSync; vuoto = link rimosso)
 * - "Sincronizza ora" → POST /api/calendar/sync/[id] (PropertiesService.triggerCalendarSync):
 *   il server scarica i calendari e chiude nel calendario Nomadiqe le date occupate.
 *   L'importazione chiude soltanto: non riapre le date che si liberano sulle altre piattaforme.
 * Il passo 1 (link del calendario Nomadiqe da aggiungere su Airbnb / Booking) è già nel
 * calendario prezzi (HostPricingCalendar). Entrambe le route verificano il proprietario.
 */

import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TextInput, Alert, ActivityIndicator, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '../../components/ui';
import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { PropertiesService, isLikelyIcalUrl } from '../../services/properties.service';

export interface HostCalendarSyncCardProps {
  propertyId: string;
  /** Link salvati (properties.airbnb_ical_url / booking_ical_url) */
  airbnbUrl: string | null | undefined;
  bookingUrl: string | null | undefined;
  /** Dopo il salvataggio dei link (per ricaricare la struttura) */
  onSaved: () => void;
  /** Dopo una sincronizzazione riuscita (per ricaricare il calendario) */
  onSynced: (blockedCount: number) => void;
}

type Busy = 'save' | 'sync' | 'both' | null;

function errorMessage(e: unknown, fallback: string): string {
  const msg = (e as { message?: unknown })?.message;
  return typeof msg === 'string' && msg.trim() ? msg.trim() : fallback;
}

export function HostCalendarSyncCard({ propertyId, airbnbUrl, bookingUrl, onSaved, onSynced }: HostCalendarSyncCardProps) {
  const { isDark } = useTheme();
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';
  const inputBg = isDark ? 'rgba(255,255,255,0.1)' : '#fff';
  const blue = theme.colors.primary.blue;

  const savedAirbnb = (airbnbUrl ?? '').trim();
  const savedBooking = (bookingUrl ?? '').trim();
  const [airbnb, setAirbnb] = useState(savedAirbnb);
  const [booking, setBooking] = useState(savedBooking);
  const [busy, setBusy] = useState<Busy>(null);
  const [result, setResult] = useState<{ tone: 'success' | 'info'; text: string } | null>(null);

  // Struttura cambiata o link ricaricati dal server
  useEffect(() => {
    setAirbnb(savedAirbnb);
    setBooking(savedBooking);
  }, [propertyId, savedAirbnb, savedBooking]);

  useEffect(() => {
    setResult(null);
  }, [propertyId]);

  const dirty = airbnb.trim() !== savedAirbnb || booking.trim() !== savedBooking;
  const hasAnyLink = !!(airbnb.trim() || booking.trim());

  /** Salva i link; true se riuscito. */
  const save = async (): Promise<boolean> => {
    if (!isLikelyIcalUrl(airbnb) || !isLikelyIcalUrl(booking)) {
      Alert.alert(
        'Link non valido',
        'Inserisci link che iniziano con https:// e contengono ".ics" (Airbnb) o "ical" (Booking.com), oppure lascia il campo vuoto.'
      );
      return false;
    }
    try {
      await PropertiesService.updatePropertyCalendarSync(propertyId, {
        airbnb_ical_import_url: airbnb.trim() || null,
        booking_ical_import_url: booking.trim() || null,
      });
      onSaved();
      return true;
    } catch (e) {
      Alert.alert('Errore', errorMessage(e, 'Impossibile salvare i link.'));
      return false;
    }
  };

  const sync = async () => {
    const res = await PropertiesService.triggerCalendarSync(propertyId);
    if (!res.ok) {
      Alert.alert('Sincronizzazione non riuscita', res.error || 'Riprova più tardi.');
      return;
    }
    const n = res.blockedCount ?? 0;
    setResult(
      n > 0
        ? { tone: 'success', text: `${n} ${n === 1 ? 'giorno occupato importato' : 'giorni occupati importati'} nel calendario.` }
        : {
            tone: 'info',
            text: 'Nessun giorno occupato da importare. Se ti aspettavi date occupate, controlla che i link siano corretti.',
          }
    );
    onSynced(n);
  };

  const handleSave = async () => {
    setBusy('save');
    setResult(null);
    try {
      if (await save()) setResult({ tone: 'success', text: 'Link salvati.' });
    } finally {
      setBusy(null);
    }
  };

  const runSync = async () => {
    setBusy('sync');
    setResult(null);
    try {
      await sync();
    } finally {
      setBusy(null);
    }
  };

  const handleSaveAndSync = async () => {
    setBusy('both');
    setResult(null);
    try {
      if (await save()) await sync();
    } finally {
      setBusy(null);
    }
  };

  const handleSync = () => {
    if (!dirty) {
      runSync();
      return;
    }
    // La sincronizzazione usa i link salvati: chiedi cosa fare con quelli modificati
    Alert.alert('Link non salvati', 'Hai modificato i link ma non li hai ancora salvati.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Usa i link salvati', onPress: () => runSync() },
      { text: 'Salva e sincronizza', onPress: () => handleSaveAndSync() },
    ]);
  };

  const disabled = busy !== null;

  return (
    <View style={[styles.card, { backgroundColor: cardBg }]}>
      <View style={styles.titleRow}>
        <Ionicons name="sync-outline" size={20} color={blue} />
        <Text style={[styles.title, { color: textColor }]}>Sincronizza con Airbnb e Booking.com</Text>
      </View>
      <Text style={[styles.hint, { color: secondary }]}>
        Importa le date occupate da Airbnb e Booking.com: verranno chiuse nel calendario Nomadiqe di questa
        struttura. Per l'operazione inversa aggiungi su Airbnb / Booking il link del calendario Nomadiqe che
        trovi qui sopra.
      </Text>

      <Text style={[styles.label, { color: textColor }]}>Link calendario Airbnb (export)</Text>
      <TextInput
        style={[styles.input, { backgroundColor: inputBg, color: textColor }]}
        value={airbnb}
        onChangeText={setAirbnb}
        placeholder="https://www.airbnb.com/calendar/ical/….ics?…"
        placeholderTextColor={secondary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        editable={!disabled}
        accessibilityLabel="Link calendario Airbnb"
      />
      <Text style={[styles.fieldHint, { color: secondary }]}>
        Da Airbnb: Modifica annuncio → Disponibilità → Esporta calendario
      </Text>

      <Text style={[styles.label, { color: textColor }]}>Link calendario Booking.com (export, facoltativo)</Text>
      <TextInput
        style={[styles.input, { backgroundColor: inputBg, color: textColor }]}
        value={booking}
        onChangeText={setBooking}
        placeholder="https://admin.booking.com/…/ical…"
        placeholderTextColor={secondary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        editable={!disabled}
        accessibilityLabel="Link calendario Booking.com"
      />
      <Text style={[styles.fieldHint, { color: secondary }]}>
        Da Booking.com: Calendario → Sincronizza con calendari esterni
      </Text>

      <Button onPress={handleSaveAndSync} disabled={disabled || !hasAnyLink} style={styles.primaryBtn}>
        {busy === 'both' ? <ActivityIndicator size="small" color="#fff" /> : 'Salva e sincronizza'}
      </Button>
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.secondaryBtn, { borderColor: blue }, (disabled || !dirty) && styles.disabledBtn]}
          onPress={handleSave}
          disabled={disabled || !dirty}
          accessibilityRole="button"
        >
          {busy === 'save' ? (
            <ActivityIndicator size="small" color={blue} />
          ) : (
            <Text style={[styles.secondaryBtnText, { color: blue }]}>Salva link</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.secondaryBtn, { borderColor: blue }, (disabled || (!savedAirbnb && !savedBooking)) && styles.disabledBtn]}
          onPress={handleSync}
          disabled={disabled || (!savedAirbnb && !savedBooking)}
          accessibilityRole="button"
        >
          {busy === 'sync' ? (
            <ActivityIndicator size="small" color={blue} />
          ) : (
            <Text style={[styles.secondaryBtnText, { color: blue }]}>Sincronizza ora</Text>
          )}
        </TouchableOpacity>
      </View>
      {busy === 'sync' || busy === 'both' ? (
        <Text style={[styles.fieldHint, { color: secondary }]}>
          Sincronizzazione in corso: può richiedere fino a un minuto.
        </Text>
      ) : null}

      {result ? (
        <View
          style={[
            styles.result,
            {
              backgroundColor: `${result.tone === 'success' ? theme.colors.success : blue}18`,
              borderColor: `${result.tone === 'success' ? theme.colors.success : blue}55`,
            },
          ]}
        >
          <Ionicons
            name={result.tone === 'success' ? 'checkmark-circle' : 'information-circle-outline'}
            size={18}
            color={result.tone === 'success' ? theme.colors.success : blue}
          />
          <Text style={[styles.resultText, { color: textColor }]}>{result.text}</Text>
        </View>
      ) : null}

      <View style={styles.noteRow}>
        <Ionicons name="information-circle-outline" size={16} color={secondary} />
        <Text style={[styles.note, { color: secondary }]}>
          L'importazione chiude le date occupate ma non riapre quelle che si liberano su Airbnb o Booking.com:
          riaprile dal calendario qui sopra.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, padding: theme.spacing.md, marginBottom: theme.spacing.lg },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { ...theme.typography.headline, fontWeight: '600', flex: 1 },
  hint: { ...theme.typography.caption1, marginTop: 6 },
  label: { ...theme.typography.subheadline, fontWeight: '600', marginTop: 14, marginBottom: 6 },
  input: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...theme.typography.footnote,
  },
  fieldHint: { ...theme.typography.caption1, marginTop: 6 },
  primaryBtn: { marginTop: 16 },
  actionsRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  secondaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: theme.borderRadius.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { ...theme.typography.subheadline, fontWeight: '600' },
  disabledBtn: { opacity: 0.45 },
  result: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 12,
  },
  resultText: { ...theme.typography.footnote, flex: 1 },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 14 },
  note: { ...theme.typography.caption1, flex: 1 },
});
