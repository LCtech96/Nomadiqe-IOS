/**
 * Campi condivisi delle schermate host per i dati della struttura (EditStructure e
 * NewPropertyOnboarding): tipo di struttura, struttura intera / camere con spazi in comune,
 * zone in comune, camere e posti letto, contatore numerico.
 *
 * I valori salvati sono gli stessi del form del sito (app/dashboard/host/properties/[id]/page.tsx):
 * - property_type: enum del DB (apartment | house | b&b | hotel | villa | other)
 * - structure_kind: 'entire' | 'rooms_shared'
 * - shared_zones: etichette italiane salvate così come sono (SHARED_ZONE_CONFIG del sito)
 * - rooms: [{ name, beds, type }] (beds intero ≥ 1, type facoltativo es. "Matrimoniale")
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { PROPERTY_TYPE_DB_VALUES } from '../../constants/propertyOnboarding';
import { propertyTypeLabel } from '../../services/explore.service';
import type { PropertyRoom, StructureKind } from '../../services/properties.service';

/** Colori dei campi (stessi valori delle schermate host vicine). */
export interface HostFieldColors {
  text: string;
  secondary: string;
  card: string;
  border: string;
}

export function useHostFieldColors(): HostFieldColors {
  const { isDark } = useTheme();
  return {
    text: isDark ? theme.colors.dark.label : theme.colors.light.label,
    secondary: isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel,
    card: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)',
    border: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.1)',
  };
}

/** Zone in comune (valori salvati in properties.shared_zones, come il sito). */
export const SHARED_ZONES = [
  'Cucina',
  'Piscina',
  'Giardino',
  'Ristorante',
  'Sala colazione',
  'Terrazza',
  'Soggiorno',
  'Bagno',
  'Palestra',
  'Parcheggio',
  'Lavanderia',
] as const;

export const ROOM_NAME_MAX = 60;
export const ROOM_TYPE_MAX = 40;
export const MAX_BEDS_PER_ROOM = 20;
export const MAX_ROOMS = 50;

/** Camera in modifica (campi sempre presenti). */
export interface RoomDraft {
  name: string;
  beds: number;
  type: string;
}

/** properties.rooms → bozze modificabili. */
export function roomsToDrafts(rooms: readonly PropertyRoom[] | null | undefined): RoomDraft[] {
  if (!Array.isArray(rooms)) return [];
  return rooms
    .filter((r) => r && typeof r === 'object')
    .map((r) => {
      const beds = Math.round(Number(r.beds));
      return {
        name: typeof r.name === 'string' ? r.name : '',
        beds: Number.isFinite(beds) && beds >= 1 ? Math.min(beds, MAX_BEDS_PER_ROOM) : 1,
        type: typeof r.type === 'string' ? r.type : '',
      };
    });
}

/** Bozze → properties.rooms (come AddRoomRow del sito: { name, beds, type }). */
export function draftsToRooms(drafts: readonly RoomDraft[]): PropertyRoom[] {
  return drafts.map((d) => ({
    name: d.name.trim(),
    beds: Math.max(1, Math.round(d.beds) || 1),
    type: d.type.trim(),
  }));
}

/** Ogni camera ha un nome e almeno un posto letto. */
export function roomsAreValid(drafts: readonly RoomDraft[]): boolean {
  return drafts.every((d) => d.name.trim().length > 0 && d.beds >= 1);
}

/** Totale posti letto delle bozze. */
export function totalBeds(drafts: readonly RoomDraft[]): number {
  return drafts.reduce((sum, d) => sum + (d.beds >= 1 ? Math.round(d.beds) : 0), 0);
}

/**
 * Importo facoltativo in euro ("20", "12,50"): '' → null, non valido → undefined.
 */
export function parseOptionalAmount(input: string): number | null | undefined {
  const raw = input.trim().replace(',', '.');
  if (!raw) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 100000 ? value : undefined;
}

// ── Componenti ────────────────────────────────────────────────────────────

function Chip({
  label,
  selected,
  onPress,
  colors,
  accessibilityLabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  colors: HostFieldColors;
  accessibilityLabel?: string;
}) {
  return (
    <TouchableOpacity
      style={[
        styles.chip,
        {
          backgroundColor: selected ? theme.colors.primary.blue : colors.card,
          borderColor: selected ? theme.colors.primary.blue : 'transparent',
        },
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? label}
    >
      <Text style={[styles.chipText, { color: selected ? '#fff' : colors.text }]} numberOfLines={2}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

/** Contatore − valore + (interi). */
export function NumberStepper({
  value,
  onChange,
  min,
  max,
  colors,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  colors: HostFieldColors;
  label?: string;
}) {
  return (
    <View style={styles.stepperControls}>
      <TouchableOpacity
        style={[styles.stepperBtn, value <= min && styles.disabled]}
        onPress={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        accessibilityLabel={label ? `Diminuisci ${label}` : 'Diminuisci'}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      >
        <Ionicons name="remove" size={22} color={colors.secondary} />
      </TouchableOpacity>
      <Text style={[styles.stepperValue, { color: colors.text }]}>{value}</Text>
      <TouchableOpacity
        style={[styles.stepperBtn, value >= max && styles.disabled]}
        onPress={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        accessibilityLabel={label ? `Aumenta ${label}` : 'Aumenta'}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      >
        <Ionicons name="add" size={22} color={colors.secondary} />
      </TouchableOpacity>
    </View>
  );
}

/** Tipo di struttura (enum property_type del sito). */
export function PropertyTypePicker({
  value,
  onChange,
  colors,
}: {
  value: string;
  onChange: (type: string) => void;
  colors: HostFieldColors;
}) {
  return (
    <View style={styles.chipGrid}>
      {PROPERTY_TYPE_DB_VALUES.map((type) => (
        <Chip
          key={type}
          label={propertyTypeLabel(type) ?? type}
          selected={value === type}
          onPress={() => onChange(type)}
          colors={colors}
        />
      ))}
    </View>
  );
}

const KIND_OPTIONS: Array<{ id: StructureKind; title: string; description: string; icon: keyof typeof Ionicons.glyphMap }> = [
  {
    id: 'entire',
    title: 'Struttura intera',
    description: 'Appartamento, casa o villa indipendente: tutta per gli ospiti, nessuna area condivisa.',
    icon: 'home-outline',
  },
  {
    id: 'rooms_shared',
    title: 'Camere con spazi in comune',
    description: 'Mini hotel, B&B o affittacamere: camere private, spazi comuni come cucina, piscina o giardino.',
    icon: 'bed-outline',
  },
];

/** Struttura intera / camere con spazi in comune. */
export function StructureKindPicker({
  value,
  onChange,
  colors,
}: {
  value: StructureKind;
  onChange: (kind: StructureKind) => void;
  colors: HostFieldColors;
}) {
  return (
    <View style={styles.kindList}>
      {KIND_OPTIONS.map((opt) => {
        const selected = value === opt.id;
        return (
          <TouchableOpacity
            key={opt.id}
            style={[
              styles.kindCard,
              {
                backgroundColor: selected ? colors.card : 'transparent',
                borderColor: selected ? theme.colors.primary.blue : colors.border,
              },
            ]}
            onPress={() => onChange(opt.id)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
          >
            <Ionicons name={opt.icon} size={26} color={theme.colors.primary.blue} />
            <View style={styles.kindText}>
              <Text style={[styles.kindTitle, { color: colors.text }]}>{opt.title}</Text>
              <Text style={[styles.kindDesc, { color: colors.secondary }]}>{opt.description}</Text>
            </View>
            {selected ? <Ionicons name="checkmark-circle" size={22} color={theme.colors.primary.blue} /> : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Zone in comune (solo per camere con spazi in comune). Conserva anche valori non in elenco. */
export function SharedZonesPicker({
  value,
  onChange,
  colors,
}: {
  value: string[];
  onChange: (zones: string[]) => void;
  colors: HostFieldColors;
}) {
  const known = SHARED_ZONES as readonly string[];
  const extra = value.filter((z) => !known.includes(z));
  const toggle = (zone: string) => {
    onChange(value.includes(zone) ? value.filter((z) => z !== zone) : [...value, zone]);
  };
  return (
    <View style={styles.chipGrid}>
      {[...known, ...extra].map((zone) => (
        <Chip key={zone} label={zone} selected={value.includes(zone)} onPress={() => toggle(zone)} colors={colors} />
      ))}
    </View>
  );
}

/** Camere e posti letto: nome (obbligatorio), posti letto (≥ 1), tipo facoltativo. */
export function RoomsEditor({
  rooms,
  onChange,
  colors,
}: {
  rooms: RoomDraft[];
  onChange: (rooms: RoomDraft[]) => void;
  colors: HostFieldColors;
}) {
  const update = (index: number, patch: Partial<RoomDraft>) => {
    onChange(rooms.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };
  const remove = (index: number) => onChange(rooms.filter((_, i) => i !== index));
  const add = () => {
    if (rooms.length >= MAX_ROOMS) return;
    onChange([...rooms, { name: `Camera ${rooms.length + 1}`, beds: 1, type: '' }]);
  };
  const beds = totalBeds(rooms);

  return (
    <View>
      {rooms.map((room, index) => {
        const nameMissing = !room.name.trim();
        return (
          <View key={`room-${index}`} style={[styles.roomCard, { backgroundColor: colors.card }]}>
            <View style={styles.roomHeader}>
              <TextInput
                style={[
                  styles.roomNameInput,
                  { color: colors.text, borderColor: nameMissing ? theme.colors.error : colors.border },
                ]}
                value={room.name}
                onChangeText={(v) => update(index, { name: v })}
                placeholder="Nome camera (es. Camera 1)"
                placeholderTextColor={colors.secondary}
                maxLength={ROOM_NAME_MAX}
                accessibilityLabel={`Nome della camera ${index + 1}`}
              />
              <TouchableOpacity
                onPress={() => remove(index)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={`Rimuovi la camera ${index + 1}`}
              >
                <Ionicons name="trash-outline" size={20} color={theme.colors.error} />
              </TouchableOpacity>
            </View>
            <View style={styles.roomRow}>
              <Text style={[styles.roomLabel, { color: colors.secondary }]}>Posti letto</Text>
              <NumberStepper
                value={room.beds}
                onChange={(v) => update(index, { beds: v })}
                min={1}
                max={MAX_BEDS_PER_ROOM}
                colors={colors}
                label="posti letto"
              />
            </View>
            <TextInput
              style={[styles.roomTypeInput, { color: colors.text, borderColor: colors.border }]}
              value={room.type}
              onChangeText={(v) => update(index, { type: v })}
              placeholder="Tipo (facoltativo, es. Matrimoniale)"
              placeholderTextColor={colors.secondary}
              maxLength={ROOM_TYPE_MAX}
              accessibilityLabel={`Tipo della camera ${index + 1}`}
            />
            {nameMissing ? (
              <Text style={[styles.roomError, { color: theme.colors.error }]}>Inserisci il nome della camera.</Text>
            ) : null}
          </View>
        );
      })}

      <TouchableOpacity
        style={[styles.addRoomBtn, { borderColor: theme.colors.primary.blue }, rooms.length >= MAX_ROOMS && styles.disabled]}
        onPress={add}
        disabled={rooms.length >= MAX_ROOMS}
        accessibilityRole="button"
      >
        <Ionicons name="add-circle-outline" size={20} color={theme.colors.primary.blue} />
        <Text style={[styles.addRoomText, { color: theme.colors.primary.blue }]}>Aggiungi camera</Text>
      </TouchableOpacity>

      {rooms.length > 0 ? (
        <Text style={[styles.totalBeds, { color: colors.secondary }]}>
          {rooms.length} {rooms.length === 1 ? 'camera' : 'camere'} · {beds} {beds === 1 ? 'posto letto' : 'posti letto'} in totale
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1 },
  chipText: { ...theme.typography.caption1, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepperBtn: { padding: 4 },
  stepperValue: { ...theme.typography.title3, fontWeight: '700', minWidth: 28, textAlign: 'center' },
  kindList: { gap: 10 },
  kindCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: theme.spacing.md,
    borderRadius: 12,
    borderWidth: 2,
  },
  kindText: { flex: 1 },
  kindTitle: { ...theme.typography.headline, fontWeight: '600', marginBottom: 2 },
  kindDesc: { ...theme.typography.caption1 },
  roomCard: { borderRadius: 12, padding: theme.spacing.md, marginBottom: 10 },
  roomHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  roomNameInput: {
    flex: 1,
    ...theme.typography.body,
    fontWeight: '600',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  roomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  roomLabel: { ...theme.typography.subheadline },
  roomTypeInput: {
    ...theme.typography.subheadline,
    marginTop: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  roomError: { ...theme.typography.caption1, marginTop: 6 },
  addRoomBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  addRoomText: { ...theme.typography.subheadline, fontWeight: '600' },
  totalBeds: { ...theme.typography.caption1, marginTop: 8 },
});
