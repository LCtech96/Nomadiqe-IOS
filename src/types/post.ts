/**
 * Post Types - Nomadiqe Social Feed
 *
 * Allineati alle colonne di PRODUZIONE (Fase 1):
 * - posts(id, author_id, content, images text[], video_url, like_count, comments_count,
 *   approval_status, visibility_audience, target_audience, property_id, created_at)
 * - post_comments(id, post_id, user_id, content, approved boolean, created_at)
 * - autori: solo colonne di `profiles` leggibili dal client
 *   (id, username, full_name, avatar_url, role, host_level — sottoinsieme di PROFILE_PUBLIC_COLUMNS).
 *
 * In produzione NON esistono: posts.media / type / visibility / likes_count,
 * post_comments.approval_status / parent_comment_id, profiles.is_verified (non leggibile).
 */

export type PostApprovalStatus = 'pending' | 'approved' | 'rejected';
export type PostMediaType = 'image' | 'video';

/** posts.target_audience: a chi mostrare l'offerta nel feed Home (scelto da creator/host). */
export type PostTargetAudience = 'host' | 'jolly' | 'all';

/** Media derivato da images[] + video_url (comodo per le schermate; NON è una colonna). */
export interface PostMedia {
  type: PostMediaType;
  url: string;
  thumbnail_url?: string;
  width?: number;
  height?: number;
}

/** Autore di post/commenti: colonne pubbliche di `profiles`. */
export interface PostAuthor {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  role: string | null;
  host_level?: string | null;
  /**
   * Non leggibile in produzione: mai valorizzato. Resta solo per compatibilità
   * con AdminScreen (disattivata). Fase 2: rimuovere.
   */
  is_verified?: boolean;
}

/** Riga `posts` così come arriva da Supabase o da GET /api/feed/posts. */
export interface PostRow {
  id: string;
  author_id: string;
  content: string | null;
  images: string[] | null;
  video_url: string | null;
  like_count: number | null;
  comments_count: number | null;
  /** Contatore storico usato dal sito (incrementato all'approvazione dei commenti) */
  comment_count?: number | null;
  approval_status: string | null;
  visibility_audience?: string[] | null;
  target_audience?: string | null;
  property_id: string | null;
  created_at: string;
}

/** Post normalizzato usato dall'app. */
export interface Post {
  id: string;
  author_id: string;

  // Contenuto (colonne di produzione)
  content: string | null;
  images: string[];
  video_url: string | null;

  // Collegamento struttura
  property_id: string | null;

  // Engagement
  like_count: number;
  comments_count: number;

  // Stato / pubblico
  approval_status: PostApprovalStatus;
  target_audience: PostTargetAudience | null;
  visibility_audience: string[] | null;

  created_at: string;

  /** Derivato da images + video_url (immagini prima, poi il video) */
  media: PostMedia[];

  // Relazioni (popolate dal service)
  author?: PostAuthor | null;

  // Stato utente
  is_liked?: boolean;

  /**
   * @deprecated La colonna `visibility` non esiste in produzione: sempre undefined.
   * Resta solo per compatibilità con ProfileScreen. Fase 2: rimuovere.
   */
  visibility?: 'public' | 'followers' | 'private';
}

export interface PostComment {
  id: string;
  post_id: string;
  user_id: string;
  content: string;
  /** false = in attesa di approvazione admin (visibile solo all'autore del commento) */
  approved: boolean;
  created_at: string;

  // Relazioni
  user?: PostAuthor | null;
}

export interface PostLike {
  id: string;
  post_id: string;
  user_id: string;
  created_at: string;
}
