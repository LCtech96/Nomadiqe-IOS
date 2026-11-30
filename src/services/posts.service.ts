/**
 * Posts Service
 * Feed, dettaglio post, like, commenti e creazione post sul backend di PRODUZIONE (Fase 1).
 *
 * - Feed           → GET /api/feed/posts del sito (pubblico, accetta il Bearer Supabase):
 *                    il server filtra già approval_status e ruolo dell'autore e restituisce
 *                    `liked` per l'utente; qui si applica solo il filtro target_audience in base
 *                    al ruolo di chi guarda, come fa la Home del sito (app/home/page.tsx).
 * - Post/commenti  → tabelle posts / post_comments / post_likes (grant e policy client presenti).
 *                    `posts` ha SELECT a livello tabella (select('*') ok, tollera sia
 *                    comment_count sia comments_count); `profiles` NO: per gli autori si leggono
 *                    solo POST_AUTHOR_COLUMNS.
 * - Like           → insert/delete su post_likes + RPC increment_post_likes / decrement_post_likes
 *                    (EXECUTE concesso; /api/increment e /api/decrement del sito non accettano il Bearer).
 * - Commenti       → insert con approved=false come il sito: il conteggio lo aggiorna il server
 *                    quando l'admin approva (increment_post_comments NON è eseguibile dal client).
 * - Immagini       → Cloudinary tramite POST /api/upload/cloudinary (il bucket 'posts' non esiste).
 * - Punti          → nessuna chiamata dal client (li assegna il server all'approvazione).
 */

import { supabase } from './supabase';
import { apiGet } from './api';
import { OnboardingService } from './onboarding.service';
import type {
  Post,
  PostAuthor,
  PostComment,
  PostMedia,
  PostRow,
  PostApprovalStatus,
  PostTargetAudience,
} from '../types';

/**
 * Colonne di `profiles` per autori di post/commenti (sottoinsieme di PROFILE_PUBLIC_COLUMNS,
 * le stesse che usa il sito in /api/feed/posts). Niente '*' né is_verified (non leggibili).
 */
export const POST_AUTHOR_COLUMNS = 'id, username, full_name, avatar_url, role, host_level';

/** Colonne di produzione di post_comments. */
const COMMENT_COLUMNS = 'id, post_id, user_id, content, approved, created_at';

/** Cartella Cloudinary dei post (come components/create-post-dialog.tsx del sito). */
export const POSTS_UPLOAD_FOLDER = 'nomadiqe/posts';

/** Massimo immagini per post (come il sito). */
export const MAX_POST_IMAGES = 5;

/** Ruoli che possono pubblicare nel feed (handleSubmit di create-post-dialog del sito). */
export const POST_AUTHOR_ROLES = ['jolly', 'creator', 'host'] as const;

/**
 * Account host con offerte auto-approvate (lib/admin.ts del sito → LUCA_CORRAO_POWER_USER_EMAIL).
 * Tutti gli altri post nascono in attesa di approvazione admin.
 */
const FEED_POWER_USER_EMAIL = 'lucacorrao1996@gmail.com';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Post del feed come arriva da GET /api/feed/posts (riga posts + autore + liked). */
type FeedApiPost = PostRow & { author?: PostAuthor | null; liked?: boolean };

interface FeedApiResponse {
  posts?: FeedApiPost[];
  likedPostIds?: string[];
}

function toCount(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.max(0, n) : null;
}

/**
 * Il sito mostra comment_count (incrementato all'approvazione), lo schema ha anche
 * comments_count: si usa il maggiore dei due valori presenti.
 */
function commentsCountOf(row: Partial<PostRow>): number {
  const a = toCount(row.comment_count);
  const b = toCount(row.comments_count);
  return Math.max(a ?? 0, b ?? 0);
}

function normalizeImages(images: unknown): string[] {
  if (Array.isArray(images)) {
    return images.filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
  }
  return [];
}

function normalizeApprovalStatus(value: unknown): PostApprovalStatus {
  return value === 'approved' || value === 'rejected' ? value : 'pending';
}

function normalizeTargetAudience(value: unknown): PostTargetAudience | null {
  return value === 'host' || value === 'jolly' || value === 'all' ? value : null;
}

/** Riga di produzione → Post dell'app. */
export function normalizePost(
  row: Partial<PostRow> & { id: string },
  author?: PostAuthor | null,
  isLiked?: boolean
): Post {
  const images = normalizeImages(row.images);
  // Solo URL web (il video si apre nel browser con Linking: niente schemi arbitrari dal DB)
  const videoUrl =
    typeof row.video_url === 'string' && /^https?:\/\//i.test(row.video_url.trim())
      ? row.video_url.trim()
      : null;
  const media: PostMedia[] = images.map((url) => ({ type: 'image' as const, url }));
  if (videoUrl) media.push({ type: 'video', url: videoUrl });
  return {
    id: row.id,
    author_id: row.author_id ?? '',
    content: typeof row.content === 'string' ? row.content : null,
    images,
    video_url: videoUrl,
    property_id: row.property_id ?? null,
    like_count: toCount(row.like_count) ?? 0,
    comments_count: commentsCountOf(row),
    approval_status: normalizeApprovalStatus(row.approval_status),
    target_audience: normalizeTargetAudience(row.target_audience),
    visibility_audience: Array.isArray(row.visibility_audience) ? row.visibility_audience : null,
    created_at: row.created_at ?? new Date(0).toISOString(),
    media,
    author: author ?? null,
    ...(isLiked !== undefined ? { is_liked: isLiked } : {}),
  };
}

/**
 * Filtro della Home del sito (filteredPosts in app/home/page.tsx): annunci Jolly sempre
 * visibili; offerte di creator/host secondo target_audience (host | jolly | all) e il ruolo
 * di chi guarda. Il filtro per ruolo dell'autore e approvazione lo fa già il server.
 */
export function isFeedPostVisibleTo(post: Post, viewerRole: string | null | undefined): boolean {
  if (post.author?.role === 'jolly') return true;
  const target = post.target_audience ?? 'all';
  if (target === 'all') return true;
  if (!viewerRole) return false;
  return viewerRole === target;
}

/** Profili pubblici (colonne POST_AUTHOR_COLUMNS) per id. Best-effort: errori → mappa vuota. */
async function loadAuthors(ids: (string | null | undefined)[]): Promise<Map<string, PostAuthor>> {
  const unique = Array.from(new Set(ids.filter((id): id is string => !!id && UUID_RE.test(id))));
  const map = new Map<string, PostAuthor>();
  if (unique.length === 0) return map;
  const { data, error } = await supabase.from('profiles').select(POST_AUTHOR_COLUMNS).in('id', unique);
  if (error) {
    console.warn('[posts] profili autori non caricati:', error.message);
    return map;
  }
  for (const p of (data ?? []) as PostAuthor[]) map.set(p.id, p);
  return map;
}

function normalizeComment(row: Record<string, unknown>, user?: PostAuthor | null): PostComment {
  return {
    id: String(row.id),
    post_id: String(row.post_id ?? ''),
    user_id: String(row.user_id ?? ''),
    content: typeof row.content === 'string' ? row.content : '',
    approved: row.approved === true,
    created_at: typeof row.created_at === 'string' ? row.created_at : new Date(0).toISOString(),
    user: user ?? null,
  };
}

/** Autore di un commento appena inviato, dal profilo dell'utente loggato (per mostrarlo subito). */
export function commentAuthorFromProfile(
  profile:
    | {
        id?: string;
        username?: string | null;
        full_name?: string | null;
        avatar_url?: string | null;
        role?: string | null;
      }
    | null
    | undefined,
  userId: string
): PostAuthor {
  return {
    id: profile?.id ?? userId,
    username: profile?.username ?? null,
    full_name: profile?.full_name ?? null,
    avatar_url: profile?.avatar_url ?? null,
    role: profile?.role ?? null,
  };
}

export interface CreatePostInput {
  authorId: string;
  /** Ruolo dell'autore (profilo da /api/profile/me) */
  role: string | null | undefined;
  /** Email della sessione: serve solo per l'auto-approvazione dell'account power user */
  email?: string | null;
  content: string;
  /** URL già caricati su Cloudinary (uploadPostImage) */
  images: string[];
  /** Solo creator/host (ignorato per gli altri ruoli) */
  targetAudience?: PostTargetAudience;
}

export class PostsService {
  /** Ruolo abilitato a pubblicare nel feed? */
  static canRolePublish(role: string | null | undefined): boolean {
    return !!role && (POST_AUTHOR_ROLES as readonly string[]).includes(role);
  }

  /** Il ruolo sceglie il pubblico dell'offerta (target_audience)? */
  static roleUsesTargetAudience(role: string | null | undefined): boolean {
    return role === 'creator' || role === 'host';
  }

  /** Pubblico predefinito come sul sito: host → tutti, creator → solo host. */
  static defaultTargetAudience(role: string | null | undefined): PostTargetAudience {
    return role === 'host' ? 'all' : 'host';
  }

  /** Il post di questo utente viene pubblicato subito (senza moderazione)? */
  static isAutoApproved(role: string | null | undefined, email?: string | null): boolean {
    return role === 'host' && !!email && email.trim().toLowerCase() === FEED_POWER_USER_EMAIL;
  }

  /**
   * Feed Home da GET /api/feed/posts (ultimi 50 post approvati, già filtrati per ruolo
   * dell'autore; `liked` per l'utente se il Bearer è valido). Filtro target_audience lato app.
   */
  static async getFeedPosts(
    viewerRole?: string | null,
    signal?: AbortSignal
  ): Promise<{ posts: Post[]; likedPostIds: string[] }> {
    const res = await apiGet<FeedApiResponse>('/api/feed/posts', undefined, { signal });
    const likedPostIds = Array.isArray(res?.likedPostIds) ? res.likedPostIds : [];
    const liked = new Set(likedPostIds);
    const posts = (Array.isArray(res?.posts) ? res.posts : [])
      .filter((row) => row && typeof row.id === 'string')
      .map((row) => normalizePost(row, row.author ?? null, row.liked === true || liked.has(row.id)))
      .filter((post) => isFeedPostVisibleTo(post, viewerRole));
    return { posts, likedPostIds };
  }

  /**
   * Post di un autore (pagina profilo). L'autore vede anche i propri post in attesa;
   * per i profili altrui passare onlyApproved (come app/profile/[id] del sito).
   */
  static async getPostsByAuthor(
    authorId: string,
    page: number = 0,
    pageSize: number = 20,
    options: { onlyApproved?: boolean } = {}
  ): Promise<{ posts: Post[]; total: number }> {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    let query = supabase
      .from('posts')
      .select('*', { count: 'exact' })
      .eq('author_id', authorId);
    if (options.onlyApproved) query = query.eq('approval_status', 'approved');

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) throw error;
    const rows = (data ?? []) as PostRow[];
    const authors = await loadAuthors([authorId]);
    const author = authors.get(authorId) ?? null;
    return { posts: rows.map((row) => normalizePost(row, author)), total: count || 0 };
  }

  /** Post per id con autore; null se non esiste. */
  static async getPostById(postId: string): Promise<Post | null> {
    const { data, error } = await supabase.from('posts').select('*').eq('id', postId).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const row = data as PostRow;
    const authors = await loadAuthors([row.author_id]);
    return normalizePost(row, authors.get(row.author_id) ?? null);
  }

  /**
   * Elimina un proprio post (solo righe con author_id = utente). Like e commenti vengono
   * eliminati in cascata dal DB (FK ON DELETE CASCADE).
   */
  static async deletePost(postId: string, authorId: string): Promise<void> {
    const { data, error } = await supabase
      .from('posts')
      .delete()
      .eq('id', postId)
      .eq('author_id', authorId)
      .select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('Post non trovato o non eliminabile.');
  }

  /** Carica un'immagine del post su Cloudinary (via sito) e restituisce l'URL pubblico. */
  static uploadPostImage(
    uri: string,
    file?: { mimeType?: string | null; fileName?: string | null }
  ): Promise<string> {
    return OnboardingService.uploadImage(uri, POSTS_UPLOAD_FOLDER, file);
  }

  /**
   * Crea un post come components/create-post-dialog.tsx del sito:
   * { author_id, content, images, video_url, approval_status, target_audience (creator/host) }.
   * Stato 'pending' (moderazione admin) salvo l'account power user host.
   */
  static async createPost(input: CreatePostInput): Promise<Post> {
    if (!PostsService.canRolePublish(input.role)) {
      throw new Error(
        'Solo Host, Jolly e Creator approvati possono pubblicare offerte di collaborazione nel feed.'
      );
    }
    const content = input.content.trim();
    const images = input.images.filter(Boolean);
    if (!content && images.length === 0) {
      throw new Error("Inserisci almeno un testo o un'immagine.");
    }

    const payload: Record<string, unknown> = {
      author_id: input.authorId,
      content: content || null,
      images: images.length > 0 ? images : null,
      // Fase 2: video dei post (il sito usa /api/video/check-limit e /api/video/record-upload)
      video_url: null,
      approval_status: PostsService.isAutoApproved(input.role, input.email) ? 'approved' : 'pending',
    };
    if (PostsService.roleUsesTargetAudience(input.role)) {
      payload.target_audience = input.targetAudience ?? PostsService.defaultTargetAudience(input.role);
    }

    const { data, error } = await supabase.from('posts').insert(payload).select('*').single();
    if (error) throw error;
    return normalizePost(data as PostRow);
  }

  /**
   * Like: come il sito (insert su post_likes + RPC increment_post_likes), ma il contatore
   * si incrementa solo se il like è stato davvero inserito (niente doppi conteggi).
   */
  static async likePost(postId: string, userId: string): Promise<void> {
    const { data: existing, error: readError } = await supabase
      .from('post_likes')
      .select('id')
      .eq('post_id', postId)
      .eq('user_id', userId)
      .maybeSingle();
    if (readError) throw readError;
    if (existing) return;

    const { error: likeError } = await supabase
      .from('post_likes')
      .insert({ post_id: postId, user_id: userId });
    if (likeError) {
      // 23505 = like già presente (doppio tap): nessun incremento
      if (likeError.code === '23505') return;
      throw likeError;
    }

    const { error: rpcError } = await supabase.rpc('increment_post_likes', { post_id: postId });
    // Il like è salvato: un contatore non aggiornato non deve annullarlo nella UI
    if (rpcError) console.warn('[posts] increment_post_likes non riuscito:', rpcError.message);
  }

  /** Unlike: elimina il like e decrementa il contatore solo se il like esisteva. */
  static async unlikePost(postId: string, userId: string): Promise<void> {
    const { data, error: unlikeError } = await supabase
      .from('post_likes')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', userId)
      .select('id');
    if (unlikeError) throw unlikeError;
    if (!data || data.length === 0) return;

    const { error: rpcError } = await supabase.rpc('decrement_post_likes', { post_id: postId });
    if (rpcError) console.warn('[posts] decrement_post_likes non riuscito:', rpcError.message);
  }

  /** L'utente ha messo like al post? */
  static async hasUserLikedPost(postId: string, userId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('post_likes')
      .select('id')
      .eq('post_id', postId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw error;
    return !!data;
  }

  /**
   * Commenti del post in ordine cronologico: quelli approvati più quelli dell'utente
   * (anche in attesa di approvazione, segnati con approved=false).
   */
  static async getPostComments(postId: string, viewerId?: string | null): Promise<PostComment[]> {
    let query = supabase.from('post_comments').select(COMMENT_COLUMNS).eq('post_id', postId);
    query =
      viewerId && UUID_RE.test(viewerId)
        ? query.or(`approved.eq.true,user_id.eq.${viewerId}`)
        : query.eq('approved', true);

    const { data, error } = await query.order('created_at', { ascending: true });
    if (error) throw error;
    const rows = (data ?? []) as Record<string, unknown>[];
    const users = await loadAuthors(rows.map((r) => r.user_id as string | null));
    return rows.map((r) => normalizeComment(r, users.get(String(r.user_id)) ?? null));
  }

  /**
   * Nuovo commento, come la Home del sito: approved=false (visibile a tutti dopo
   * l'approvazione admin, che aggiorna anche il conteggio lato server).
   */
  static async createComment(comment: {
    post_id: string;
    user_id: string;
    content: string;
  }): Promise<PostComment> {
    const content = comment.content.trim();
    if (!content) throw new Error('Il commento è vuoto.');
    const { data, error } = await supabase
      .from('post_comments')
      .insert({
        post_id: comment.post_id,
        user_id: comment.user_id,
        content,
        approved: false,
      })
      .select(COMMENT_COLUMNS)
      .single();

    if (error) throw error;
    return normalizeComment(data as Record<string, unknown>);
  }

  /**
   * Post in attesa di approvazione (solo lettura, colonne di produzione).
   * Usato solo da AdminScreen, disattivata in Fase 1.
   */
  static async getPendingPosts(): Promise<Post[]> {
    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .eq('approval_status', 'pending')
      .order('created_at', { ascending: false });

    if (error) throw error;
    const rows = (data ?? []) as PostRow[];
    const authors = await loadAuthors(rows.map((r) => r.author_id));
    return rows.map((row) => normalizePost(row, authors.get(row.author_id) ?? null));
  }

  /**
   * Commenti in attesa di approvazione (approved=false).
   * Usato solo da AdminScreen, disattivata in Fase 1.
   */
  static async getPendingComments(): Promise<PostComment[]> {
    const { data, error } = await supabase
      .from('post_comments')
      .select(COMMENT_COLUMNS)
      .eq('approved', false)
      .order('created_at', { ascending: false });

    if (error) throw error;
    const rows = (data ?? []) as Record<string, unknown>[];
    const users = await loadAuthors(rows.map((r) => r.user_id as string | null));
    return rows.map((r) => normalizeComment(r, users.get(String(r.user_id)) ?? null));
  }

  /**
   * Fase 2: moderazione post via POST /api/admin/posts/[id]/approve del sito quando accetterà
   * il Bearer (oggi solo sessione NextAuth). Un update diretto salterebbe i punti all'autore.
   */
  static async setApprovalStatus(_postId: string, _status: 'approved' | 'rejected'): Promise<never> {
    throw new Error('La moderazione dei post si fa dal pannello admin del sito.');
  }

  /**
   * Fase 2: moderazione commenti via POST /api/admin/comments/[id]/approve del sito (aggiorna
   * il conteggio con increment_post_comments, non eseguibile dal client).
   */
  static async setCommentApprovalStatus(
    _commentId: string,
    _status: 'approved' | 'rejected'
  ): Promise<never> {
    throw new Error('La moderazione dei commenti si fa dal pannello admin del sito.');
  }
}

export default PostsService;
