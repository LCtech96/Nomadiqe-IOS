/**
 * Property onboarding: structure types and amenity keys for i18n
 */

export const STRUCTURE_TYPES = [
  'casa',
  'appartamento',
  'fienile',
  'bnb',
  'barca',
  'baita',
  'camper_roulotte',
  'casa_particular',
  'castello',
  'grotta',
  'container',
  'casa_cicladica',
  'dammuso',
  'cupola',
  'casa_organica',
  'fattoria',
  'pensione',
  'hotel',
  'casa_galleggiante',
  'kezhan',
  'minsu',
  'riad',
  'ryokan',
  'capanna',
  'tenda',
  'minicasa',
  'torre',
  'casa_sull_albero',
  'trullo',
  'mulino',
  'iurta',
] as const;

export type StructureTypeKey = (typeof STRUCTURE_TYPES)[number];

/** Amenities: most requested */
export const AMENITIES_REQUESTED = [
  'wifi',
  'tv',
  'cucina',
  'lavatrice',
  'parcheggio_gratuito',
  'parcheggio_pagamento',
  'aria_condizionata',
  'spazio_lavoro',
] as const;

/** Amenities: particular interest */
export const AMENITIES_INTEREST = [
  'piscina',
  'idromassaggio',
  'patio',
  'griglia_barbecue',
  'zona_pranzo_esterna',
  'braciere',
  'tavolo_biliardo',
  'camino',
  'pianoforte',
  'attrezzatura_sportiva',
  'accesso_lago',
  'accesso_spiaggia',
  'accesso_piste',
  'doccia_esterna',
] as const;

/** Security */
export const AMENITIES_SECURITY = [
  'allarme_antincendio',
  'kit_pronto_soccorso',
  'estintore',
  'rilevatore_monossido',
] as const;

export type AmenityKey =
  | (typeof AMENITIES_REQUESTED)[number]
  | (typeof AMENITIES_INTEREST)[number]
  | (typeof AMENITIES_SECURITY)[number];

/**
 * Valori dell'enum `property_type` in produzione (lib/property-type-db.ts del sito).
 * I tipi dell'app senza equivalente vanno inviati così come sono: /api/properties/create
 * salva "other" e aggiunge il tipo scelto alla descrizione.
 */
export const PROPERTY_TYPE_DB_VALUES = ['apartment', 'house', 'b&b', 'hotel', 'villa', 'other'] as const;
export type PropertyTypeDb = (typeof PROPERTY_TYPE_DB_VALUES)[number];

const STRUCTURE_TYPE_TO_DB: Partial<Record<StructureTypeKey, PropertyTypeDb>> = {
  casa: 'house',
  appartamento: 'apartment',
  bnb: 'b&b',
  hotel: 'hotel',
};

/** property_type da inviare a /api/properties/create per un tipo struttura dell'app. */
export function structureTypeToApiPropertyType(type: StructureTypeKey | null | undefined): string {
  if (!type) return 'other';
  return STRUCTURE_TYPE_TO_DB[type] ?? type;
}

/**
 * Valore salvato in properties.amenities: il sito usa etichette italiane canoniche
 * (lib/constants/amenities.ts: "WiFi", "Cucina", ...). Dove il sito non ha un equivalente
 * si usa l'etichetta italiana dell'app.
 */
export const AMENITY_DB_VALUES: Record<AmenityKey, string> = {
  wifi: 'WiFi',
  tv: 'TV',
  cucina: 'Cucina',
  lavatrice: 'Lavatrice',
  parcheggio_gratuito: 'Parcheggio',
  parcheggio_pagamento: 'Parcheggio',
  aria_condizionata: 'Aria condizionata',
  spazio_lavoro: 'Spazio di lavoro dedicato',
  piscina: 'Piscina',
  idromassaggio: 'Idromassaggio',
  patio: 'Patio',
  griglia_barbecue: 'Barbecue',
  zona_pranzo_esterna: "Zona pranzo all'aperto",
  braciere: 'Braciere',
  tavolo_biliardo: 'Tavolo da biliardo',
  camino: 'Caminetto',
  pianoforte: 'Pianoforte',
  attrezzatura_sportiva: 'Attrezzatura sportiva',
  accesso_lago: 'Accesso al lago',
  accesso_spiaggia: 'Accesso alla spiaggia',
  accesso_piste: 'Accesso alle piste',
  doccia_esterna: "Doccia all'aperto",
  allarme_antincendio: 'Allarme antincendio',
  kit_pronto_soccorso: 'Kit di pronto soccorso',
  estintore: 'Estintore',
  rilevatore_monossido: 'Rilevatore di monossido di carbonio',
};

/** Amenities dell'app → valori per properties.amenities (senza duplicati). */
export function amenitiesToDbValues(keys: readonly AmenityKey[]): string[] {
  const out: string[] = [];
  for (const key of keys) {
    const value = AMENITY_DB_VALUES[key];
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

/** Prezzo suggerito nell'onboarding (DEFAULT_PRICE del sito, components/property-pricing-calendar.tsx). */
export const DEFAULT_PRICE_PER_NIGHT = 69;
