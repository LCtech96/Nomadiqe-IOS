/**
 * Documenti legali (P10, SPEC §9.4): accettazione registrata sul sito e link alle pagine
 * legali in modalità app.
 *
 * - acceptDocuments(types): POST /api/legal/accept { documents: [{ documentType }] }.
 *   La versione la decide il SERVER (impostazione legal.current_versions): l'app non la
 *   invia mai. Risposta { ok, accepted: [{ documentType, version }] }; idempotente (una riga
 *   per utente + documento + versione). Lancia ApiError (services/api.ts) se il sito
 *   risponde con un errore: 400 validation, 401, 409 conflict, 429 rate_limited.
 * - legalPageUrl / withEmbedParam: ogni pagina del sito aperta dall'app porta ?embed=app
 *   (SPEC §0.6/§0.7): niente barra del sito, footer, prezzi o link di accesso.
 *
 * Tipi di documento: gli stessi del sito (lib/legal/documents.ts e CHECK di
 * legal_acceptances dopo la migration 198).
 */

import { config } from '../constants/config';
import { apiPost } from './api';

export const LEGAL_DOCUMENT_TYPES = [
  'terms',
  'privacy',
  'host_terms',
  'cancellation',
  'creator_terms',
  'jolly_terms',
  'shuttle_terms',
  'community_rules',
] as const;

export type LegalDocumentType = (typeof LEGAL_DOCUMENT_TYPES)[number];

export interface AcceptedLegalDocument {
  documentType: LegalDocumentType;
  /** Versione registrata dal server */
  version: string;
}

/** Pagina del sito di ogni documento (app/legal/* di Nomadiqe-nuovo). */
export const LEGAL_DOCUMENT_PATHS: Readonly<Record<LegalDocumentType, string>> = {
  terms: '/legal/terms',
  privacy: '/legal/privacy',
  host_terms: '/legal/host-responsibility',
  cancellation: '/legal/cancellation',
  creator_terms: '/legal/creator-responsibility',
  jolly_terms: '/legal/jolly-terms',
  shuttle_terms: '/legal/shuttle-terms',
  community_rules: '/legal/user-conduct',
};

export function isLegalDocumentType(value: unknown): value is LegalDocumentType {
  return typeof value === 'string' && (LEGAL_DOCUMENT_TYPES as readonly string[]).includes(value);
}

/**
 * Aggiunge embed=app a un URL del sito (mantiene query e #ancora già presenti; se c'è
 * già un parametro embed lo sostituisce). Senza URLSearchParams: in React Native è incompleto.
 */
export function withEmbedParam(url: string): string {
  const raw = String(url ?? '');
  if (!raw) return raw;
  const hashIndex = raw.indexOf('#');
  const hash = hashIndex === -1 ? '' : raw.slice(hashIndex);
  const noHash = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
  const qIndex = noHash.indexOf('?');
  const base = qIndex === -1 ? noHash : noHash.slice(0, qIndex);
  const params = (qIndex === -1 ? '' : noHash.slice(qIndex + 1))
    .split('&')
    .filter((part) => part && part.split('=')[0] !== 'embed');
  params.push('embed=app');
  return `${base}?${params.join('&')}${hash}`;
}

/** URL assoluto della pagina di un documento, in modalità app (?embed=app). */
export function legalPageUrl(type: LegalDocumentType): string {
  return withEmbedParam(`${config.website.baseUrl}${LEGAL_DOCUMENT_PATHS[type]}`);
}

/** Risposta del sito → documenti accettati (voci non valide scartate). */
function parseAccepted(res: unknown): AcceptedLegalDocument[] {
  const list =
    res && typeof res === 'object' && Array.isArray((res as { accepted?: unknown }).accepted)
      ? ((res as { accepted: unknown[] }).accepted)
      : [];
  const out: AcceptedLegalDocument[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as { documentType?: unknown; version?: unknown };
    if (!isLegalDocumentType(r.documentType) || typeof r.version !== 'string' || !r.version.trim()) continue;
    out.push({ documentType: r.documentType, version: r.version.trim() });
  }
  return out;
}

/**
 * Registra sul sito l'accettazione dei documenti indicati (duplicati ignorati).
 * Nessun documento → nessuna richiesta. Lancia ApiError se il sito risponde con un errore.
 */
export async function acceptDocuments(
  types: readonly LegalDocumentType[],
  opts: { signal?: AbortSignal; timeoutMs?: number } = {}
): Promise<AcceptedLegalDocument[]> {
  const unique: LegalDocumentType[] = [];
  for (const type of types) {
    if (isLegalDocumentType(type) && !unique.includes(type)) unique.push(type);
  }
  if (unique.length === 0) return [];
  const res = await apiPost<unknown>(
    '/api/legal/accept',
    { documents: unique.map((documentType) => ({ documentType })) },
    {
      ...(opts.signal ? { signal: opts.signal } : {}),
      ...(opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}),
    }
  );
  return parseAccepted(res);
}

export const LegalService = {
  acceptDocuments,
  legalPageUrl,
  withEmbedParam,
  isLegalDocumentType,
};

export default LegalService;
