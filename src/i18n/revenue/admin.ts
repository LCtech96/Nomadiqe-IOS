/**
 * Testi del pannello admin "Ricavi" (STUB P0 → P9, SPEC §9.2).
 * Italiano per primo; `en` con le stesse chiavi.
 */

const it = {
  revenueTitle: 'Ricavi',
  settingsTitle: 'Impostazioni ricavi',
  ledgerTitle: 'Movimenti',
  depositsTitle: 'Cauzioni',
  duesTitle: 'Commissioni da incassare',
  shuttleReviewsTitle: 'Revisione autisti',
  auditTitle: 'Registro modifiche',
  flowNotAvailable: 'Il flusso non è ancora disponibile',
  adminOnly: 'Accesso riservato agli admin',
};

const en: Record<keyof typeof it, string> = {
  revenueTitle: 'Revenue',
  settingsTitle: 'Revenue settings',
  ledgerTitle: 'Ledger',
  depositsTitle: 'Deposits',
  duesTitle: 'Commissions to collect',
  shuttleReviewsTitle: 'Driver reviews',
  auditTitle: 'Change log',
  flowNotAvailable: 'This flow is not available yet',
  adminOnly: 'Admins only',
};

export const admin = { it, en };
