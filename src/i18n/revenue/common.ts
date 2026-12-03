/**
 * Testi comuni del programma ricavi (P0). Italiano per primo; `en` deve avere le stesse chiavi
 * (lo impone il tipo). Segnaposto in stile i18n-js: %{nome}.
 */

const it = {
  comingSoon: 'In arrivo',
  comingSoonHint: 'Questa sezione sarà disponibile a breve in un aggiornamento dell’app.',
  back: 'Indietro',
  retry: 'Riprova',
  loading: 'Caricamento…',
  close: 'Chiudi',
  confirm: 'Conferma',
  cancel: 'Annulla',
  genericError: 'Qualcosa è andato storto. Riprova tra poco.',
  networkError: 'Controlla la connessione e riprova.',
  // Pagamento nel foglio del browser (services/payments/checkoutSheet.ts)
  payNow: 'Paga ora',
  paymentOpening: 'Apertura del pagamento sicuro…',
  paymentVerifying: 'Verifica del pagamento in corso…',
  paymentSuccess: 'Pagamento completato',
  paymentCancelled: 'Pagamento annullato',
  paymentDismissed: 'Pagamento non completato',
  paymentPending: 'Pagamento in verifica: ti avvisiamo appena è confermato.',
  paymentExpired: 'La sessione di pagamento è scaduta. Riprova.',
  paymentAlreadyOpen: 'C’è già un pagamento aperto.',
  paymentOpenError: 'Impossibile aprire la pagina di pagamento.',
  securePaymentNote: 'Il pagamento avviene su una pagina sicura di Stripe.',
};

const en: Record<keyof typeof it, string> = {
  comingSoon: 'Coming soon',
  comingSoonHint: 'This section will be available soon in an app update.',
  back: 'Back',
  retry: 'Try again',
  loading: 'Loading…',
  close: 'Close',
  confirm: 'Confirm',
  cancel: 'Cancel',
  genericError: 'Something went wrong. Please try again shortly.',
  networkError: 'Check your connection and try again.',
  payNow: 'Pay now',
  paymentOpening: 'Opening the secure payment page…',
  paymentVerifying: 'Checking your payment…',
  paymentSuccess: 'Payment completed',
  paymentCancelled: 'Payment cancelled',
  paymentDismissed: 'Payment not completed',
  paymentPending: 'Payment being verified: we will let you know as soon as it is confirmed.',
  paymentExpired: 'The payment session has expired. Please try again.',
  paymentAlreadyOpen: 'A payment is already open.',
  paymentOpenError: 'Unable to open the payment page.',
  securePaymentNote: 'Payment takes place on a secure Stripe page.',
};

export const common = { it, en };
