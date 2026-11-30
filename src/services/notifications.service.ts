/**
 * Notifications Service
 * Notifiche in-app dell'utente: lettura e segna come letto.
 *
 * Fase 1 (backend di produzione): la tabella `notifications` non è accessibile dai client
 * (nessun grant): si passa da /api/notifications/inbox del sito con il Bearer Supabase.
 *   GET            → { notifications } (ultime 20, più recenti prima)
 *   PATCH { id }   → segna come letta una propria notifica
 * Le notifiche le crea solo il server (es. bio con link → /api/profile/update avvisa l'admin).
 * Fase 2: create() resta per i servizi non raggiungibili (support, affiliate) ma non scrive nulla.
 */

import { apiFetch, apiGet } from './api';

export interface Notification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string | null;
  related_id: string | null;
  read: boolean;
  created_at: string;
  /** Link salvato con la notifica (path del sito, es. /posts/<id>), se presente */
  url?: string | null;
}

export class NotificationsService {
  /**
   * Notifiche dell'utente del Bearer (più recenti prima). La route ne restituisce al massimo 20:
   * `userId` e `limit` restano per compatibilità.
   */
  static async getNotifications(_userId?: string, limit = 50): Promise<Notification[]> {
    const res = await apiGet<{ notifications?: Notification[] }>('/api/notifications/inbox');
    return (res?.notifications ?? []).slice(0, limit).map((n) => ({ ...n, read: n.read === true }));
  }

  /**
   * Segna una notifica come letta
   */
  static async markAsRead(notificationId: string): Promise<void> {
    await apiFetch('/api/notifications/inbox', { method: 'PATCH', body: { id: notificationId } });
  }

  /**
   * Segna come lette le notifiche indicate (la route non ha un "segna tutte": una PATCH per id).
   * Restituisce gli id effettivamente aggiornati.
   */
  static async markAllAsRead(notificationIds: string[]): Promise<string[]> {
    const done: string[] = [];
    for (const id of notificationIds) {
      try {
        await this.markAsRead(id);
        done.push(id);
      } catch (err) {
        console.warn('[notifications] notifica non segnata come letta:', (err as Error)?.message);
      }
    }
    return done;
  }

  /**
   * Fase 2: i client non possono creare notifiche in produzione (le crea il server).
   * Usato solo da servizi non raggiungibili (support, affiliate): nessuna scrittura.
   */
  static async create(
    _userId: string,
    _type: string,
    _title: string,
    _message: string | null = null,
    _relatedId: string | null = null
  ): Promise<Notification> {
    throw new Error('Fase 2: le notifiche vengono create solo dal server.');
  }
}
