/**
 * Lingue parlate dal creator (creator_onboarding.content_languages sul sito).
 *
 * Regole (uguali al sito: components/spoken-languages.tsx e POST /api/onboarding/creator/state):
 * - codici ISO 639-1 di 2 lettere minuscole;
 * - la PRIMA lingua è la madrelingua;
 * - massimo 8, senza doppioni.
 *
 * Nomi delle lingue nella lingua dell'interfaccia: Intl.DisplayNames se il motore JS lo supporta
 * (Hermes oggi no), altrimenti le tabelle qui sotto (italiano e inglese; le altre lingue
 * dell'app usano i nomi inglesi, come il resto dei testi non tradotti).
 */

export const MAX_SPOKEN_LANGUAGES = 8;

/** Lingue proposte nel selettore: stesso elenco del sito (SPOKEN_LANGUAGE_CODES). */
export const SPOKEN_LANGUAGE_CODES = [
  'it', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'zh', 'ja', 'ko', 'ar',
  'hi', 'nl', 'sv', 'no', 'da', 'fi', 'pl', 'cs', 'ro', 'hu', 'el',
  'tr', 'uk', 'he', 'fa', 'ur', 'bn', 'th', 'vi', 'id', 'hr', 'sq',
] as const;

const LANGUAGE_CODE_RE = /^[a-z]{2}$/;

/** Nome in italiano, nome in inglese, bandiera indicativa (paese più rappresentativo). */
const LANGUAGE_INFO: Record<string, { it: string; en: string; flag: string }> = {
  it: { it: 'Italiano', en: 'Italian', flag: '🇮🇹' },
  en: { it: 'Inglese', en: 'English', flag: '🇬🇧' },
  es: { it: 'Spagnolo', en: 'Spanish', flag: '🇪🇸' },
  fr: { it: 'Francese', en: 'French', flag: '🇫🇷' },
  de: { it: 'Tedesco', en: 'German', flag: '🇩🇪' },
  pt: { it: 'Portoghese', en: 'Portuguese', flag: '🇵🇹' },
  ru: { it: 'Russo', en: 'Russian', flag: '🇷🇺' },
  zh: { it: 'Cinese', en: 'Chinese', flag: '🇨🇳' },
  ja: { it: 'Giapponese', en: 'Japanese', flag: '🇯🇵' },
  ko: { it: 'Coreano', en: 'Korean', flag: '🇰🇷' },
  ar: { it: 'Arabo', en: 'Arabic', flag: '🇸🇦' },
  hi: { it: 'Hindi', en: 'Hindi', flag: '🇮🇳' },
  nl: { it: 'Olandese', en: 'Dutch', flag: '🇳🇱' },
  sv: { it: 'Svedese', en: 'Swedish', flag: '🇸🇪' },
  no: { it: 'Norvegese', en: 'Norwegian', flag: '🇳🇴' },
  da: { it: 'Danese', en: 'Danish', flag: '🇩🇰' },
  fi: { it: 'Finlandese', en: 'Finnish', flag: '🇫🇮' },
  pl: { it: 'Polacco', en: 'Polish', flag: '🇵🇱' },
  cs: { it: 'Ceco', en: 'Czech', flag: '🇨🇿' },
  ro: { it: 'Rumeno', en: 'Romanian', flag: '🇷🇴' },
  hu: { it: 'Ungherese', en: 'Hungarian', flag: '🇭🇺' },
  el: { it: 'Greco', en: 'Greek', flag: '🇬🇷' },
  tr: { it: 'Turco', en: 'Turkish', flag: '🇹🇷' },
  uk: { it: 'Ucraino', en: 'Ukrainian', flag: '🇺🇦' },
  he: { it: 'Ebraico', en: 'Hebrew', flag: '🇮🇱' },
  fa: { it: 'Persiano', en: 'Persian', flag: '🇮🇷' },
  ur: { it: 'Urdu', en: 'Urdu', flag: '🇵🇰' },
  bn: { it: 'Bengalese', en: 'Bengali', flag: '🇧🇩' },
  th: { it: 'Thailandese', en: 'Thai', flag: '🇹🇭' },
  vi: { it: 'Vietnamita', en: 'Vietnamese', flag: '🇻🇳' },
  id: { it: 'Indonesiano', en: 'Indonesian', flag: '🇮🇩' },
  hr: { it: 'Croato', en: 'Croatian', flag: '🇭🇷' },
  sq: { it: 'Albanese', en: 'Albanian', flag: '🇦🇱' },
};

/** Valori dal server o dal form → codici validi, senza doppioni, max 8, ordine preservato. */
export function normalizeLanguageCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const code = item.trim().toLowerCase();
    if (!LANGUAGE_CODE_RE.test(code) || out.includes(code)) continue;
    out.push(code);
    if (out.length >= MAX_SPOKEN_LANGUAGES) break;
  }
  return out;
}

const displayNamesCache = new Map<string, Intl.DisplayNames | null>();

/** Intl.DisplayNames per la lingua dell'interfaccia, se il motore JS lo supporta. */
function getDisplayNames(uiLocale: string): Intl.DisplayNames | null {
  if (displayNamesCache.has(uiLocale)) return displayNamesCache.get(uiLocale) ?? null;
  let dn: Intl.DisplayNames | null = null;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      dn = new Intl.DisplayNames([uiLocale], { type: 'language' });
    }
  } catch {
    dn = null;
  }
  displayNamesCache.set(uiLocale, dn);
  return dn;
}

/** Nome della lingua nella lingua dell'interfaccia (es. "en" con app in italiano → "Inglese"). */
export function getSpokenLanguageName(code: string, uiLocale: string): string {
  const c = String(code || '').trim().toLowerCase();
  if (!c) return '';
  const info = LANGUAGE_INFO[c];
  // Tabelle proprie per italiano e inglese: stesso risultato su tutti i dispositivi
  if (info && uiLocale === 'it') return info.it;
  if (info && uiLocale === 'en') return info.en;
  try {
    const name = getDisplayNames(uiLocale)?.of(c);
    if (name && name.toLowerCase() !== c) return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    // codice non riconosciuto: si usa la tabella
  }
  return info?.en ?? c.toUpperCase();
}

/** Bandiera indicativa della lingua ('🌐' se sconosciuta). */
export function getSpokenLanguageFlag(code: string): string {
  return LANGUAGE_INFO[String(code || '').trim().toLowerCase()]?.flag ?? '🌐';
}
