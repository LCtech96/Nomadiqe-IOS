/**
 * Card "Pagamenti" della dashboard jolly: la card Stripe Connect condivisa
 * (components/payments/StripePayoutsCard, usata anche da host e creator) con il testo dei servizi.
 */

import React from 'react';

import { StripePayoutsCard } from '../../../components/payments/StripePayoutsCard';

export function JollyPayoutsCard({ refreshKey }: { refreshKey?: number }) {
  return (
    <StripePayoutsCard
      refreshKey={refreshKey}
      description="Collega un account Stripe per ricevere i pagamenti delle prenotazioni dei tuoi servizi."
    />
  );
}
