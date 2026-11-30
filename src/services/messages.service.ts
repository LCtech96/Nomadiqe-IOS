/**
 * Messages Service
 * DM tra utenti (lista conversazioni, messaggi, invio, segna come letto).
 *
 * Fase 1 (backend di produzione): la tabella `messages` non è accessibile dai client
 * (nessun grant): tutto passa da /api/messages del sito con il Bearer Supabase
 * (services/api.ts). Contratto della route:
 *   GET   ?view=conversations           → { messages, serverTime } (tutti i messaggi visibili)
 *   GET   ?view=conversation&with=<id>  → { messages, serverTime } (thread, dal più vecchio)
 *   POST  { receiverId, content }       → { message }
 *   PATCH { with }                      → segna come letti i messaggi ricevuti da <id>
 * Colonne di produzione: sender_id, receiver_id, content, read, created_at
 * (+ sender/receiver: profili essenziali inclusi dalla route).
 * Fase 2: conversazione con l'assistente AI (sender_id null / messaggi a sé stessi) e
 * richieste di prenotazione: per ora solo dal sito, escluse dalla lista dell'app.
 */

import { apiFetch, apiGet, apiPost, isApiError } from './api';

/** Codice d'errore della route quando il testo contiene numeri, link o domini (lib/chat-content-filter). */
export const MESSAGE_BLOCKED_CONTENT_CODE = 'blocked_content';

export interface Message {
  id: string;
  sender_id: string | null;
  /** receiver_id in produzione (nome legacy dell'app mantenuto) */
  recipient_id: string;
  content: string;
  /** read in produzione (nome legacy dell'app mantenuto) */
  is_read: boolean;
  created_at: string;
}

export interface ConversationPreview {
  otherUserId: string;
  otherUserName: string | null;
  otherUserAvatar: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

/** Profilo essenziale incluso dalla route (sender/receiver) */
interface MessageProfile {
  id: string;
  username?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
  role?: string | null;
}

/** Riga restituita da /api/messages */
interface ApiMessageRow {
  id: string;
  sender_id: string | null;
  receiver_id: string;
  content: string | null;
  read?: boolean | null;
  created_at: string;
  booking_request_data?: unknown;
  sender?: MessageProfile | null;
  receiver?: MessageProfile | null;
}

function toMessage(row: ApiMessageRow): Message {
  return {
    id: row.id,
    sender_id: row.sender_id,
    recipient_id: row.receiver_id,
    content: row.content ?? '',
    is_read: row.read === true,
    created_at: row.created_at,
  };
}

/** true se l'errore è il blocco contenuti della chat (numeri, link, domini). */
export function isBlockedMessageError(err: unknown): boolean {
  if (!isApiError(err)) return false;
  return err.code === MESSAGE_BLOCKED_CONTENT_CODE || (err.status === 400 && /caratteri non accettati/i.test(err.message));
}

export class MessagesService {
  /**
   * Lista conversazioni per l'utente corrente (ultimo messaggio + conteggio non letti).
   * `userId` serve a distinguere mittente/destinatario (il server usa comunque il Bearer).
   */
  static async getConversations(userId: string): Promise<ConversationPreview[]> {
    const res = await apiGet<{ messages?: ApiMessageRow[] }>('/api/messages', { view: 'conversations' });
    const rows = res?.messages ?? [];

    // La route restituisce i messaggi dal più recente: il primo per utente è l'ultimo messaggio
    const byOther = new Map<string, ConversationPreview>();
    for (const row of rows) {
      // Fase 2: assistente AI (mittente null) e note a sé stessi non entrano nella lista
      if (!row.sender_id || row.sender_id === row.receiver_id) continue;
      const isMine = row.sender_id === userId;
      const otherId = isMine ? row.receiver_id : row.sender_id;
      if (!otherId) continue;
      const other = isMine ? row.receiver : row.sender;

      let preview = byOther.get(otherId);
      if (!preview) {
        preview = {
          otherUserId: otherId,
          otherUserName: other?.full_name || other?.username || null,
          otherUserAvatar: other?.avatar_url ?? null,
          lastMessage: row.content ?? null,
          lastMessageAt: row.created_at,
          unreadCount: 0,
        };
        byOther.set(otherId, preview);
      }
      if (!isMine && row.read !== true) preview.unreadCount += 1;
    }
    return Array.from(byOther.values());
  }

  /**
   * Messaggi tra l'utente corrente e un altro utente (thread, dal più vecchio)
   */
  static async getMessages(_currentUserId: string, otherUserId: string): Promise<Message[]> {
    const res = await apiGet<{ messages?: ApiMessageRow[] }>('/api/messages', {
      view: 'conversation',
      with: otherUserId,
    });
    return (res?.messages ?? []).map(toMessage);
  }

  /**
   * Invia messaggio (il mittente è sempre l'utente del Bearer).
   * Testo con numeri, link o domini → ApiError 400 (vedi isBlockedMessageError).
   */
  static async sendMessage(_senderId: string, recipientId: string, content: string): Promise<Message> {
    const res = await apiPost<{ message?: ApiMessageRow }>('/api/messages', {
      receiverId: recipientId,
      content: content.trim(),
    });
    if (!res?.message) throw new Error('Invio del messaggio non riuscito');
    return toMessage(res.message);
  }

  /**
   * Segna come letti i messaggi ricevuti da `senderId` (il destinatario è l'utente del Bearer).
   */
  static async markAsRead(_recipientId: string, senderId: string): Promise<void> {
    await apiFetch('/api/messages', { method: 'PATCH', body: { with: senderId } });
  }
}
