/**
 * Pacchetti / tour di un servizio esperienze (barca/quad), porting della sezione pacchetti di
 * app/dashboard/manager/services/[id]/page.tsx: titolo, standard/custom, prezzo, descrizione,
 * fasce orarie, max persone, listino per numero di persone (migration 167), pubblicato/bozza
 * e fino a 6 foto per pacchetto. In modifica ogni pacchetto conserva il suo id
 * (update-service lo aggiorna in place: restano date chiuse e link del pacchetto).
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

import { Input } from '../../../components/ui';
import { theme } from '../../../theme';
import { MAX_PACKAGE_PHOTOS } from '../../../services/jollyServices.service';
import { useBookingPalette } from '../../bookings/bookingUi';
import {
  FieldLabel,
  IconButton,
  MultilineInput,
  PhotoGalleryField,
  SegmentedControl,
  TextAction,
  ToggleRow,
  formStyles,
} from './jollyFormUi';
import { newDraftKey, sanitizeMoneyInput } from './ServiceTypeEditors';

export interface PriceTierDraft {
  key: string;
  guests: string;
  price: string;
}

export interface PackageDraft {
  key: string;
  /** id del pacchetto esistente (null = nuovo) */
  id: string | null;
  title: string;
  packageType: 'standard' | 'custom';
  price: string;
  description: string;
  timeSlots: string;
  maxParticipants: string;
  tiers: PriceTierDraft[];
  photoUrls: string[];
  isPublished: boolean;
}

export function emptyPackageDraft(): PackageDraft {
  return {
    key: newDraftKey(),
    id: null,
    title: '',
    packageType: 'standard',
    price: '',
    description: '',
    timeSlots: '',
    maxParticipants: '',
    tiers: [],
    photoUrls: [],
    isPublished: true,
  };
}

function PriceTiersEditor({
  tiers,
  currency,
  onChange,
}: {
  tiers: PriceTierDraft[];
  currency: string;
  onChange: (tiers: PriceTierDraft[]) => void;
}) {
  const p = useBookingPalette();
  const update = (idx: number, patch: Partial<PriceTierDraft>) =>
    onChange(tiers.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  const add = () => {
    const last = tiers[tiers.length - 1];
    const next = last ? (parseInt(last.guests, 10) || 0) + 1 : 1;
    onChange([...tiers, { key: newDraftKey(), guests: String(next), price: '' }]);
  };
  return (
    <View style={[styles.tiersBox, { borderColor: p.border }]}>
      <FieldLabel hint="Facoltativo: prezzo diverso in base al numero di persone. Se lo compili, il prezzo del pacchetto diventa il più basso del listino e il massimo di persone l'ultimo scaglione.">
        Prezzo per numero di persone
      </FieldLabel>
      {tiers.map((tier, idx) => (
        <View key={tier.key} style={styles.tierRow}>
          <Input
            value={tier.guests}
            onChangeText={(t) => update(idx, { guests: t.replace(/\D/g, '').slice(0, 3) })}
            keyboardType="number-pad"
            placeholder="1"
            containerStyle={styles.tierGuests}
            accessibilityLabel="Numero di persone"
          />
          <Text style={[styles.tierSuffix, { color: p.secondary }]}>pers.</Text>
          <Input
            value={tier.price}
            onChangeText={(t) => update(idx, { price: sanitizeMoneyInput(t) })}
            keyboardType="decimal-pad"
            placeholder="0,00"
            containerStyle={styles.tierPrice}
            accessibilityLabel="Prezzo"
          />
          <Text style={[styles.tierSuffix, { color: p.secondary }]}>{currency}</Text>
          <IconButton
            name="trash-outline"
            color={theme.colors.error}
            label="Rimuovi scaglione"
            onPress={() => onChange(tiers.filter((_, i) => i !== idx))}
          />
        </View>
      ))}
      <TextAction icon="add-circle-outline" label="Aggiungi scaglione" onPress={add} />
    </View>
  );
}

export function ExperiencePackagesEditor({
  packages,
  currency,
  onChange,
  onBusyChange,
}: {
  packages: PackageDraft[];
  currency: string;
  onChange: (packages: PackageDraft[]) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const p = useBookingPalette();
  const update = (idx: number, patch: Partial<PackageDraft>) =>
    onChange(packages.map((pkg, i) => (i === idx ? { ...pkg, ...patch } : pkg)));
  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= packages.length) return;
    const next = [...packages];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange(next);
  };

  return (
    <View>
      <Text style={[formStyles.hint, { color: p.secondary }]}>
        Crea più pacchetti (tour standard e custom), ognuno con il suo titolo e prezzo. Solo i pacchetti pubblicati
        sono visibili a chi prenota dal tuo profilo.
      </Text>
      {packages.map((pkg, idx) => (
        <View key={pkg.key} style={[formStyles.subCard, { borderColor: p.border }]}>
          <View style={formStyles.subCardHeader}>
            <Text style={[formStyles.subCardTitle, { color: p.text }]} numberOfLines={1}>
              {pkg.title.trim() || `Pacchetto ${idx + 1}`}
            </Text>
            <IconButton name="arrow-up" label="Sposta su" onPress={() => move(idx, -1)} disabled={idx === 0} />
            <IconButton
              name="arrow-down"
              label="Sposta giù"
              onPress={() => move(idx, 1)}
              disabled={idx === packages.length - 1}
            />
            <IconButton
              name="trash-outline"
              color={theme.colors.error}
              label="Rimuovi pacchetto"
              onPress={() => onChange(packages.filter((_, i) => i !== idx))}
            />
          </View>
          <Input
            label="Titolo *"
            value={pkg.title}
            onChangeText={(t) => update(idx, { title: t })}
            placeholder="Es. Tour standard 4 ore"
            maxLength={150}
          />
          <View style={styles.block}>
            <SegmentedControl
              options={[
                { value: 'standard', label: 'Standard' },
                { value: 'custom', label: 'Custom' },
              ]}
              value={pkg.packageType}
              onChange={(v) => update(idx, { packageType: v })}
            />
          </View>
          <View style={formStyles.row2}>
            <Input
              label={`Prezzo (${currency})${pkg.tiers.length ? '' : ' *'}`}
              value={pkg.price}
              onChangeText={(t) => update(idx, { price: sanitizeMoneyInput(t) })}
              keyboardType="decimal-pad"
              placeholder="0,00"
              containerStyle={formStyles.col}
            />
            <Input
              label="Max persone"
              value={pkg.maxParticipants}
              onChangeText={(t) => update(idx, { maxParticipants: t.replace(/\D/g, '').slice(0, 3) })}
              keyboardType="number-pad"
              placeholder="Es. 8"
              containerStyle={formStyles.col}
            />
          </View>
          <MultilineInput
            label="Descrizione"
            value={pkg.description}
            onChangeText={(t) => update(idx, { description: t })}
            placeholder="Es. giro dell'isola, carburante incluso"
            minHeight={64}
            maxLength={2000}
          />
          <Input
            label="Fasce orarie del pacchetto"
            value={pkg.timeSlots}
            onChangeText={(t) => update(idx, { timeSlots: t })}
            placeholder="Facoltativo, es. 9:00–13:00"
            maxLength={200}
          />
          <PriceTiersEditor tiers={pkg.tiers} currency={currency} onChange={(tiers) => update(idx, { tiers })} />
          <PhotoGalleryField
            label="Foto del pacchetto"
            urls={pkg.photoUrls}
            onChange={(photoUrls) => update(idx, { photoUrls })}
            max={MAX_PACKAGE_PHOTOS}
            onBusyChange={onBusyChange}
          />
          <ToggleRow
            label={pkg.isPublished ? 'Pubblicato' : 'Bozza (nascosto)'}
            hint="Solo i pacchetti pubblicati sono prenotabili"
            value={pkg.isPublished}
            onValueChange={(v) => update(idx, { isPublished: v })}
          />
        </View>
      ))}
      <TextAction
        icon="add-circle-outline"
        label="Aggiungi pacchetto"
        onPress={() => onChange([...packages, emptyPackageDraft()])}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginBottom: theme.spacing.md },
  tiersBox: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  tierRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: theme.spacing.xs },
  tierGuests: { width: 58, marginBottom: 0 },
  tierPrice: { flex: 1, marginBottom: 0 },
  tierSuffix: { ...theme.typography.footnote },
});
