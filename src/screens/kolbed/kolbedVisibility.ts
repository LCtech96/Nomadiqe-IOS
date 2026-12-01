/**
 * KOL&BED: quali profili si mostrano e con quali foto.
 * Unico punto con le regole, usato da tutti i deck/liste di KOLBEDScreen e dalla card
 * (KolbedCreatorCard), così app e sito restano allineati.
 *
 * Regole (backend di produzione, stesso progetto Supabase del sito):
 * 1. Si mostra un profilo SOLO se è approvato E ha almeno una foto valida.
 *    - creator approvato = profiles.creator_verified_at valorizzato (verifica admin del sito:
 *      app/api/admin/creator-verification, stessa regola di sitemap, offerte, permessi).
 *    - jolly approvato   = profiles.jolly_approval_status = 'approved' (maiuscole/spazi ignorati;
 *      app/api/admin/jolly-pending-approval/approve del sito).
 *    - host approvato    = ha aderito a KOL&BED (host_kol_bed_preferences.kolbed_tier valorizzato,
 *      stesso filtro del deck "Host" del sito: app/kol-bed/page.tsx → loadCreators) E ha almeno
 *      una struttura attiva con foto approvate dall'admin (media_approval_status nullo o
 *      'approved', come Esplora). Una struttura con foto rifiutate o in attesa non basta.
 *    - altri ruoli (traveler, manager, cleaner): mai nei deck.
 * 2. Esclusi sempre: profili nascosti (profile_hidden) e il profilo di chi guarda.
 * 3. Foto della card, in ordine e senza doppioni, solo URL http(s):
 *    avatar_url → profile_gallery_urls → profile_cover_images (colonna legacy, assente in
 *    produzione: resta solo come fonte opzionale) → foto aggiuntive caricate dall'utente e
 *    leggibili dal client:
 *      - creator: galleria estetica caricata in onboarding (creator_onboarding.travel_gallery_urls),
 *        fornita dal sito con POST /api/kol-bed/creator-gallery (solo creator approvati: il client
 *        non può leggere creator_onboarding altrui per RLS);
 *      - jolly: foto dei servizi attivi (manager_services.portfolio_images, poi cover_image_url);
 *      - host:  foto approvate delle sue strutture attive.
 *    Sul sito la card usa profile_gallery_urls con avatar_url come ripiego e mostra l'avatar
 *    anche come tondino: nell'app non c'è il tondino, quindi l'avatar è la prima foto.
 *    Gli URL passano da resolveMediaUrl (Vercel Blob legacy → proxy del sito, come il sito).
 *
 * Filtro subcategoria Jolly (chip dell'host): come il sito, si usa il tipo dei servizi attivi
 * (manager_services.service_type), perché profiles.jolly_subcategory non esiste in produzione.
 *
 * Se l'API della galleria creator non risponde, la card del creator mostra solo avatar +
 * profile_gallery_urls e i creator approvati senza avatar restano nascosti (nessuna foto leggibile).
 *
 * Dati della card creator (stessa API, campo `details`): social con follower, totale follower,
 * lingue parlate (creator_onboarding.content_languages, la prima è la madrelingua) ed engagement
 * calcolato dall'AI dagli screenshot delle analitiche (percentuale: 4.25 = 4,25%). buildKolbedDeck
 * li aggiunge al profilo come `kolbedDetails` (solo creator). API non disponibile → nessun dato
 * (la card mostra "—" / nasconde le righe, mai valori inventati).
 */

import { normalizeUserRole } from '../../types/user';
import { resolveMediaUrl, visiblePropertyImages } from '../../services/explore.service';
import type { UserProfile } from '../../types';

/** Massimo di foto per card (le tacche di avanzamento devono restare leggibili). */
export const KOLBED_MAX_PHOTOS = 20;

/** Account social del creator come lo fornisce POST /api/kol-bed/creator-gallery (details). */
export interface KolbedCreatorSocial {
  /** instagram, tiktok, youtube, facebook, x, linkedin, reddit, pinterest, ... (minuscolo) */
  platform: string;
  /** null se il sito non mostra il contatto a chi guarda (accesso non approvato dallo staff) */
  username: string | null;
  url: string | null;
  /** null se non indicati dal creator */
  followers: number | null;
  /** true se handle/URL sono nascosti a chi guarda */
  locked: boolean;
}

/** Dati della card creator (POST /api/kol-bed/creator-gallery → details[creatorId]). */
export interface KolbedCreatorDetails {
  socials: KolbedCreatorSocial[];
  /** Somma dei follower indicati; null se nessuno */
  totalFollowers: number | null;
  /** Codici ISO 639-1, il primo è la madrelingua */
  languages: string[];
  /** Percentuale già in percento (4.25 = 4,25%) calcolata dall'AI; null se assente */
  engagementRate: number | null;
  engagementAnalyzedAt: string | null;
}

/**
 * Profilo nei deck KOL&BED: `kolbedPhotos` è l'elenco foto già calcolato da buildKolbedDeck,
 * `kolbedDetails` i dati della card creator (social, follower, lingue, engagement AI).
 */
export type KolbedProfile = UserProfile & { kolbedPhotos?: string[]; kolbedDetails?: KolbedCreatorDetails | null };

/** Contesto per le regole di visibilità. */
export interface KolbedVisibilityContext {
  /** Profilo di chi guarda: non compare mai nel proprio deck. */
  viewerId?: string | null;
  /** Host con almeno una struttura attiva con foto approvate (getActiveHostIds). */
  activeHostIds?: ReadonlySet<string>;
  /** Host che hanno aderito a KOL&BED (host_kol_bed_preferences.kolbed_tier valorizzato). */
  kolbedHostIds?: ReadonlySet<string>;
  /** Foto aggiuntive per id profilo (servizi jolly, strutture host), già in ordine. */
  extraPhotosById?: Readonly<Record<string, readonly string[] | undefined>>;
  /** Dati della card per id creator (POST /api/kol-bed/creator-gallery → details). */
  creatorDetailsById?: Readonly<Record<string, KolbedCreatorDetails | undefined>>;
}

/**
 * Elenco di URL da un valore del DB: array, stringa JSON ("[...]"), array Postgres ("{a,b}"),
 * stringa singola. Tutto il resto (null, numeri, oggetti) → [].
 */
export function parseUrlList(value: unknown): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (typeof value !== 'string') return [];
  const s = value.trim();
  if (!s) return [];
  if (s.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(s);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1);
    const items: string[] = [];
    // Elementi tra virgolette (con escape) oppure senza virgolette, separati da virgole
    const re = /"((?:[^"\\]|\\.)*)"|([^,]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(inner)) !== null) {
      const item = m[1] != null ? m[1].replace(/\\(.)/g, '$1') : (m[2] ?? '').trim();
      if (item && item.toUpperCase() !== 'NULL') items.push(item);
    }
    return items;
  }
  return [s];
}

/** URL immagine mostrabile (http/https, dopo resolveMediaUrl) oppure null. */
export function normalizeKolbedImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const resolved = resolveMediaUrl(trimmed);
  return /^https?:\/\/[^\s]+$/i.test(resolved) ? resolved : null;
}

/** Elenco foto ordinato, senza doppioni e con al massimo KOLBED_MAX_PHOTOS elementi. */
function uniqueImageUrls(values: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    const url = normalizeKolbedImageUrl(v);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
    if (out.length >= KOLBED_MAX_PHOTOS) break;
  }
  return out;
}

/** Foto della card per un profilo (vedi regola 3 in testa al file). */
export function buildKolbedPhotos(
  profile: Pick<UserProfile, 'avatar_url' | 'profile_gallery_urls' | 'profile_cover_images'>,
  extraPhotos?: readonly unknown[] | null
): string[] {
  return uniqueImageUrls([
    profile.avatar_url,
    ...parseUrlList(profile.profile_gallery_urls),
    ...parseUrlList(profile.profile_cover_images),
    ...(extraPhotos ?? []),
  ]);
}

/** Foto da mostrare nella card: quelle calcolate dal deck se presenti, altrimenti dal profilo. */
export function getKolbedPhotos(profile: KolbedProfile): string[] {
  return Array.isArray(profile.kolbedPhotos) ? profile.kolbedPhotos : buildKolbedPhotos(profile);
}

/** Creator approvato dall'admin (creator_verified_at valorizzato). */
export function isKolbedCreatorApproved(profile: Pick<UserProfile, 'creator_verified_at'>): boolean {
  const v = profile.creator_verified_at as unknown;
  return typeof v === 'string' ? v.trim().length > 0 : v != null && v !== false;
}

/** Jolly approvato dall'admin (jolly_approval_status = 'approved'). */
export function isKolbedJollyApproved(profile: Pick<UserProfile, 'jolly_approval_status'>): boolean {
  return String(profile.jolly_approval_status ?? '').trim().toLowerCase() === 'approved';
}

/** Il profilo è approvato per comparire in KOL&BED? (vedi regola 1) */
export function isKolbedProfileApproved(profile: UserProfile, ctx: KolbedVisibilityContext): boolean {
  switch (normalizeUserRole(profile.role)) {
    case 'creator':
      return isKolbedCreatorApproved(profile);
    case 'jolly':
      return isKolbedJollyApproved(profile);
    case 'host':
      return !!ctx.activeHostIds?.has(profile.id) && !!ctx.kolbedHostIds?.has(profile.id);
    default:
      return false;
  }
}

/**
 * Deck/lista KOL&BED: solo profili approvati, con almeno una foto, non nascosti e diversi da
 * chi guarda. Ogni profilo esce con `kolbedPhotos` già calcolato (usato dalla card).
 */
export function buildKolbedDeck(profiles: readonly UserProfile[], ctx: KolbedVisibilityContext): KolbedProfile[] {
  const out: KolbedProfile[] = [];
  const seen = new Set<string>();
  for (const p of profiles) {
    if (!p?.id || seen.has(p.id)) continue;
    if (ctx.viewerId && p.id === ctx.viewerId) continue;
    if (p.profile_hidden === true) continue;
    if (!isKolbedProfileApproved(p, ctx)) continue;
    const photos = buildKolbedPhotos(p, ctx.extraPhotosById?.[p.id]);
    if (photos.length === 0) continue;
    seen.add(p.id);
    const details = normalizeUserRole(p.role) === 'creator' ? ctx.creatorDetailsById?.[p.id] : undefined;
    out.push(details ? { ...p, kolbedPhotos: photos, kolbedDetails: details } : { ...p, kolbedPhotos: photos });
  }
  return out;
}

const MAX_FOLLOWERS = 2_000_000_000;

/** Follower validi (intero > 0); 0, negativi, testo o assenti → null ("non indicati"). */
function followersOrNull(value: unknown, max: number = MAX_FOLLOWERS): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Codici lingua ISO 639-1 validi, senza doppioni, max 8 (ordine preservato: il primo è la madrelingua). */
function languageCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const code = typeof item === 'string' ? item.trim().toLowerCase() : '';
    if (/^[a-z]{2}$/.test(code) && !out.includes(code)) out.push(code);
    if (out.length >= 8) break;
  }
  return out;
}

/**
 * Dati della card di un creator dalla risposta di POST /api/kol-bed/creator-gallery
 * (details[creatorId]), validati campo per campo: valori non validi → null / [].
 * Engagement: percentuale tra 0 e 100 (non si moltiplica per 100).
 */
export function parseKolbedCreatorDetails(value: unknown): KolbedCreatorDetails | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const socials: KolbedCreatorSocial[] = [];
  const seenPlatforms = new Set<string>();
  for (const item of Array.isArray(raw.socials) ? raw.socials : []) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const platform = String(s.platform ?? '').trim().toLowerCase();
    if (!platform || seenPlatforms.has(platform)) continue;
    seenPlatforms.add(platform);
    const username = textOrNull(s.username);
    const url = textOrNull(s.url);
    socials.push({
      platform,
      username,
      url: url && /^https?:\/\//i.test(url) ? url : null,
      followers: followersOrNull(s.followers),
      locked: s.locked === true || (username == null && url == null),
    });
  }
  const counted = socials.filter((s) => s.followers != null);
  // Il totale è una somma: niente tetto per singolo account
  const total = followersOrNull(raw.totalFollowers, Number.MAX_SAFE_INTEGER);
  const rate = typeof raw.engagementRate === 'number' ? raw.engagementRate : Number(raw.engagementRate ?? NaN);
  return {
    socials,
    // Totale del server; se manca, somma dei follower dei social
    totalFollowers:
      total ?? (counted.length > 0 ? counted.reduce((sum, s) => sum + (s.followers ?? 0), 0) : null),
    languages: languageCodes(raw.languages),
    engagementRate:
      raw.engagementRate != null && Number.isFinite(rate) && rate >= 0 && rate <= 100
        ? Math.round(rate * 100) / 100
        : null,
    engagementAnalyzedAt: textOrNull(raw.engagementAnalyzedAt),
  };
}

/**
 * Host con almeno una struttura attiva nell'elenco le cui foto sono visibili a chi guarda
 * (approvate dall'admin, come Esplora). Strutture con foto rifiutate o in attesa non contano.
 */
export function getActiveHostIds(
  properties: readonly { owner_id?: string | null; images?: unknown; media_approval_status?: string | null }[],
  viewerId?: string | null
): Set<string> {
  const ids = new Set<string>();
  for (const prop of properties) {
    if (prop.owner_id && visiblePropertyImages(prop, viewerId).length > 0) ids.add(prop.owner_id);
  }
  return ids;
}

/**
 * Foto delle strutture raggruppate per host: solo quelle visibili a chi guarda
 * (approvate dall'admin, come Esplora: visiblePropertyImages).
 */
export function groupPropertyPhotosByOwner(
  properties: readonly { owner_id?: string | null; images?: unknown; media_approval_status?: string | null }[],
  viewerId?: string | null
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const prop of properties) {
    if (!prop.owner_id) continue;
    const images = visiblePropertyImages(prop, viewerId);
    if (images.length === 0) continue;
    if (!map[prop.owner_id]) map[prop.owner_id] = [];
    map[prop.owner_id].push(...images);
  }
  return map;
}

/**
 * Foto dei servizi attivi raggruppate per jolly, nell'ordine del sito (pagina servizio/profilo):
 * per ogni servizio portfolio_images, poi cover_image_url (i doppioni si tolgono in buildKolbedPhotos).
 */
export function groupServicePhotosByJolly(
  rows: readonly { manager_id?: string | null; portfolio_images?: unknown; cover_image_url?: unknown }[]
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const row of rows) {
    if (!row.manager_id) continue;
    const photos = [
      ...parseUrlList(row.portfolio_images),
      ...(typeof row.cover_image_url === 'string' ? [row.cover_image_url] : []),
    ];
    if (photos.length === 0) continue;
    if (!map[row.manager_id]) map[row.manager_id] = [];
    map[row.manager_id].push(...photos);
  }
  return map;
}

/**
 * Chip subcategoria Jolly dell'app → tipi di servizio del sito (manager_services.service_type:
 * cleaning, driver, supplier, cooking, experiences, property_management). Le chip senza un tipo
 * corrispondente sul sito restano senza risultati.
 */
export const JOLLY_SUBCATEGORY_SERVICE_TYPES: Readonly<Record<string, readonly string[]>> = {
  restaurant: ['cooking'],
  cleaner: ['cleaning'],
  autista: ['driver'],
  excursions: ['experiences'],
  boat_excursions: ['experiences'],
  fornitore: ['supplier'],
  property_manager: ['property_management'],
};

/** Tipi dei servizi attivi per jolly (manager_services.service_type), senza doppioni. */
export function groupServiceTypesByJolly(
  rows: readonly { manager_id?: string | null; service_type?: string | null }[]
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const row of rows) {
    const type = String(row.service_type ?? '').trim().toLowerCase();
    if (!row.manager_id || !type) continue;
    if (!map[row.manager_id]) map[row.manager_id] = [];
    if (!map[row.manager_id].includes(type)) map[row.manager_id].push(type);
  }
  return map;
}

/**
 * Il jolly rientra nella chip subcategoria scelta? 'all' = sempre. Altrimenti uno dei suoi
 * servizi attivi ha il tipo corrispondente (come il sito) oppure, se presente, jolly_subcategory
 * del profilo coincide (colonna legacy, assente in produzione).
 */
export function matchesJollySubcategory(
  profile: Pick<UserProfile, 'id' | 'jolly_subcategory'>,
  subcategory: string,
  serviceTypesById: Readonly<Record<string, readonly string[] | undefined>>
): boolean {
  if (subcategory === 'all') return true;
  if (profile.jolly_subcategory === subcategory) return true;
  const wanted = JOLLY_SUBCATEGORY_SERVICE_TYPES[subcategory] ?? [];
  const types = serviceTypesById[profile.id] ?? [];
  return wanted.some((w) => types.includes(w));
}
