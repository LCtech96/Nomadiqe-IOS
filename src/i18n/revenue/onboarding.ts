/**
 * Testi di onboarding e strumenti account (STUB P0 → P11, SPEC §10):
 * TravelerProfilePrompt, media kit e referral del creator.
 * Italiano per primo; `en` con le stesse chiavi.
 */

const it = {
  travelerProfilePromptTitle: 'Completa il tuo profilo',
  travelerProfilePromptSkip: 'Più tardi',
  creatorMediaKitTitle: 'Media kit',
  creatorReferralTitle: 'Link referral',
};

const en: Record<keyof typeof it, string> = {
  travelerProfilePromptTitle: 'Complete your profile',
  travelerProfilePromptSkip: 'Later',
  creatorMediaKitTitle: 'Media kit',
  creatorReferralTitle: 'Referral links',
};

export const onboarding = { it, en };
