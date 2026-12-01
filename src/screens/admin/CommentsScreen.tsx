/**
 * Admin · Approvazione commenti
 *
 * Porting di components/admin/comment-approval-panel.tsx del sito.
 * - GET  /api/admin/comments → { comments: [...] } (approved = false) con autore del commento,
 *   post di riferimento e autore del post.
 * - POST /api/admin/comments/{id}/approve (senza body) → { success } (o "Già approvato").
 *   Il commento diventa visibile, viene conteggiato e il proprietario del post riceve i punti.
 *
 * Il sito non ha un'azione "rifiuta" per i commenti (non esiste la route): qui si può solo
 * approvare, come nel pannello web. Il tocco sull'autore apre la sua scheda admin; "Apri post"
 * apre il dettaglio del post nell'app.
 */

import React, { useCallback } from 'react';
import { Text, View } from 'react-native';

import {
  adminDisplayName,
  adminGet,
  adminPost,
  asArray,
  formatAdminDateTime,
  type AdminProfileLite,
} from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminActionButtons,
  AdminButton,
  AdminScreen,
  AdminSection,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  ApprovalList,
  BlockTitle,
  CardHeader,
  LinkifiedText,
  PersonLine,
  notifySuccess,
  roleLabel,
  sharedStyles,
  withoutId,
} from './approvals-content/shared';

interface CommentPost {
  id?: string | null;
  author_id?: string | null;
  content?: string | null;
}

interface AdminComment {
  id: string;
  post_id?: string | null;
  user_id?: string | null;
  content?: string | null;
  created_at?: string | null;
  approved?: boolean | null;
  /** Join Supabase: di norma un oggetto, per sicurezza gestito anche come array */
  post?: CommentPost | CommentPost[] | null;
  user?: AdminProfileLite | null;
  post_author?: AdminProfileLite | null;
}

function commentPost(c: AdminComment): CommentPost | null {
  if (!c.post) return null;
  return Array.isArray(c.post) ? c.post[0] ?? null : c.post;
}

export default function CommentsScreen({ navigation }: AdminRouteProps<'AdminComments'>) {
  const p = useAdminPalette();

  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList<AdminComment[]>(
    async () => {
      const res = await adminGet<{ comments?: unknown }>('/api/admin/comments');
      return asArray<AdminComment>(res?.comments);
    }
  );

  const handleApprove = useCallback(
    async (commentId: string) => {
      await adminPost(`/api/admin/comments/${encodeURIComponent(commentId)}/approve`);
      notifySuccess();
      setData((prev) => withoutId(prev, commentId));
      void reload();
    },
    [setData, reload]
  );

  const renderItem = (c: AdminComment) => {
    const userId = c.user_id || c.user?.id || null;
    const post = commentPost(c);
    const postId = c.post_id || post?.id || null;
    const postAuthorId = post?.author_id || c.post_author?.id || null;
    const postExcerpt = (post?.content || '').trim();
    const subtitleParts = [c.user?.role ? roleLabel(c.user.role) : null, c.user?.email || null].filter(
      (v): v is string => !!v
    );

    return (
      <AdminSection>
        <CardHeader
          title={adminDisplayName(c.user, userId || 'Utente sconosciuto')}
          subtitle={subtitleParts.join(' · ') || null}
          meta={formatAdminDateTime(c.created_at)}
          titleLines={1}
          onPressTitle={userId ? () => navigation.navigate('AdminUserDetail', { userId }) : undefined}
        />

        <View style={[sharedStyles.quote, sharedStyles.gapTop, { borderLeftColor: p.border }]}>
          {c.content ? (
            <LinkifiedText text={c.content} />
          ) : (
            <Text style={[sharedStyles.hint, { color: p.tertiary }]}>Commento vuoto.</Text>
          )}
        </View>

        {c.post_author || postAuthorId ? (
          <PersonLine
            label="Post di"
            profile={c.post_author}
            fallback={postAuthorId ?? undefined}
            onPress={postAuthorId ? () => navigation.navigate('AdminUserDetail', { userId: postAuthorId }) : undefined}
          />
        ) : null}

        {postExcerpt ? (
          <>
            <BlockTitle>Post commentato</BlockTitle>
            <Text style={[sharedStyles.hint, { color: p.secondary }]} numberOfLines={3}>
              {postExcerpt}
            </Text>
          </>
        ) : null}

        {postId ? (
          <View style={sharedStyles.buttonsRow}>
            <AdminButton
              label="Apri post"
              icon="open-outline"
              variant="soft"
              size="sm"
              onPress={() => navigation.navigate('PostDetail', { postId })}
            />
          </View>
        ) : null}

        <AdminActionButtons
          hideReject
          approveLabel="Approva commento"
          approveConfirmTitle="Approvare il commento?"
          approveConfirmMessage="Diventerà visibile e i punti saranno assegnati al proprietario del post."
          onApprove={() => handleApprove(c.id)}
          onReject={() => undefined}
        />
      </AdminSection>
    );
  };

  return (
    <AdminScreen
      title="Approvazione commenti"
      subtitle={data ? (data.length === 1 ? '1 commento in attesa' : `${data.length} commenti in attesa`) : undefined}
      scroll={false}
    >
      <ApprovalList
        data={data}
        loading={loading}
        refreshing={refreshing}
        error={error}
        onRefresh={() => {
          void refresh();
        }}
        onRetry={() => {
          void reload();
        }}
        keyExtractor={(c) => c.id}
        renderItem={renderItem}
        loadingText="Caricamento commenti in attesa…"
        emptyText="Nessun commento in attesa di approvazione"
        header={
          <Text style={[sharedStyles.hint, sharedStyles.intro, { color: p.secondary }]}>
            {'I commenti sono visibili e conteggiati (con punti al proprietario del post) solo dopo l\'approvazione.'}
          </Text>
        }
      />
    </AdminScreen>
  );
}
