/**
 * Testi di piani ed entitlement (STUB P0 → P8, SPEC §8).
 * App Store 3.1.1 / 3.1.3(b): nell'app solo stato del piano, mai prezzi web, sconti web,
 * link d'acquisto o "acquista sul sito". Italiano per primo; `en` con le stesse chiavi.
 */

const it = {
  planTitle: 'Il tuo piano',
  freePlan: 'Piano gratuito',
  cancelRenewal: 'Annulla rinnovo',
  manageSubscription: 'Gestisci abbonamento',
  restorePurchases: 'Ripristina acquisti',
  featuredUntil: 'In evidenza fino al %{date}',
  managePlanOnWeb: 'Gestisci il piano dal sito',
};

const en: Record<keyof typeof it, string> = {
  planTitle: 'Your plan',
  freePlan: 'Free plan',
  cancelRenewal: 'Cancel renewal',
  manageSubscription: 'Manage subscription',
  restorePurchases: 'Restore purchases',
  featuredUntil: 'Featured until %{date}',
  managePlanOnWeb: 'Manage your plan on the website',
};

export const billing = { it, en };
