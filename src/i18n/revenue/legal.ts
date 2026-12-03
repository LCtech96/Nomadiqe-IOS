/**
 * Testi legali mostrati nell'app (STUB P0 → P10, SPEC §9.4).
 * Italiano per primo; `en` con le stesse chiavi.
 */

const it = {
  termsTitle: 'Termini e condizioni',
  privacyTitle: 'Informativa sulla privacy',
  vatIncluded: 'Prezzi IVA inclusa.',
  readTerms: 'Leggi i termini',
};

const en: Record<keyof typeof it, string> = {
  termsTitle: 'Terms and conditions',
  privacyTitle: 'Privacy policy',
  vatIncluded: 'Prices include VAT.',
  readTerms: 'Read the terms',
};

export const legal = { it, en };
