/**
 * Testi della quota di servizio + cauzione delle collaborazioni (STUB P0 → P5, SPEC §6).
 * I testi "payment*", "refundTiming", "missWarning", "hostWaiting" e "disclosure" sono la
 * copia obbligatoria di SPEC §6.6 (D2). Italiano per primo; `en` con le stesse chiavi.
 * Segnaposto: %{fee}, %{deposit}, %{deadline}, %{autoConfirmDays}, %{due}, %{nights}.
 */

const it = {
  paymentScreenTitle: 'Pagamento collaborazione',
  deliveryScreenTitle: 'Consegna dei contenuti',
  deliveryReviewScreenTitle: 'Verifica della consegna',
  paymentCardTitle: 'Quota di servizio e cauzione',
  paymentBody:
    'Per confermare la collaborazione paghi %{fee} di quota di servizio (non rimborsabile) e %{deposit} di cauzione. È solo una cauzione: se consegni i contenuti concordati entro il %{deadline}, ti viene restituita sulla stessa carta.',
  refundTiming:
    'Il rimborso parte quando l’host conferma la consegna o, se non risponde, dopo %{autoConfirmDays} giorni. Sulla carta può comparire dopo 5-10 giorni lavorativi.',
  missWarning: 'Se non consegni entro la scadenza, la cauzione resta a Nomadiqe.',
  hostWaiting: 'In attesa del pagamento del creator (entro il %{due}).',
  disclosure:
    'Se la collaborazione viene confermata, pagherai %{fee} di quota di servizio e circa %{deposit} di cauzione rimborsabile (%{nights} notti).',
};

const en: Record<keyof typeof it, string> = {
  paymentScreenTitle: 'Collaboration payment',
  deliveryScreenTitle: 'Content delivery',
  deliveryReviewScreenTitle: 'Delivery review',
  paymentCardTitle: 'Service fee and deposit',
  paymentBody:
    'To confirm the collaboration you pay a %{fee} service fee (non-refundable) and a %{deposit} deposit. It is only a deposit: if you deliver the agreed content by %{deadline}, it is returned to the same card.',
  refundTiming:
    'The refund starts when the host confirms the delivery or, if they do not reply, after %{autoConfirmDays} days. It may take 5-10 business days to appear on your card.',
  missWarning: 'If you do not deliver by the deadline, Nomadiqe keeps the deposit.',
  hostWaiting: 'Waiting for the creator’s payment (by %{due}).',
  disclosure:
    'If the collaboration is confirmed, you will pay a %{fee} service fee and a refundable deposit of about %{deposit} (%{nights} nights).',
};

export const collab = { it, en };
