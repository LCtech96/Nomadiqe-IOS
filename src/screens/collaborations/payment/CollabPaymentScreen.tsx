/**
 * Pagamento di quota di servizio + cauzione di una collaborazione (P5, SPEC §6.6 / §6.8).
 * Rotta 'CollabPayment' (stack Profilo) registrata in navigation/revenueRoutes.tsx; aperta dal
 * dettaglio della collaborazione e dal link delle notifiche (/collaborations/<id>?pay=1).
 *
 *  - creator: importi, spiegazione della cauzione, "Paga entro il …", pulsante Paga →
 *    foglio Stripe in-app (services/payments/checkoutSheet, kind 'collab', id = riga pagabile);
 *  - host: "In attesa del pagamento del creator (entro il …)";
 *  - dopo il pagamento: stato, scadenza della consegna, link alla consegna / verifica.
 * Gli importi li calcola il server (SPEC §0.2).
 */

import React, { useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { theme } from '../../../theme';
import { useRevenueI18n } from '../../../i18n/revenue';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import { isApiError } from '../../../services/api';
import { CheckoutSheetError } from '../../../services/payments/checkoutSheet';
import { collabPaymentErrorMessage, payCollab } from '../../../services/collabPayments.service';
import CollabPaymentCard from '../../../components/collaborations/CollabPaymentCard';
import { EmptyState, Notice, ScreenHeader, bookingStyles, useBookingPalette, type Tone } from '../../bookings/bookingUi';
import { CollabActionButton } from '../collabUi';
import { useCollabPaymentData } from './useCollabPaymentData';

export default function CollabPaymentScreen({ navigation, route }: RevenueScreenProps<'CollabPayment'>) {
  const { t } = useRevenueI18n();
  const p = useBookingPalette();
  const collabId = route.params.collaborationId;
  const { data, loading, refreshing, error, reload } = useCollabPaymentData(collabId, false);
  const [paying, setPaying] = useState(false);
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  const payment = data?.payment ?? null;
  const side = data?.side ?? null;

  const onPay = async () => {
    if (!payment || paying) return;
    setPaying(true);
    setMessage(null);
    const wasTopup = payment.payableIsTopup;
    try {
      const res = await payCollab(collabId, payment);
      if (res.outcome === 'success') {
        await reload('silent');
        Alert.alert(t('common.paymentSuccess'), wasTopup ? t('collab.paySuccessTopup') : t('collab.paySuccess'), [
          { text: 'OK', onPress: goBack },
        ]);
      } else if (res.outcome === 'pending') {
        setMessage({ tone: 'info', text: t('common.paymentPending') });
        await reload('silent');
      } else if (res.outcome === 'cancel') {
        setMessage({ tone: 'warning', text: t('common.paymentCancelled') });
      } else {
        setMessage({ tone: 'warning', text: t('common.paymentDismissed') });
        // il pagamento potrebbe essere arrivato comunque: si rilegge lo stato
        await reload('silent');
      }
    } catch (err) {
      if (err instanceof CheckoutSheetError) {
        setMessage({
          tone: 'error',
          text: err.code === 'already_open' ? t('common.paymentAlreadyOpen') : t('common.paymentOpenError'),
        });
      } else {
        setMessage({ tone: 'error', text: collabPaymentErrorMessage(err, t) });
        if (isApiError(err) && (err.code === 'already_paid' || err.code === 'nothing_to_pay')) {
          void reload('silent');
        }
      }
    } finally {
      setPaying(false);
    }
  };

  let content: React.ReactNode;
  if (loading && !data) {
    content = (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  } else if (error && !data) {
    content = (
      <>
        <EmptyState icon="alert-circle-outline" text={error} />
        <CollabActionButton label={t('common.retry')} icon="refresh" variant="outline" onPress={() => void reload('initial')} />
      </>
    );
  } else if (!payment) {
    content = <EmptyState icon="shield-checkmark-outline" text={t('collab.notAvailable')} />;
  } else {
    const canPay = side === 'creator' && payment.payable;
    content = (
      <>
        {message ? (
          <Notice
            tone={message.tone}
            icon={message.tone === 'error' ? 'alert-circle-outline' : 'information-circle-outline'}
          >
            {message.text}
          </Notice>
        ) : null}
        <CollabPaymentCard
          payment={payment}
          side={side}
          busy={paying}
          onPay={canPay ? () => void onPay() : undefined}
          onOpenDelivery={() => navigation.navigate('CollabDelivery', { collaborationId: collabId })}
          onOpenReview={() => navigation.navigate('CollabDeliveryReview', { collaborationId: collabId })}
        />
        {canPay ? (
          <Text style={[styles.secure, { color: p.secondary }]}>{t('common.securePaymentNote')}</Text>
        ) : null}
      </>
    );
  }

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('collab.paymentScreenTitle')} onBack={goBack} />
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload('refresh')} />}
      >
        {content}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: theme.spacing['4xl'], alignItems: 'center' },
  secure: { ...theme.typography.caption1, textAlign: 'center', marginTop: theme.spacing.xs },
});
