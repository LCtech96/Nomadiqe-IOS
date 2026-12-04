/**
 * Spiegazione della cauzione al momento del pagamento (copia obbligatoria SPEC §6.6, D2):
 *   "Per confermare la collaborazione paghi {fee} di quota di servizio (non rimborsabile) e
 *    {deposit} di cauzione. È solo una cauzione: se consegni i contenuti concordati entro il
 *    {deadline}, ti viene restituita sulla stessa carta."
 *   + tempi del rimborso + avviso sulla consegna mancata.
 * La seconda frase ("È solo una cauzione…") è in grassetto, come sul sito.
 */

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { formatEuroCents, useRevenueI18n } from '../../i18n/revenue';
import { formatCollabPayDate } from '../../services/collabPayments.service';
import { useBookingPalette } from '../../screens/bookings/bookingUi';

export interface DepositExplainerProps {
  feeCents: number;
  depositCents: number;
  /** scadenza della consegna (effettiva o prevista); senza data si mostra "—" */
  deadlineAt: string | null;
  autoConfirmDays: number;
  /** senza tempi del rimborso e avviso (es. nelle anteprime) */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Divide il testo alla prima frase che inizia dopo ". " (la seconda va in grassetto). */
function splitFirstSentence(text: string): [string, string] {
  const idx = text.indexOf('. ');
  if (idx < 0) return [text, ''];
  return [text.slice(0, idx + 1), text.slice(idx + 1)];
}

export function DepositExplainer({
  feeCents,
  depositCents,
  deadlineAt,
  autoConfirmDays,
  compact = false,
  style,
}: DepositExplainerProps) {
  const { t, locale } = useRevenueI18n();
  const p = useBookingPalette();
  const fee = formatEuroCents(feeCents, locale);
  const hasDeposit = depositCents > 0;

  if (!hasDeposit) {
    return (
      <View style={[styles.wrap, style]}>
        <Text style={[styles.body, { color: p.text }]}>{t('collab.paymentBodyFeeOnly', { fee })}</Text>
      </View>
    );
  }

  const body = t('collab.paymentBody', {
    fee,
    deposit: formatEuroCents(depositCents, locale),
    deadline: formatCollabPayDate(deadlineAt, locale),
  });
  const [first, rest] = splitFirstSentence(body);

  return (
    <View style={[styles.wrap, style]}>
      <Text style={[styles.body, { color: p.text }]}>
        {first}
        {rest ? <Text style={styles.bold}>{rest}</Text> : null}
      </Text>
      {!compact ? (
        <>
          <View style={styles.line}>
            <Ionicons name="time-outline" size={16} color={p.secondary} style={styles.icon} />
            <Text style={[styles.small, { color: p.secondary }]}>
              {t('collab.refundTiming', { autoConfirmDays: autoConfirmDays > 0 ? autoConfirmDays : 7 })}
            </Text>
          </View>
          <View style={styles.line}>
            <Ionicons name="alert-circle-outline" size={16} color={theme.colors.warning} style={styles.icon} />
            <Text style={[styles.small, { color: p.text }]}>{t('collab.missWarning')}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: theme.spacing.sm },
  body: { ...theme.typography.subheadline },
  bold: { fontWeight: '700' },
  line: { flexDirection: 'row', alignItems: 'flex-start', marginTop: theme.spacing.sm },
  icon: { marginRight: 6, marginTop: 1 },
  small: { ...theme.typography.footnote, flex: 1 },
});

export default DepositExplainer;
