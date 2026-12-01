/**
 * Admin · Approvazione post
 *
 * Porting di components/admin/post-approval-panel.tsx del sito.
 * - GET  /api/admin/posts?status=pending|approved|rejected → { posts: [...] } con autore.
 * - POST /api/admin/posts/{id}/approve { action: 'approve' | 'reject' } → { success, status }.
 *   Approvando, l'autore host riceve i punti del post; in entrambi i casi riceve una notifica.
 *
 * Come sul sito la coda predefinita è "In attesa"; in più si possono consultare i post già
 * approvati (e toglierli dal feed) o rifiutati (e approvarli). Il post sparisce subito dalla
 * lista corrente dopo l'azione e la lista viene ricaricata.
 */

import React, { useCallback, useState } from 'react';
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
  AdminBadge,
  AdminScreen,
  AdminSection,
  AdminSegmented,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  ApprovalList,
  CardHeader,
  LinkifiedText,
  MediaGrid,
  VideoTile,
  notifySuccess,
  roleLabel,
  sharedStyles,
  withoutId,
} from './approvals-content/shared';

type PostStatus = 'pending' | 'approved' | 'rejected';

const STATUS_OPTIONS: ReadonlyArray<{ value: PostStatus; label: string }> = [
  { value: 'pending', label: 'In attesa' },
  { value: 'approved', label: 'Approvati' },
  { value: 'rejected', label: 'Rifiutati' },
];

interface AdminPost {
  id: string;
  content?: string | null;
  images?: string[] | null;
  video_url?: string | null;
  approval_status?: string | null;
  created_at?: string | null;
  author_id?: string | null;
  author?: AdminProfileLite | null;
}

function countLabel(n: number, status: PostStatus): string {
  if (status === 'pending') return n === 1 ? '1 post in attesa' : `${n} post in attesa`;
  if (status === 'approved') return n === 1 ? '1 post approvato' : `${n} post approvati`;
  return n === 1 ? '1 post rifiutato' : `${n} post rifiutati`;
}

export default function PostsScreen({ navigation }: AdminRouteProps<'AdminPosts'>) {
  const p = useAdminPalette();
  const [status, setStatus] = useState<PostStatus>('pending');

  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList<AdminPost[]>(
    async () => {
      const res = await adminGet<{ posts?: unknown }>('/api/admin/posts', { status });
      return asArray<AdminPost>(res?.posts);
    },
    [status]
  );

  const handleAction = useCallback(
    async (postId: string, action: 'approve' | 'reject') => {
      await adminPost(`/api/admin/posts/${encodeURIComponent(postId)}/approve`, { action });
      notifySuccess();
      // Il post cambia stato: esce dalla lista corrente
      setData((prev) => withoutId(prev, postId));
      void reload();
    },
    [setData, reload]
  );

  const renderItem = (post: AdminPost) => {
    const authorId = post.author_id || post.author?.id || null;
    const images = asArray<string>(post.images).filter((u) => typeof u === 'string' && u.length > 0);
    const content = (post.content || '').trim();
    const itemStatus = (post.approval_status || status) as string;
    const subtitleParts = [post.author?.role ? roleLabel(post.author.role) : null, post.author?.email || null].filter(
      (v): v is string => !!v
    );

    return (
      <AdminSection>
        <CardHeader
          title={adminDisplayName(post.author, authorId || 'Autore sconosciuto')}
          subtitle={subtitleParts.join(' · ') || null}
          meta={formatAdminDateTime(post.created_at)}
          right={<AdminBadge status={itemStatus} />}
          titleLines={1}
          onPressTitle={authorId ? () => navigation.navigate('AdminUserDetail', { userId: authorId }) : undefined}
        />

        {content ? (
          <LinkifiedText text={content} style={sharedStyles.gapTop} />
        ) : (
          <Text style={[sharedStyles.hint, sharedStyles.gapTop, { color: p.tertiary }]}>Post senza testo.</Text>
        )}

        {images.length > 0 ? <MediaGrid urls={images} columns={3} maxVisible={6} /> : null}
        {post.video_url ? <VideoTile url={post.video_url} label="Guarda il video del post" /> : null}

        {itemStatus === 'pending' ? (
          <AdminActionButtons
            approveConfirmTitle="Approvare il post?"
            approveConfirmMessage="Il post sarà visibile nel feed e l'autore riceverà una notifica."
            rejectConfirmTitle="Rifiutare il post?"
            rejectConfirmMessage="Il post non sarà pubblicato e l'autore riceverà una notifica."
            onApprove={() => handleAction(post.id, 'approve')}
            onReject={() => handleAction(post.id, 'reject')}
          />
        ) : itemStatus === 'approved' ? (
          <AdminActionButtons
            hideApprove
            rejectLabel="Togli dal feed"
            rejectConfirmTitle="Togliere il post dal feed?"
            rejectConfirmMessage="Il post passerà tra i rifiutati e l'autore riceverà una notifica."
            onApprove={() => undefined}
            onReject={() => handleAction(post.id, 'reject')}
          />
        ) : (
          <AdminActionButtons
            hideReject
            approveConfirmTitle="Approvare il post?"
            approveConfirmMessage="Il post diventerà visibile nel feed. Se l'autore è un host riceverà i punti del post (anche se li aveva già ricevuti in passato)."
            onApprove={() => handleAction(post.id, 'approve')}
            onReject={() => undefined}
          />
        )}
      </AdminSection>
    );
  };

  return (
    <AdminScreen
      title="Approvazione post"
      subtitle={data ? countLabel(data.length, status) : undefined}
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
        keyExtractor={(post) => post.id}
        renderItem={renderItem}
        loadingText="Caricamento post…"
        emptyText={
          status === 'pending'
            ? 'Nessun post in attesa di approvazione'
            : status === 'approved'
              ? 'Nessun post approvato'
              : 'Nessun post rifiutato'
        }
        emptyIcon={status === 'pending' ? 'checkmark-done-outline' : 'newspaper-outline'}
        header={
          <View>
            <Text style={[sharedStyles.hint, sharedStyles.intro, { color: p.secondary }]}>
              I post creati dagli utenti devono essere approvati prima di essere visibili nel feed.
            </Text>
            <AdminSegmented options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          </View>
        }
      />
    </AdminScreen>
  );
}
