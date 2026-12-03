/**
 * Card "Pagamenti" della dashboard jolly (SPEC §11 P4): la card Stripe Connect condivisa
 * (components/payments/StripePayoutsCard: GET /api/stripe/connect-status, onboarding nel foglio
 * in-app con ritorno automatico nell'app) con il testo dei servizi.
 */

import React from 'react';

import { StripePayoutsCard } from '../../../components/payments/StripePayoutsCard';
import { useRevenueT } from '../../../i18n/revenue';

export function JollyPayoutsCard({ refreshKey }: { refreshKey?: number }) {
  const t = useRevenueT();
  return <StripePayoutsCard refreshKey={refreshKey} description={t('payouts.cardDescJolly')} />;
}
