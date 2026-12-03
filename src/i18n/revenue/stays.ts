/**
 * Testi dei soggiorni a pagamento e delle commissioni host (STUB P0 → P3, SPEC §5).
 * Italiano per primo; `en` con le stesse chiavi. Segnaposto: %{nome}.
 */

const it = {
  hostDuesTitle: 'Commissioni da saldare',
  hostDuesEmpty: 'Nessuna commissione da saldare.',
  guestFeeLabel: 'Costi del servizio Nomadiqe',
  stayTotalLabel: 'Totale',
  payWithin: 'Completa il pagamento entro il %{date}.',
  bookingPaid: 'Prenotazione pagata',
  bookingUnpaid: 'Da pagare',
};

const en: Record<keyof typeof it, string> = {
  hostDuesTitle: 'Commissions to settle',
  hostDuesEmpty: 'No commissions to settle.',
  guestFeeLabel: 'Nomadiqe service fee',
  stayTotalLabel: 'Total',
  payWithin: 'Complete the payment by %{date}.',
  bookingPaid: 'Booking paid',
  bookingUnpaid: 'To be paid',
};

export const stays = { it, en };
