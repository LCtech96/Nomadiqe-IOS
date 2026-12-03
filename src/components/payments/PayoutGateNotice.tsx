/**
 * Avviso "pagamenti online non ancora attivi" (SPEC §11 P4, §10 #12): spiega cosa manca per
 * incassare con Stripe a partire da `missing` di GET /api/stripe/connect-status (o di
 * getPayoutReadiness lato sito). Usato dalla card Pagamenti e da P3 (HostAcceptSheet).
 *
 *   <PayoutGateNotice missing={status.missing} approvalStatus={status.approvalStatus}
 *                     actionLabel="Configura pagamenti" onAction={openPayouts} />
 *
 * Con `missing` vuoto non mostra nulla.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { useRevenueT, type RevenueKey } from '../../i18n/revenue';
import type { PayoutApprovalStatus, PayoutMissing } from '../../services/payouts.service';

export interface PayoutGateNoticeProps {
  /** `missing` del sito; valori sconosciuti ignorati. */
  missing: readonly PayoutMissing[] | readonly string[];
  /** Per il testo dell'approvazione (in revisione / non approvata). */
  approvalStatus?: PayoutApprovalStatus;
  /** Titolo sopra l'elenco (default "Pagamenti online non ancora attivi"); null per nasconderlo. */
  title?: string | null;
  /** Azione facoltativa (es. "Configura pagamenti"). */
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

const MISSING_ORDER: readonly PayoutMissing[] = ['approval', 'account', 'details', 'charges', 'payouts'];

function messageKey(item: PayoutMissing, approvalStatus: PayoutApprovalStatus | undefined): RevenueKey {
  switch (item) {
    case 'approval':
      if (approvalStatus === 'pending') return 'payouts.missingApprovalPending';
      if (approvalStatus === 'rejected') return 'payouts.missingApprovalRejected';
      return 'payouts.missingApproval';
    case 'account':
      return 'payouts.missingAccount';
    case 'details':
      return 'payouts.missingDetails';
    case 'charges':
      return 'payouts.missingCharges';
    case 'payouts':
      return 'payouts.missingPayouts';
  }
}

export function PayoutGateNotice({ missing, approvalStatus, title, actionLabel, onAction, style }: PayoutGateNoticeProps) {
  const t = useRevenueT();
  const { isDark } = useTheme();
  const given: readonly string[] = missing;
  const items = MISSING_ORDER.filter((m) => given.includes(m));
  if (items.length === 0) return null;

  // Finché manca l'approvazione o l'account, gli altri punti non sono ancora azionabili.
  const shown: PayoutMissing[] = items.includes('approval')
    ? ['approval']
    : items.includes('account')
      ? ['account']
      : items;

  const color = theme.colors.warning;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const heading = title === undefined ? t('payouts.gateTitle') : title;

  return (
    <View
      style={[styles.box, { backgroundColor: `${color}14`, borderColor: `${color}44` }, style]}
      accessibilityRole="summary"
    >
      <View style={styles.row}>
        <Ionicons name="alert-circle-outline" size={18} color={color} style={styles.icon} />
        <View style={styles.body}>
          {heading ? <Text style={[styles.title, { color: textColor }]}>{heading}</Text> : null}
          {shown.map((item) => (
            <Text key={item} style={[styles.text, { color: textColor }]}>
              {t(messageKey(item, approvalStatus))}
            </Text>
          ))}
          {actionLabel && onAction ? (
            <TouchableOpacity
              onPress={onAction}
              accessibilityRole="button"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.action}
            >
              <Text style={[styles.actionText, { color: theme.colors.primary.blue }]}>{actionLabel}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginTop: theme.spacing.md,
  },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  icon: { marginRight: theme.spacing.sm, marginTop: 1 },
  body: { flex: 1 },
  title: { ...theme.typography.subheadline, fontWeight: '600', marginBottom: 2 },
  text: { ...theme.typography.footnote, marginTop: 2 },
  action: { marginTop: theme.spacing.sm, alignSelf: 'flex-start' },
  actionText: { ...theme.typography.subheadline, fontWeight: '600' },
});

export default PayoutGateNotice;
