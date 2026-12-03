/**
 * Testi legali mostrati nell'app (P10, SPEC §9.4 e §8.2).
 * Italiano per primo; `en` con le stesse chiavi.
 */

const it = {
  termsTitle: 'Termini e condizioni',
  privacyTitle: 'Informativa sulla privacy',
  vatIncluded: 'Prezzi IVA inclusa.',
  readTerms: 'Leggi i termini',
  /** 403 web_only da /api/payment-plan/* (services/account.service.ts): nessun link al sito */
  planManagedOnWeb: 'Gestisci il piano dal sito.',
};

const en: Record<keyof typeof it, string> = {
  termsTitle: 'Terms and conditions',
  privacyTitle: 'Privacy policy',
  vatIncluded: 'Prices include VAT.',
  readTerms: 'Read the terms',
  planManagedOnWeb: 'Manage your plan on the website.',
};

export const legal = { it, en };
