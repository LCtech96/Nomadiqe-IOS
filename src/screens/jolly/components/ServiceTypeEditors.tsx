/**
 * Editor dei campi specifici per tipo di servizio (porting delle sezioni di
 * app/dashboard/manager/services/new e [id] del sito):
 *  - OrderedSkillsPicker   → gestione proprietà: competenze predefinite ordinate (su/giù)
 *  - OperatingHoursEditor  → farmacista: orari per giorno (aperto/chiuso, apertura/chiusura)
 *  - ShuttleEditor         → shuttle service: giorni, fasce orarie, tratte, prezzi, foto auto,
 *                            contatti, documenti (URL come il sito), termini e privacy
 *  - MenuEditor            → ristorazione: categorie e piatti con prezzo e foto
 * Gli stati sono "bozze" a stringhe: la conversione nel payload API è in JollyServiceFormScreen.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Input } from '../../../components/ui';
import { theme } from '../../../theme';
import {
  DAY_KEYS,
  DAY_LABELS,
  PROPERTY_MANAGEMENT_SKILLS,
  WORK_DAY_SHORT,
  type DayKey,
  type OperatingHours,
} from '../../../services/jollyServices.service';
import { StatusPill, useBookingPalette } from '../../bookings/bookingUi';
import {
  ACCENT,
  Chip,
  FieldLabel,
  IconButton,
  MultilineInput,
  SinglePhotoField,
  TextAction,
  ToggleRow,
  formStyles,
} from './jollyFormUi';

let keySeq = 0;
/** Chiave locale stabile per le righe delle liste modificabili. */
export function newDraftKey(): string {
  keySeq += 1;
  return `k${Date.now().toString(36)}${keySeq}`;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidTime(value: string): boolean {
  return TIME_RE.test(value.trim());
}

/** Formatta la digitazione come HH:MM ("0830" → "08:30"). */
export function formatTimeInput(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

/** Testo prezzo: solo cifre e un separatore decimale. */
export function sanitizeMoneyInput(text: string): string {
  const cleaned = text.replace(/[^\d.,]/g, '').replace('.', ',');
  const first = cleaned.indexOf(',');
  if (first === -1) return cleaned;
  return cleaned.slice(0, first + 1) + cleaned.slice(first + 1).replace(/[.,]/g, '').slice(0, 2);
}

// ──────────────────────────────────────────────────────────────────────────
// Gestione proprietà: competenze ordinate
// ──────────────────────────────────────────────────────────────────────────

export function OrderedSkillsPicker({ selected, onChange }: { selected: string[]; onChange: (skills: string[]) => void }) {
  const p = useBookingPalette();
  const toggle = (skill: string) => {
    onChange(selected.includes(skill) ? selected.filter((s) => s !== skill) : [...selected, skill]);
  };
  const move = (index: number, dir: -1 | 1) => {
    const next = [...selected];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  // Competenze personalizzate già salvate (non nell'elenco predefinito) restano selezionabili
  const options = Array.from(new Set<string>([...PROPERTY_MANAGEMENT_SKILLS, ...selected]));
  return (
    <View>
      <FieldLabel hint="Seleziona e ordina le tue competenze: l'ordine è importante.">Competenze</FieldLabel>
      <View style={styles.chipsWrap}>
        {options.map((skill) => (
          <Chip key={skill} label={skill} selected={selected.includes(skill)} onPress={() => toggle(skill)} />
        ))}
      </View>
      {selected.length > 0 ? (
        <View style={styles.orderList}>
          <FieldLabel>Ordine competenze</FieldLabel>
          {selected.map((skill, index) => (
            <View key={skill} style={[styles.orderRow, { borderColor: p.border }]}>
              <Text style={[styles.orderText, { color: p.text }]} numberOfLines={2}>
                {index + 1}. {skill}
              </Text>
              <IconButton name="arrow-up" label="Sposta su" onPress={() => move(index, -1)} disabled={index === 0} />
              <IconButton
                name="arrow-down"
                label="Sposta giù"
                onPress={() => move(index, 1)}
                disabled={index === selected.length - 1}
              />
              <IconButton name="close" label={`Rimuovi ${skill}`} onPress={() => toggle(skill)} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Farmacista: orari operativi
// ──────────────────────────────────────────────────────────────────────────

const DEFAULT_DAY = { open: '09:00', close: '19:00', closed: false };

export function OperatingHoursEditor({ value, onChange }: { value: OperatingHours; onChange: (value: OperatingHours) => void }) {
  const p = useBookingPalette();
  const update = (day: DayKey, patch: Partial<{ open: string; close: string; closed: boolean }>) => {
    const current = value[day] || DEFAULT_DAY;
    onChange({ ...value, [day]: { ...current, ...patch } });
  };
  return (
    <View>
      {DAY_KEYS.map((day) => {
        const d = value[day] || DEFAULT_DAY;
        return (
          <View key={day} style={[styles.hoursRow, { borderBottomColor: p.border }]}>
            <Text style={[styles.hoursDay, { color: p.text }]}>{DAY_LABELS[day]}</Text>
            <TouchableOpacity
              style={styles.hoursOpenToggle}
              onPress={() => update(day, { closed: !d.closed })}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: !d.closed }}
            >
              <Ionicons name={d.closed ? 'square-outline' : 'checkbox'} size={20} color={d.closed ? p.secondary : ACCENT} />
              <Text style={[styles.hoursOpenText, { color: p.secondary }]}>{d.closed ? 'Chiuso' : 'Aperto'}</Text>
            </TouchableOpacity>
            {!d.closed ? (
              <View style={styles.hoursTimes}>
                <Input
                  value={d.open}
                  onChangeText={(t) => update(day, { open: formatTimeInput(t) })}
                  placeholder="09:00"
                  keyboardType="numbers-and-punctuation"
                  maxLength={5}
                  containerStyle={styles.timeInput}
                  style={!isValidTime(d.open) ? styles.timeInvalid : undefined}
                />
                <Text style={{ color: p.secondary }}>–</Text>
                <Input
                  value={d.close}
                  onChangeText={(t) => update(day, { close: formatTimeInput(t) })}
                  placeholder="19:00"
                  keyboardType="numbers-and-punctuation"
                  maxLength={5}
                  containerStyle={styles.timeInput}
                  style={!isValidTime(d.close) ? styles.timeInvalid : undefined}
                />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Shuttle service
// ──────────────────────────────────────────────────────────────────────────

export interface ShuttleDraft {
  workDays: number[];
  timeSlots: { key: string; start: string; end: string }[];
  routes: { key: string; from: string; to: string }[];
  pricePer10Km: string;
  pricePer10MinWaiting: string;
  carPhotoUrl: string | null;
  driverName: string;
  whatsapp: string;
  idDocUrl: string;
  licenseUrl: string;
  termsAcceptedAt: string | null;
  privacyAcceptedAt: string | null;
  reviewStatus: string | null;
}

export function emptyShuttleDraft(): ShuttleDraft {
  return {
    workDays: [],
    timeSlots: [],
    routes: [],
    pricePer10Km: '',
    pricePer10MinWaiting: '',
    carPhotoUrl: null,
    driverName: '',
    whatsapp: '',
    idDocUrl: '',
    licenseUrl: '',
    termsAcceptedAt: null,
    privacyAcceptedAt: null,
    reviewStatus: null,
  };
}

const REVIEW_LABELS: Record<string, { label: string; tone: 'success' | 'warning' | 'error' }> = {
  approved: { label: 'Documenti approvati', tone: 'success' },
  pending: { label: 'Documenti in revisione', tone: 'warning' },
  rejected: { label: 'Documenti rifiutati', tone: 'error' },
};

export function ShuttleEditor({
  value,
  onChange,
  onBusyChange,
}: {
  value: ShuttleDraft;
  onChange: (value: ShuttleDraft) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const p = useBookingPalette();
  const set = (patch: Partial<ShuttleDraft>) => onChange({ ...value, ...patch });
  const review = value.reviewStatus ? REVIEW_LABELS[value.reviewStatus] : null;

  return (
    <View>
      {review ? (
        <View style={styles.reviewRow}>
          <Text style={[formStyles.hint, { color: p.secondary, marginBottom: 0 }]}>Stato revisione:</Text>
          <StatusPill label={review.label} tone={review.tone} />
        </View>
      ) : null}

      <FieldLabel hint="Giorni in cui lavori (facoltativo)">Giorni</FieldLabel>
      <View style={[styles.chipsWrap, styles.blockGap]}>
        {WORK_DAY_SHORT.map((label, i) => {
          const day = i + 1;
          const selected = value.workDays.includes(day);
          return (
            <Chip
              key={day}
              label={label}
              selected={selected}
              onPress={() =>
                set({
                  workDays: selected
                    ? value.workDays.filter((d) => d !== day)
                    : [...value.workDays, day].sort((a, b) => a - b),
                })
              }
            />
          );
        })}
      </View>

      <FieldLabel hint="Formato HH:MM, es. 08:00 – 12:00">Fasce orarie</FieldLabel>
      {value.timeSlots.map((slot, idx) => (
        <View key={slot.key} style={styles.lineRow}>
          <Input
            value={slot.start}
            onChangeText={(t) =>
              set({ timeSlots: value.timeSlots.map((s, i) => (i === idx ? { ...s, start: formatTimeInput(t) } : s)) })
            }
            placeholder="08:00"
            keyboardType="numbers-and-punctuation"
            maxLength={5}
            containerStyle={styles.flexInput}
            style={slot.start && !isValidTime(slot.start) ? styles.timeInvalid : undefined}
          />
          <Text style={{ color: p.secondary }}>–</Text>
          <Input
            value={slot.end}
            onChangeText={(t) =>
              set({ timeSlots: value.timeSlots.map((s, i) => (i === idx ? { ...s, end: formatTimeInput(t) } : s)) })
            }
            placeholder="12:00"
            keyboardType="numbers-and-punctuation"
            maxLength={5}
            containerStyle={styles.flexInput}
            style={slot.end && !isValidTime(slot.end) ? styles.timeInvalid : undefined}
          />
          <IconButton
            name="trash-outline"
            color={theme.colors.error}
            label="Rimuovi fascia oraria"
            onPress={() => set({ timeSlots: value.timeSlots.filter((_, i) => i !== idx) })}
          />
        </View>
      ))}
      <TextAction
        icon="add-circle-outline"
        label="Aggiungi fascia oraria"
        onPress={() => set({ timeSlots: [...value.timeSlots, { key: newDraftKey(), start: '', end: '' }] })}
        disabled={value.timeSlots.length >= 20}
      />

      <FieldLabel hint="Es. Aeroporto → Centro città">Tratte</FieldLabel>
      {value.routes.map((route, idx) => (
        <View key={route.key} style={styles.lineRow}>
          <Input
            value={route.from}
            onChangeText={(t) => set({ routes: value.routes.map((r, i) => (i === idx ? { ...r, from: t } : r)) })}
            placeholder="Da"
            containerStyle={styles.flexInput}
            maxLength={120}
          />
          <Ionicons name="arrow-forward" size={16} color={p.secondary} />
          <Input
            value={route.to}
            onChangeText={(t) => set({ routes: value.routes.map((r, i) => (i === idx ? { ...r, to: t } : r)) })}
            placeholder="A"
            containerStyle={styles.flexInput}
            maxLength={120}
          />
          <IconButton
            name="trash-outline"
            color={theme.colors.error}
            label="Rimuovi tratta"
            onPress={() => set({ routes: value.routes.filter((_, i) => i !== idx) })}
          />
        </View>
      ))}
      <TextAction
        icon="add-circle-outline"
        label="Aggiungi tratta"
        onPress={() => set({ routes: [...value.routes, { key: newDraftKey(), from: '', to: '' }] })}
        disabled={value.routes.length >= 50}
      />

      <View style={[formStyles.row2, styles.blockGapTop]}>
        <Input
          label="Prezzo ogni 10 km (€)"
          value={value.pricePer10Km}
          onChangeText={(t) => set({ pricePer10Km: sanitizeMoneyInput(t) })}
          keyboardType="decimal-pad"
          placeholder="0,00"
          containerStyle={formStyles.col}
        />
        <Input
          label="Ogni 10 min attesa (€)"
          value={value.pricePer10MinWaiting}
          onChangeText={(t) => set({ pricePer10MinWaiting: sanitizeMoneyInput(t) })}
          keyboardType="decimal-pad"
          placeholder="0,00"
          containerStyle={formStyles.col}
        />
      </View>

      <SinglePhotoField
        label="Foto dell'auto"
        url={value.carPhotoUrl}
        onChange={(url) => set({ carPhotoUrl: url })}
        onBusyChange={onBusyChange}
      />

      <Input
        label="Nome da mostrare"
        value={value.driverName}
        onChangeText={(t) => set({ driverName: t })}
        placeholder="Nome / Ragione sociale"
        maxLength={120}
      />
      <Input
        label="WhatsApp"
        value={value.whatsapp}
        onChangeText={(t) => set({ whatsapp: t })}
        placeholder="+39 333 1234567"
        keyboardType="phone-pad"
        maxLength={40}
      />
      <Input
        label="URL documento d'identità"
        value={value.idDocUrl}
        onChangeText={(t) => set({ idDocUrl: t })}
        placeholder="https://…"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        helperText="Verificato dall'amministrazione"
      />
      <Input
        label="URL patente"
        value={value.licenseUrl}
        onChangeText={(t) => set({ licenseUrl: t })}
        placeholder="https://…"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        helperText="Patente in corso di validità"
      />

      <ToggleRow
        label="Accetto termini e condizioni"
        value={!!value.termsAcceptedAt}
        onValueChange={(v) => set({ termsAcceptedAt: v ? value.termsAcceptedAt || new Date().toISOString() : null })}
      />
      <ToggleRow
        label="Autorizzo il trattamento dei dati nel rispetto della privacy"
        value={!!value.privacyAcceptedAt}
        onValueChange={(v) => set({ privacyAcceptedAt: v ? value.privacyAcceptedAt || new Date().toISOString() : null })}
      />
    </View>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Ristorazione: menu
// ──────────────────────────────────────────────────────────────────────────

export interface MenuItemDraft {
  key: string;
  name: string;
  description: string;
  price: string;
  imageUrl: string | null;
}

export interface MenuCategoryDraft {
  key: string;
  name: string;
  items: MenuItemDraft[];
}

export function MenuEditor({
  categories,
  onChange,
  onBusyChange,
}: {
  categories: MenuCategoryDraft[];
  onChange: (categories: MenuCategoryDraft[]) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const p = useBookingPalette();
  const updateCat = (idx: number, patch: Partial<MenuCategoryDraft>) =>
    onChange(categories.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  const updateItem = (catIdx: number, itemIdx: number, patch: Partial<MenuItemDraft>) =>
    updateCat(catIdx, {
      items: categories[catIdx].items.map((it, j) => (j === itemIdx ? { ...it, ...patch } : it)),
    });

  return (
    <View>
      {categories.map((cat, catIdx) => (
        <View key={cat.key} style={[formStyles.subCard, { borderColor: p.border }]}>
          <View style={styles.lineRow}>
            <Input
              value={cat.name}
              onChangeText={(t) => updateCat(catIdx, { name: t })}
              placeholder="Nome categoria (es. Antipasti)"
              containerStyle={styles.flexInput}
              maxLength={120}
            />
            <IconButton
              name="trash-outline"
              color={theme.colors.error}
              label="Rimuovi categoria"
              onPress={() => onChange(categories.filter((_, i) => i !== catIdx))}
            />
          </View>
          {cat.items.map((item, itemIdx) => (
            <View key={item.key} style={[styles.menuItem, { borderLeftColor: p.border }]}>
              <View style={styles.lineRow}>
                <Input
                  value={item.name}
                  onChangeText={(t) => updateItem(catIdx, itemIdx, { name: t })}
                  placeholder="Nome piatto"
                  containerStyle={styles.flexInput}
                  maxLength={200}
                />
                <Input
                  value={item.price}
                  onChangeText={(t) => updateItem(catIdx, itemIdx, { price: sanitizeMoneyInput(t) })}
                  placeholder="€"
                  keyboardType="decimal-pad"
                  containerStyle={styles.priceInput}
                />
                <IconButton
                  name="close"
                  label="Rimuovi piatto"
                  onPress={() => updateCat(catIdx, { items: cat.items.filter((_, j) => j !== itemIdx) })}
                />
              </View>
              <MultilineInput
                value={item.description}
                onChangeText={(t) => updateItem(catIdx, itemIdx, { description: t })}
                placeholder="Ingredienti / descrizione"
                minHeight={60}
                maxLength={1000}
              />
              <SinglePhotoField
                label="Foto piatto"
                url={item.imageUrl}
                onChange={(url) => updateItem(catIdx, itemIdx, { imageUrl: url })}
                onBusyChange={onBusyChange}
              />
            </View>
          ))}
          <TextAction
            icon="add-circle-outline"
            label="Aggiungi piatto"
            onPress={() =>
              updateCat(catIdx, {
                items: [...cat.items, { key: newDraftKey(), name: '', description: '', price: '', imageUrl: null }],
              })
            }
          />
        </View>
      ))}
      <TextAction
        icon="add-circle-outline"
        label="Aggiungi categoria"
        onPress={() => onChange([...categories, { key: newDraftKey(), name: '', items: [] }])}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs },
  blockGap: { marginBottom: theme.spacing.md },
  blockGapTop: { marginTop: theme.spacing.md },
  orderList: { marginTop: theme.spacing.md },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: 6,
    paddingHorizontal: theme.spacing.sm,
    marginBottom: theme.spacing.xs,
  },
  orderText: { ...theme.typography.subheadline, flex: 1 },
  hoursRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  hoursDay: { ...theme.typography.subheadline, fontWeight: '600', width: 84 },
  hoursOpenToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 82 },
  hoursOpenText: { ...theme.typography.footnote },
  hoursTimes: { flexDirection: 'row', alignItems: 'center', gap: 6, flexGrow: 1 },
  timeInput: { width: 76, marginBottom: 0 },
  timeInvalid: { borderWidth: 1, borderColor: theme.colors.error },
  reviewRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginBottom: theme.spacing.md },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, marginBottom: theme.spacing.sm },
  flexInput: { flex: 1, marginBottom: 0 },
  priceInput: { width: 84, marginBottom: 0 },
  menuItem: { borderLeftWidth: 2, paddingLeft: theme.spacing.sm, marginBottom: theme.spacing.sm },
});
