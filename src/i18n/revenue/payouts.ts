/**
 * Testi dei pagamenti in uscita (Stripe Connect) (STUB P0 → P4, SPEC §0.6 Connect onboarding).
 * Italiano per primo; `en` con le stesse chiavi.
 */

const it = {
  payoutsTitle: 'Pagamenti',
  onboardingDone: 'Fatto, puoi tornare all’app.',
  onboardingRefresh: 'Il collegamento è scaduto: lo riapriamo.',
  payoutNotReady: 'Completa la configurazione dei pagamenti per ricevere gli incassi.',
};

const en: Record<keyof typeof it, string> = {
  payoutsTitle: 'Payouts',
  onboardingDone: 'Done, you can go back to the app.',
  onboardingRefresh: 'The link has expired: we are reopening it.',
  payoutNotReady: 'Complete the payout setup to receive your earnings.',
};

export const payouts = { it, en };
