/**
 * Componenti di form condivisi delle schermate servizi jolly (screens/jolly):
 * card di sezione, controllo segmentato, interruttori, chip, selettore a lista,
 * foglio modale e caricamento foto (POST /api/jolly/upload-service-photo).
 * Colori dal tema tramite useBookingPalette (come le altre schermate del profilo).
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
  Modal,
  ScrollView,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';

import { Input } from '../../../components/ui';
import { theme } from '../../../theme';
import { JollyServicesService, jollyErrorMessage } from '../../../services/jollyServices.service';
import { useBookingPalette } from '../../bookings/bookingUi';

export const ACCENT = theme.colors.primary.blue;

// ──────────────────────────────────────────────────────────────────────────
// Struttura
// ──────────────────────────────────────────────────────────────────────────

export function FormCard({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const p = useBookingPalette();
  return (
    <View style={[styles.card, { backgroundColor: p.card }]}>
      {title ? <Text style={[styles.cardTitle, { color: p.text }]}>{title}</Text> : null}
      {subtitle ? <Text style={[styles.cardSubtitle, { color: p.secondary }]}>{subtitle}</Text> : null}
      {children}
    </View>
  );
}

export function FieldLabel({ children, hint }: { children: React.ReactNode; hint?: string }) {
  const p = useBookingPalette();
  return (
    <View style={styles.fieldLabelWrap}>
      <Text style={[styles.fieldLabel, { color: p.secondary }]}>{children}</Text>
      {hint ? <Text style={[styles.fieldHint, { color: p.secondary }]}>{hint}</Text> : null}
    </View>
  );
}

/** Campo di testo su più righe (Input del design system con altezza libera). */
export function MultilineInput(props: React.ComponentProps<typeof Input> & { minHeight?: number }) {
  const { minHeight = 88, style, ...rest } = props;
  return (
    <Input
      {...rest}
      multiline
      textAlignVertical="top"
      style={[{ height: 'auto', minHeight, paddingTop: 10, paddingBottom: 10 }, style]}
    />
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Controlli
// ──────────────────────────────────────────────────────────────────────────

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const p = useBookingPalette();
  return (
    <View style={[styles.segment, { borderColor: p.border }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <TouchableOpacity
            key={o.value}
            style={[styles.segmentItem, active && { backgroundColor: ACCENT }]}
            onPress={() => !disabled && onChange(o.value)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.segmentText, { color: active ? '#FFFFFF' : p.text }]} numberOfLines={1}>
              {o.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function ToggleRow({
  label,
  hint,
  value,
  onValueChange,
  disabled,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const p = useBookingPalette();
  return (
    <View style={styles.toggleRow}>
      <View style={styles.flex1}>
        <Text style={[styles.toggleLabel, { color: p.text }]}>{label}</Text>
        {hint ? <Text style={[styles.fieldHint, { color: p.secondary }]}>{hint}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ true: ACCENT, false: p.border }}
      />
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  onRemove,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  onRemove?: () => void;
}) {
  const p = useBookingPalette();
  return (
    <TouchableOpacity
      style={[
        styles.chip,
        { borderColor: selected ? ACCENT : p.border, backgroundColor: selected ? `${ACCENT}1F` : 'transparent' },
      ]}
      onPress={onPress}
      disabled={!onPress && !onRemove}
      activeOpacity={0.7}
    >
      <Text style={[styles.chipText, { color: selected ? ACCENT : p.text }]} numberOfLines={1}>
        {label}
      </Text>
      {onRemove ? (
        <TouchableOpacity onPress={onRemove} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={`Rimuovi ${label}`}>
          <Ionicons name="close-circle" size={16} color={p.secondary} />
        </TouchableOpacity>
      ) : null}
    </TouchableOpacity>
  );
}

/** Elenco di testi con campo "Aggiungi" e chip rimovibili (città, paesi, competenze). */
export function ChipListInput({
  label,
  values,
  onChange,
  placeholder,
  maxItems = 30,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  maxItems?: number;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim().slice(0, 80);
    if (!v) return;
    if (values.includes(v)) {
      setDraft('');
      return;
    }
    if (values.length >= maxItems) {
      Alert.alert('Limite raggiunto', `Puoi aggiungere al massimo ${maxItems} voci.`);
      return;
    }
    onChange([...values, v]);
    setDraft('');
  };
  return (
    <View style={styles.block}>
      <FieldLabel>{label}</FieldLabel>
      <View style={styles.inlineRow}>
        <Input
          value={draft}
          onChangeText={setDraft}
          placeholder={placeholder}
          onSubmitEditing={add}
          returnKeyType="done"
          containerStyle={styles.inlineInput}
        />
        <TouchableOpacity style={styles.addBtn} onPress={add} accessibilityLabel={`Aggiungi a ${label}`}>
          <Ionicons name="add" size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
      {values.length > 0 ? (
        <View style={styles.chipsWrap}>
          {values.map((v) => (
            <Chip key={v} label={v} onRemove={() => onChange(values.filter((x) => x !== v))} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Modali
// ──────────────────────────────────────────────────────────────────────────

/** Foglio modale a pagina (iOS pageSheet) con titolo e pulsante di chiusura. */
export function SheetModal({
  visible,
  title,
  onClose,
  children,
  footer,
  scroll = true,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  scroll?: boolean;
}) {
  const p = useBookingPalette();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.flex1, { backgroundColor: p.bg }]} edges={['top', 'bottom']}>
        <View style={[styles.sheetHeader, { borderBottomColor: p.border }]}>
          <Text style={[styles.sheetTitle, { color: p.text }]} numberOfLines={1}>
            {title}
          </Text>
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Chiudi">
            <Ionicons name="close" size={26} color={p.text} />
          </TouchableOpacity>
        </View>
        <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {scroll ? (
            <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          ) : (
            <View style={[styles.flex1, styles.sheetBodyFlat]}>{children}</View>
          )}
          {footer ? <View style={[styles.sheetFooter, { borderTopColor: p.border }]}>{footer}</View> : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export interface PickerOption {
  value: string;
  label: string;
  hint?: string;
}

/** Campo che apre un elenco di opzioni (al posto dei <select> del sito). */
export function SelectField({
  label,
  value,
  options,
  onChange,
  placeholder = 'Seleziona',
  disabled,
}: {
  label: string;
  value: string | null;
  options: PickerOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const p = useBookingPalette();
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  return (
    <View style={styles.block}>
      <FieldLabel>{label}</FieldLabel>
      <TouchableOpacity
        style={[styles.selectBox, { borderColor: p.border, opacity: disabled ? 0.6 : 1 }]}
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Text style={[styles.selectText, { color: selected ? p.text : p.secondary }]} numberOfLines={1}>
          {selected ? selected.label : placeholder}
        </Text>
        {disabled ? null : <Ionicons name="chevron-down" size={18} color={p.secondary} />}
      </TouchableOpacity>
      <SheetModal visible={open} title={label} onClose={() => setOpen(false)}>
        {options.map((o) => {
          const active = o.value === value;
          return (
            <TouchableOpacity
              key={o.value || '__none'}
              style={[styles.optionRow, { borderBottomColor: p.border }]}
              onPress={() => {
                onChange(o.value);
                setOpen(false);
              }}
            >
              <View style={styles.flex1}>
                <Text style={[styles.optionText, { color: p.text }]}>{o.label}</Text>
                {o.hint ? <Text style={[styles.fieldHint, { color: p.secondary }]}>{o.hint}</Text> : null}
              </View>
              {active ? <Ionicons name="checkmark-circle" size={22} color={ACCENT} /> : null}
            </TouchableOpacity>
          );
        })}
      </SheetModal>
    </View>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Foto
// ──────────────────────────────────────────────────────────────────────────

/** Sceglie e carica fino a `limit` foto; restituisce gli URL caricati (mostra gli errori). */
export async function pickAndUploadPhotos(limit: number): Promise<string[]> {
  if (limit <= 0) return [];
  let assets: Awaited<ReturnType<typeof JollyServicesService.pickImages>> = [];
  try {
    assets = await JollyServicesService.pickImages(limit);
  } catch {
    Alert.alert('Errore', 'Impossibile aprire la galleria. Controlla i permessi delle foto.');
    return [];
  }
  const urls: string[] = [];
  for (const asset of assets) {
    try {
      urls.push(await JollyServicesService.uploadServicePhoto(asset));
    } catch (err) {
      Alert.alert('Caricamento non riuscito', jollyErrorMessage(err, 'Impossibile caricare la foto.'));
      break;
    }
  }
  return urls;
}

/** Galleria di foto con rimozione e "Aggiungi foto" (la prima può essere la copertina). */
export function PhotoGalleryField({
  label,
  hint,
  urls,
  onChange,
  max,
  coverFirst,
  onBusyChange,
}: {
  label: string;
  hint?: string;
  urls: string[];
  onChange: (urls: string[]) => void;
  max: number;
  coverFirst?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const p = useBookingPalette();
  const [busy, setBusy] = useState(false);
  const remaining = Math.max(0, max - urls.length);

  const add = async () => {
    if (busy || remaining <= 0) return;
    setBusy(true);
    onBusyChange?.(true);
    try {
      const added = await pickAndUploadPhotos(remaining);
      if (added.length > 0) onChange([...urls, ...added].slice(0, max));
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  };

  return (
    <View style={styles.block}>
      <FieldLabel hint={hint}>{`${label} (${urls.length}/${max})`}</FieldLabel>
      {urls.length > 0 ? (
        <View style={styles.photoGrid}>
          {urls.map((url, idx) => (
            <View key={`${url}-${idx}`} style={[styles.photoCell, { backgroundColor: p.border }]}>
              <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="cover" />
              <TouchableOpacity
                style={styles.photoRemove}
                onPress={() => onChange(urls.filter((_, i) => i !== idx))}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                accessibilityLabel="Rimuovi foto"
              >
                <Ionicons name="close" size={14} color="#FFFFFF" />
              </TouchableOpacity>
              {coverFirst && idx === 0 ? (
                <View style={styles.coverBadge}>
                  <Text style={styles.coverBadgeText}>Copertina</Text>
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {remaining > 0 ? (
        <TouchableOpacity
          style={[styles.photoAddBtn, { borderColor: p.border }]}
          onPress={() => void add()}
          disabled={busy}
          accessibilityRole="button"
        >
          {busy ? (
            <ActivityIndicator size="small" color={ACCENT} />
          ) : (
            <Ionicons name="image-outline" size={18} color={ACCENT} />
          )}
          <Text style={[styles.photoAddText, { color: ACCENT }]}>{busy ? 'Caricamento foto…' : 'Aggiungi foto'}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** Una sola foto (es. foto auto, foto piatto, immagine prodotto). */
export function SinglePhotoField({
  label,
  url,
  onChange,
  onBusyChange,
}: {
  label: string;
  url: string | null;
  onChange: (url: string | null) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const p = useBookingPalette();
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    if (busy) return;
    setBusy(true);
    onBusyChange?.(true);
    try {
      const [first] = await pickAndUploadPhotos(1);
      if (first) onChange(first);
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  };
  return (
    <View style={styles.block}>
      <FieldLabel>{label}</FieldLabel>
      <View style={styles.inlineRow}>
        <View style={[styles.singlePhoto, { backgroundColor: p.border }]}>
          {url ? (
            <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <Ionicons name="image-outline" size={22} color={p.secondary} />
          )}
        </View>
        <TouchableOpacity
          style={[styles.photoAddBtn, styles.flex1, { borderColor: p.border, marginTop: 0 }]}
          onPress={() => void pick()}
          disabled={busy}
        >
          {busy ? <ActivityIndicator size="small" color={ACCENT} /> : <Ionicons name="camera-outline" size={18} color={ACCENT} />}
          <Text style={[styles.photoAddText, { color: ACCENT }]}>
            {busy ? 'Caricamento…' : url ? 'Cambia foto' : 'Scegli foto'}
          </Text>
        </TouchableOpacity>
        {url && !busy ? (
          <TouchableOpacity onPress={() => onChange(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Rimuovi foto">
            <Ionicons name="trash-outline" size={20} color={theme.colors.error} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

/** Pulsante icona piccolo (sposta su/giù, elimina). */
export function IconButton({
  name,
  onPress,
  color,
  disabled,
  label,
}: {
  name: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  color?: string;
  disabled?: boolean;
  label: string;
}) {
  const p = useBookingPalette();
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[styles.iconBtn, { opacity: disabled ? 0.35 : 1 }]}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={name} size={20} color={color ?? p.text} />
    </TouchableOpacity>
  );
}

/** Pulsante testuale con icona (es. "Aggiungi categoria"). */
export function TextAction({
  icon,
  label,
  onPress,
  color = ACCENT,
  disabled,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity style={[styles.textAction, { opacity: disabled ? 0.5 : 1 }]} onPress={onPress} disabled={disabled}>
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.textActionLabel, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export const formStyles = StyleSheet.create({
  row2: { flexDirection: 'row', gap: theme.spacing.sm },
  col: { flex: 1 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: theme.spacing.md },
  subCard: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  subCardHeader: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, marginBottom: theme.spacing.sm },
  subCardTitle: { ...theme.typography.subheadline, fontWeight: '600', flex: 1 },
  hint: { ...theme.typography.footnote, marginBottom: theme.spacing.sm },
});

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  card: { borderRadius: theme.borderRadius.xl, padding: theme.spacing.lg, marginBottom: theme.spacing.md },
  cardTitle: { ...theme.typography.headline, marginBottom: theme.spacing.xs },
  cardSubtitle: { ...theme.typography.footnote, marginBottom: theme.spacing.md },
  block: { marginBottom: theme.spacing.md },
  fieldLabelWrap: { marginBottom: theme.spacing.xs },
  fieldLabel: { ...theme.typography.subheadline, fontWeight: '500' },
  fieldHint: { ...theme.typography.caption1, marginTop: 2 },
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: theme.borderRadius.button, overflow: 'hidden' },
  segmentItem: { flex: 1, paddingVertical: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  segmentText: { ...theme.typography.footnote, fontWeight: '600' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, paddingVertical: theme.spacing.xs, marginBottom: theme.spacing.sm },
  toggleLabel: { ...theme.typography.body },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: theme.borderRadius.full,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
    maxWidth: '100%',
  },
  chipText: { ...theme.typography.footnote, fontWeight: '500', flexShrink: 1 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs, marginTop: theme.spacing.xs },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  inlineInput: { flex: 1, marginBottom: 0 },
  addBtn: {
    width: 44,
    height: 44,
    borderRadius: theme.borderRadius.button,
    backgroundColor: ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetTitle: { ...theme.typography.headline, fontWeight: '700', flex: 1, marginRight: theme.spacing.md },
  sheetBody: { padding: theme.spacing.screenPadding, paddingBottom: 48 },
  sheetBodyFlat: { paddingHorizontal: theme.spacing.screenPadding, paddingTop: theme.spacing.md },
  sheetFooter: { padding: theme.spacing.screenPadding, borderTopWidth: StyleSheet.hairlineWidth },
  selectBox: {
    height: 44,
    borderWidth: 1,
    borderRadius: theme.borderRadius.button,
    paddingHorizontal: theme.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectText: { ...theme.typography.body, flex: 1, marginRight: theme.spacing.sm },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: theme.spacing.md,
  },
  optionText: { ...theme.typography.body },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs },
  photoCell: { width: 76, height: 76, borderRadius: theme.borderRadius.md, overflow: 'hidden' },
  photoRemove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverBadge: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  coverBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '600' },
  photoAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: theme.borderRadius.button,
    height: 44,
    marginTop: theme.spacing.sm,
  },
  photoAddText: { ...theme.typography.subheadline, fontWeight: '600' },
  singlePhoto: {
    width: 56,
    height: 56,
    borderRadius: theme.borderRadius.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtn: { padding: 4 },
  textAction: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: theme.spacing.sm },
  textActionLabel: { ...theme.typography.subheadline, fontWeight: '600' },
});
