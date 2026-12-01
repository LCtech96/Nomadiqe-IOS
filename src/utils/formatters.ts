/**
 * Formatting Utilities
 */

import { format, formatDistanceToNow, Locale } from 'date-fns';
import { it, enUS } from 'date-fns/locale';

const locales: Record<string, Locale> = {
  it,
  en: enUS,
};

/**
 * Format date with locale
 */
export function formatDate(
  date: string | Date,
  formatStr: string = 'PPP',
  locale: string = 'en'
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return format(dateObj, formatStr, { locale: locales[locale] || enUS });
}

/**
 * Format relative time (e.g., "2 hours ago")
 */
export function formatRelativeTime(
  date: string | Date,
  locale: string = 'en'
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return formatDistanceToNow(dateObj, {
    addSuffix: true,
    locale: locales[locale] || enUS,
  });
}

/**
 * Format currency
 */
export function formatCurrency(
  amount: number,
  currency: string = 'EUR',
  locale: string = 'it-IT'
): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
  }).format(amount);
}

/**
 * Format number with abbreviation (e.g., 1.2K, 3.5M)
 */
export function formatNumberAbbreviated(num: number): string {
  if (num >= 1000000) {
    return (num / 1000000).toFixed(1) + 'M';
  }
  if (num >= 1000) {
    return (num / 1000).toFixed(1) + 'K';
  }
  return num.toString();
}

/**
 * Truncate text with ellipsis
 */
export function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength).trim() + '...';
}

/**
 * Separatori numerici per la lingua dell'app (senza Intl: stesso risultato su ogni motore JS).
 * Virgola decimale e punto/spazio per le migliaia nelle lingue europee continentali,
 * punto decimale e virgola per le migliaia nelle altre.
 */
function numberSeparators(locale: string): { decimal: string; group: string } {
  const lang = String(locale || 'en').slice(0, 2).toLowerCase();
  if (lang === 'it' || lang === 'de' || lang === 'es') return { decimal: ',', group: '.' };
  if (lang === 'fr' || lang === 'ru') return { decimal: ',', group: ' ' };
  return { decimal: '.', group: ',' };
}

function groupDigits(intPart: string, group: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, group);
}

/** Intero con separatore delle migliaia (12500 → "12.500" in italiano, "12,500" in inglese). */
export function formatGroupedInteger(value: number, locale: string = 'it'): string {
  if (!Number.isFinite(value)) return '—';
  const n = Math.round(value);
  const sign = n < 0 ? '-' : '';
  return sign + groupDigits(String(Math.abs(n)), numberSeparators(locale).group);
}

/** Numero con decimali fissi e separatori della lingua (4.25 → "4,25" in italiano). */
export function formatDecimal(value: number, fractionDigits: number, locale: string = 'it'): string {
  if (!Number.isFinite(value)) return '—';
  const { decimal, group } = numberSeparators(locale);
  const fixed = Math.abs(value).toFixed(fractionDigits);
  const [intPart, fracPart] = fixed.split('.');
  const sign = value < 0 && Number(fixed) !== 0 ? '-' : '';
  return sign + groupDigits(intPart, group) + (fracPart ? decimal + fracPart : '');
}

/**
 * Percentuale GIÀ in percento (4.25 → "4,25%"): il valore non va moltiplicato per 100
 * (sul sito engagement_rate / ai_engagement_rate sono salvati come percentuale).
 */
export function formatPercentValue(value: number, locale: string = 'it', fractionDigits: number = 2): string {
  return `${formatDecimal(value, fractionDigits, locale)}%`;
}

/** Conteggio compatto per spazi stretti (950 → "950", 12500 → "12,5K", 1200000 → "1,2M" in italiano). */
export function formatCompactCount(value: number, locale: string = 'it'): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 ? -1 : 1;
  const trim = (s: string) => s.replace(/[.,]0$/, '');
  // Arrotondamento a un decimale prima di scegliere l'unità (999.950 → "1M", non "1.000K")
  const thousands = Math.round(abs / 100) / 10;
  if (thousands >= 1000) return `${trim(formatDecimal((sign * Math.round(abs / 100_000)) / 10, 1, locale))}M`;
  if (abs >= 1_000) return `${trim(formatDecimal(sign * thousands, 1, locale))}K`;
  return formatGroupedInteger(value, locale);
}
