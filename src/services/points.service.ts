/**
 * Points Service
 *
 * Il client NON assegna punti: profiles.points è una colonna privilegiata (le scritture
 * dall'app verranno bloccate) e la tabella point_events non esiste in produzione.
 * I punti li assegna il server del sito (es. approvazione di post/commenti dal pannello
 * admin con lib/points, accettazione collaborazioni).
 *
 * Nessun file lo importa più: da eliminare nella pulizia della Fase 2.
 */

export type PointActionType = 'like' | 'comment' | 'create_post' | 'invite_host' | 'invite_creator' | 'host_accept_collaboration';

/**
 * No-op: resta solo per compatibilità con i chiamanti esistenti. Restituisce sempre 0
 * (nessun punto assegnato dal client).
 */
export async function awardPoints(_userId: string, _actionType: PointActionType): Promise<number> {
  return 0;
}
