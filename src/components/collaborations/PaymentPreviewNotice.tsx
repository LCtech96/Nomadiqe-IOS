/**
 * Avviso prima dell'impegno (SPEC §6.6, step 1 e step 2):
 * "Se la collaborazione viene confermata, pagherai {fee} di quota di servizio e circa
 * {deposit} di cauzione rimborsabile ({nights} notti)."
 *
 * Due modi d'uso:
 *  - `preview` (il `paymentPreview` del dettaglio) → mostrato così com'è;
 *  - `hostId` (richiesta creator → host, CollaborationRequestSheet di P11) →
 *    GET /api/collaborations/payment-preview?targetId=&startDate=&endDate= (con un breve ritardo).
 * Non mostra nulla quando quota e cauzione non si applicano (impostazioni di default: spente)
 * o se la richiesta fallisce: l'avviso non blocca mai la richiesta.
 */

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { formatEuroCents, useRevenueI18n } from '../../i18n/revenue';
import { getCollabPaymentPreview, type CollabPaymentPreview } from '../../services/collabPayments.service';
import { useBookingPalette } from '../../screens/bookings/bookingUi';

export interface PaymentPreviewNoticeProps {
  /** Creator che invia la richiesta (facoltativo: il server usa sempre l'utente della sessione) */
  creatorId?: string | null;
  /** Host destinatario della richiesta (modo "richiesta": la collaborazione non esiste ancora) */
  hostId?: string | null;
  /** Date del soggiorno "YYYY-MM-DD" (senza date la cauzione si mostra per unità di notti) */
  startDate?: string | null;
  endDate?: string | null;
  /** Anteprima già disponibile (paymentPreview del dettaglio) */
  preview?: CollabPaymentPreview | null;
  style?: StyleProp<ViewStyle>;
}

export function PaymentPreviewNotice({ hostId, startDate, endDate, preview, style }: PaymentPreviewNoticeProps) {
  const [fetched, setFetched] = useState<CollabPaymentPreview | null>(null);
  const shouldFetch = preview === undefined && !!hostId;

  useEffect(() => {
    if (!shouldFetch || !hostId) {
      setFetched(null);
      return undefined;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      getCollabPaymentPreview({
        hostId,
        startDate: startDate && endDate ? startDate : null,
        endDate: startDate && endDate ? endDate : null,
        signal: ctrl.signal,
      })
        .then((p) => {
          if (!cancelled) setFetched(p);
        })
        .catch(() => {
          if (!cancelled) setFetched(null);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [shouldFetch, hostId, startDate, endDate]);

  const data = preview !== undefined ? preview : fetched;
  return <PaymentPreviewText preview={data} style={style} />;
}

/** Solo il testo dell'avviso, da un'anteprima già disponibile. */
export function PaymentPreviewText({
  preview,
  style,
}: {
  preview: CollabPaymentPreview | null;
  style?: StyleProp<ViewStyle>;
}) {
  const { t, locale } = useRevenueI18n();
  const p = useBookingPalette();
  if (!preview || !preview.applies) return null;
  const unit = preview.depositUnitCents ?? 0;
  if (preview.feeCents <= 0 && preview.depositCents <= 0 && unit <= 0) return null;

  const fee = formatEuroCents(preview.feeCents, locale);
  let text: string;
  if (preview.depositCents > 0 && preview.nights > 0) {
    text = t('collab.disclosure', {
      fee,
      deposit: formatEuroCents(preview.depositCents, locale),
      nights: preview.nights,
    });
  } else if (preview.nights <= 0 && unit > 0) {
    text = t('collab.disclosureNoDates', {
      fee,
      deposit: formatEuroCents(unit, locale),
      nightsPerUnit: preview.depositNightsPerUnit && preview.depositNightsPerUnit > 0 ? preview.depositNightsPerUnit : 2,
    });
  } else {
    text = t('collab.disclosureFeeOnly', { fee });
  }
  const hasDeposit = preview.depositCents > 0 || unit > 0;
  const color = theme.colors.primary.blue;

  return (
    <View
      style={[styles.box, { backgroundColor: `${color}14`, borderColor: `${color}44` }, style]}
      accessibilityRole="text"
    >
      <Ionicons name="information-circle-outline" size={18} color={color} style={styles.icon} />
      <View style={styles.body}>
        <Text style={[styles.text, { color: p.text }]}>{text}</Text>
        {hasDeposit ? (
          <Text style={[styles.hint, { color: p.secondary }]}>{t('collab.depositReturnNote')}</Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  icon: { marginRight: theme.spacing.sm, marginTop: 1 },
  body: { flex: 1 },
  text: { ...theme.typography.footnote, fontWeight: '600' },
  hint: { ...theme.typography.caption1, marginTop: 4 },
});

export default PaymentPreviewNotice;
