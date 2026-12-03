/**
 * i18n del programma ricavi (SPEC §11 P0): dizionari per dominio, italiano per primo + inglese.
 *
 * La lingua segue quella dell'app (contexts/I18nContext → locale): 'it' → italiano, ogni altra
 * lingua → inglese (come il fallback 'en' di I18nContext). Le chiavi sono tipizzate:
 *   const t = useRevenueT();
 *   t('common.comingSoon');
 *   t('collab.hostWaiting', { due: '12 dicembre' });
 * Segnaposto in stile i18n-js: %{nome}. Una chiave assente in inglese ricade sull'italiano.
 *
 * Proprietari (SPEC §11 P0): index/common → P0; stays → P3, collab → P5, jolly → P7,
 * billing → P8, admin → P9, legal → P10, onboarding → P11, payouts → P4.
 * Per aggiungere testi: aggiungere la chiave in `it` e in `en` del proprio file (il tipo di `en`
 * obbliga ad avere le stesse chiavi); questo file non va modificato.
 */

import { useCallback, useMemo } from 'react';

import { useI18n } from '../../contexts/I18nContext';
import { common } from './common';
import { stays } from './stays';
import { collab } from './collab';
import { jolly } from './jolly';
import { billing } from './billing';
import { admin } from './admin';
import { legal } from './legal';
import { onboarding } from './onboarding';
import { payouts } from './payouts';

export type RevenueLocale = 'it' | 'en';

export type RevenueParams = Record<string, string | number>;

export const revenueDictionaries = {
  common,
  stays,
  collab,
  jolly,
  billing,
  admin,
  legal,
  onboarding,
  payouts,
};

type RevenueDictionaries = typeof revenueDictionaries;

export type RevenueNamespace = keyof RevenueDictionaries;

/** 'namespace.chiave' per ogni chiave italiana di ogni dizionario. */
export type RevenueKey = {
  [N in RevenueNamespace]: `${N}.${Extract<keyof RevenueDictionaries[N]['it'], string>}`;
}[RevenueNamespace];

export type RevenueT = (key: RevenueKey, params?: RevenueParams) => string;

/** Vista non tipizzata per chiave, usata solo dalla ricerca. */
const LOOKUP: Record<RevenueNamespace, Record<RevenueLocale, Record<string, string>>> = revenueDictionaries;

/** Lingua dei testi ricavi a partire dalla lingua dell'app. */
export function toRevenueLocale(appLocale: string | null | undefined): RevenueLocale {
  return appLocale === 'it' ? 'it' : 'en';
}

function interpolate(template: string, params?: RevenueParams): string {
  if (!params) return template;
  return template.replace(/%\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** Traduzione senza hook (servizi, codice fuori dai componenti). */
export function translateRevenue(locale: RevenueLocale, key: RevenueKey, params?: RevenueParams): string {
  const dot = key.indexOf('.');
  const namespace = key.slice(0, dot) as RevenueNamespace;
  const name = key.slice(dot + 1);
  const dict = LOOKUP[namespace];
  const raw = dict?.[locale]?.[name] ?? dict?.it?.[name] ?? key;
  return interpolate(raw, params);
}

/** Lingua corrente (secondo l'app) e funzione t dei testi ricavi. */
export function useRevenueI18n(): { locale: RevenueLocale; t: RevenueT } {
  const { locale: appLocale } = useI18n();
  const locale = toRevenueLocale(appLocale);
  const t = useCallback<RevenueT>((key, params) => translateRevenue(locale, key, params), [locale]);
  return useMemo(() => ({ locale, t }), [locale, t]);
}

/** Solo la funzione t dei testi ricavi. */
export function useRevenueT(): RevenueT {
  return useRevenueI18n().t;
}

/**
 * Importo in euro da centesimi, per mostrare gli importi calcolati dal server
 * (l'app non calcola mai un prezzo, SPEC §0.2). Es.: 1250 → "12,50 €".
 */
export function formatEuroCents(cents: number, locale: RevenueLocale = 'it'): string {
  const value = Number.isFinite(cents) ? cents / 100 : 0;
  try {
    return new Intl.NumberFormat(locale === 'it' ? 'it-IT' : 'en-IE', {
      style: 'currency',
      currency: 'EUR',
    }).format(value);
  } catch {
    const fixed = value.toFixed(2);
    return locale === 'it' ? `${fixed.replace('.', ',')} €` : `€${fixed}`;
  }
}

export { common, stays, collab, jolly, billing, admin, legal, onboarding, payouts };
