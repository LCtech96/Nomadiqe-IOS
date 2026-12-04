/**
 * Testi legali mostrati nell'app (P10, SPEC §9.4 e §8.2).
 * Italiano per primo; `en` con le stesse chiavi. Segnaposto %{nome}.
 */

const it = {
  termsTitle: 'Termini e condizioni',
  privacyTitle: 'Informativa sulla privacy',
  vatIncluded: 'Prezzi IVA inclusa.',
  readTerms: 'Leggi i termini',
  /** 403 web_only da /api/payment-plan/* (services/account.service.ts): nessun link al sito */
  planManagedOnWeb: 'Gestisci il piano dal sito.',

  // Nuova accettazione dei documenti aggiornati (components/legal/LegalUpdateGate.tsx)
  gateTitle: 'Abbiamo aggiornato i termini',
  gateBody: 'Alcuni documenti legali di Nomadiqe sono cambiati. Leggili e conferma per continuare.',
  gateDocuments: 'Documenti aggiornati',
  gateVersion: 'Versione %{version}',
  gateConfirm: 'Toccando «Accetto» confermi di aver letto e accettato i documenti elencati.',
  gateAccept: 'Accetto',
  gateLater: 'Più tardi',
  gateDone: 'Grazie, abbiamo registrato la tua accettazione.',
  gateError: "Non siamo riusciti a registrare l'accettazione. Riprova.",
  gateOpenError: 'Impossibile aprire il documento.',
  gateClose: 'Chiudi',

  // Titoli dei documenti (stessi del sito, lib/i18n/revenue/legal.ts)
  docTerms: 'Termini e condizioni',
  docPrivacy: 'Informativa sulla privacy',
  docHostTerms: 'Responsabilità e obblighi degli host',
  docCancellation: 'Politica di cancellazione e rimborsi',
  docCreatorTerms: 'Termini per i creator',
  docJollyTerms: 'Termini per i jolly',
  docShuttleTerms: 'Termini del servizio shuttle',
  docCommunityRules: 'Regole della community',
};

const en: Record<keyof typeof it, string> = {
  termsTitle: 'Terms and conditions',
  privacyTitle: 'Privacy policy',
  vatIncluded: 'Prices include VAT.',
  readTerms: 'Read the terms',
  planManagedOnWeb: 'Manage your plan on the website.',

  gateTitle: 'We have updated our terms',
  gateBody: 'Some Nomadiqe legal documents have changed. Please read them and confirm to continue.',
  gateDocuments: 'Updated documents',
  gateVersion: 'Version %{version}',
  gateConfirm: 'By tapping “I accept” you confirm you have read and accepted the documents listed.',
  gateAccept: 'I accept',
  gateLater: 'Later',
  gateDone: 'Thank you, your acceptance has been recorded.',
  gateError: 'We could not record your acceptance. Please try again.',
  gateOpenError: 'Could not open the document.',
  gateClose: 'Close',

  docTerms: 'Terms and conditions',
  docPrivacy: 'Privacy policy',
  docHostTerms: 'Host responsibilities and obligations',
  docCancellation: 'Cancellation and refund policy',
  docCreatorTerms: 'Creator terms',
  docJollyTerms: 'Jolly terms',
  docShuttleTerms: 'Shuttle service terms',
  docCommunityRules: 'Community rules',
};

export const legal = { it, en };
