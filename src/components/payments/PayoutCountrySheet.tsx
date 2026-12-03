/**
 * Scelta del paese del nuovo account Stripe Connect (SPEC §11 P4, §10 #41).
 * I paesi arrivano da GET /api/stripe/connect-status (connect.allowed_countries); il sito
 * rivalida comunque `country` in POST /api/stripe/create-connect-account.
 * Foglio nativo (Modal pageSheet), nessun modulo nuovo.
 */

import React from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { useRevenueT, type RevenueKey, type RevenueT } from '../../i18n/revenue';

export interface PayoutCountrySheetProps {
  visible: boolean;
  /** Codici ISO a 2 lettere ammessi (ordine del sito). */
  countries: readonly string[];
  /** Paese evidenziato (default del sito o scelta precedente). */
  selected?: string | null;
  onSelect: (country: string) => void;
  onClose: () => void;
}

const COUNTRY_KEYS: Record<string, RevenueKey> = {
  IT: 'payouts.countryIT',
  ES: 'payouts.countryES',
  FR: 'payouts.countryFR',
  DE: 'payouts.countryDE',
  PT: 'payouts.countryPT',
  GR: 'payouts.countryGR',
  HR: 'payouts.countryHR',
  AT: 'payouts.countryAT',
  NL: 'payouts.countryNL',
  BE: 'payouts.countryBE',
  IE: 'payouts.countryIE',
  MT: 'payouts.countryMT',
  CY: 'payouts.countryCY',
  SI: 'payouts.countrySI',
  LU: 'payouts.countryLU',
};

/** Nome del paese nella lingua dei testi ricavi (codice se non in elenco). */
export function payoutCountryName(t: RevenueT, code: string): string {
  const key = COUNTRY_KEYS[code];
  return key ? t(key) : code;
}

export function PayoutCountrySheet({ visible, countries, selected, onSelect, onClose }: PayoutCountrySheetProps) {
  const t = useRevenueT();
  const { isDark } = useTheme();
  const bg = isDark ? theme.colors.dark.background : theme.colors.light.background;
  const text = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const border = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.container, { backgroundColor: bg }]} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: text }]}>{t('payouts.countrySheetTitle')}</Text>
          <TouchableOpacity
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('payouts.countryClose')}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="close" size={26} color={text} />
          </TouchableOpacity>
        </View>
        <Text style={[styles.hint, { color: secondary }]}>{t('payouts.countryHint')}</Text>
        <FlatList
          data={countries as string[]}
          keyExtractor={(item) => item}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => {
            const active = item === selected;
            return (
              <TouchableOpacity
                onPress={() => onSelect(item)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.row, { borderBottomColor: border }]}
              >
                <Text style={[styles.rowText, { color: text }]}>{payoutCountryName(t, item)}</Text>
                {active ? <Ionicons name="checkmark" size={22} color={theme.colors.primary.blue} /> : null}
              </TouchableOpacity>
            );
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  title: { ...theme.typography.headline, flex: 1 },
  hint: {
    ...theme.typography.footnote,
    paddingHorizontal: theme.spacing.screenPadding,
    marginTop: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  list: { paddingHorizontal: theme.spacing.screenPadding, paddingBottom: 32 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowText: { ...theme.typography.body },
});

export default PayoutCountrySheet;
