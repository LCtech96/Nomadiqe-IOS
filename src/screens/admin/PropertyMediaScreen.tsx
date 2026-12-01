/**
 * Admin · Foto strutture host
 *
 * Porting di components/admin/property-media-approval-panel.tsx del sito.
 * - GET  /api/admin/property-media → { properties: [...] } (strutture con media_approval_status
 *   'pending', max 100, con proprietario).
 * - POST /api/admin/property-media { propertyId, action: 'approve' | 'reject' } → { success }.
 *
 * Ogni card mostra titolo, città, host (tocco → scheda admin dell'utente), la griglia delle
 * foto (tocco → viewer a schermo intero con scorrimento e zoom) e il video (si apre nel
 * browser). Approva / Rifiuta chiedono conferma; la struttura sparisce subito dalla coda e
 * la lista viene ricaricata.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import {
  adminGet,
  adminPost,
  asArray,
  formatAdminRelative,
  type AdminProfileLite,
} from '../../services/admin.service';
import { normalizeDisplayName } from '../../services/explore.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminActionButtons,
  AdminBadge,
  AdminScreen,
  AdminSearchBar,
  AdminSection,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  ApprovalList,
  CardHeader,
  MediaGrid,
  PersonLine,
  VideoTile,
  notifySuccess,
  sharedStyles,
  withoutId,
} from './approvals-content/shared';

interface PropertyMediaItem {
  id: string;
  owner_id?: string | null;
  title?: string | null;
  name?: string | null;
  city?: string | null;
  country?: string | null;
  images?: string[] | null;
  video_url?: string | null;
  media_approval_status?: string | null;
  updated_at?: string | null;
  owner?: AdminProfileLite | null;
}

function propertyTitle(item: PropertyMediaItem): string {
  return normalizeDisplayName(item.title || item.name || '') || 'Struttura senza titolo';
}

function propertyPlace(item: PropertyMediaItem): string {
  const city = (item.city || '').trim();
  const country = (item.country || '').trim();
  if (city && country) return `${city}, ${country}`;
  return city || country || 'Località non indicata';
}

export default function PropertyMediaScreen({ navigation }: AdminRouteProps<'AdminPropertyMedia'>) {
  const p = useAdminPalette();
  const [query, setQuery] = useState('');

  const { data, loading, refreshing, error, reload, refresh, setData } = useAdminList<PropertyMediaItem[]>(
    async () => {
      const res = await adminGet<{ properties?: unknown }>('/api/admin/property-media');
      return asArray<PropertyMediaItem>(res?.properties);
    }
  );

  // Ricerca locale per titolo, località o host
  const filtered = useMemo(() => {
    if (!data) return null;
    const q = query.trim().toLowerCase();
    if (!q) return data;
    return data.filter((item) =>
      [
        item.title,
        item.name,
        item.city,
        item.country,
        item.owner?.full_name,
        item.owner?.username,
        item.owner?.email,
      ].some((v) => (v || '').toLowerCase().includes(q))
    );
  }, [data, query]);

  const handleAction = useCallback(
    async (propertyId: string, action: 'approve' | 'reject') => {
      await adminPost('/api/admin/property-media', { propertyId, action });
      notifySuccess();
      setData((prev) => withoutId(prev, propertyId));
      void reload();
    },
    [setData, reload]
  );

  const renderItem = (item: PropertyMediaItem) => {
    const images = asArray<string>(item.images).filter((u) => typeof u === 'string' && u.length > 0);
    const ownerId = item.owner_id || item.owner?.id || null;
    return (
      <AdminSection>
        <CardHeader
          title={propertyTitle(item)}
          subtitle={propertyPlace(item)}
          meta={item.updated_at ? `Aggiornata ${formatAdminRelative(item.updated_at)}` : null}
          right={<AdminBadge status={item.media_approval_status || 'pending'} />}
        />
        <PersonLine
          label="Host"
          profile={item.owner}
          fallback={ownerId ?? undefined}
          onPress={ownerId ? () => navigation.navigate('AdminUserDetail', { userId: ownerId }) : undefined}
        />

        {images.length > 0 ? (
          <>
            <Text style={[sharedStyles.hint, sharedStyles.gapTop, { color: p.secondary }]}>
              {images.length === 1
                ? '1 immagine — tocca per ingrandire e zoomare'
                : `${images.length} immagini — tocca per ingrandire e zoomare`}
            </Text>
            <MediaGrid urls={images} columns={3} maxVisible={9} style={sharedStyles.gapTopSm} />
          </>
        ) : (
          <Text style={[sharedStyles.hint, sharedStyles.gapTop, { color: p.tertiary }]}>Nessuna immagine caricata.</Text>
        )}

        {item.video_url ? <VideoTile url={item.video_url} label="Guarda il video della struttura" /> : null}

        <AdminActionButtons
          approveLabel="Approva"
          rejectLabel="Rifiuta"
          approveConfirmTitle="Approvare i media?"
          approveConfirmMessage="Le immagini e il video saranno visibili pubblicamente nella struttura."
          rejectConfirmTitle="Rifiutare i media?"
          rejectConfirmMessage="I media non saranno visibili pubblicamente (restano visibili solo all'host)."
          onApprove={() => handleAction(item.id, 'approve')}
          onReject={() => handleAction(item.id, 'reject')}
        />
      </AdminSection>
    );
  };

  const total = data?.length ?? 0;
  const subtitle = data ? (total === 1 ? '1 struttura in attesa' : `${total} strutture in attesa`) : undefined;

  return (
    <AdminScreen title="Foto strutture host" subtitle={subtitle} scroll={false}>
      <ApprovalList
        data={filtered}
        loading={loading}
        refreshing={refreshing}
        error={error}
        onRefresh={() => {
          void refresh();
        }}
        onRetry={() => {
          void reload();
        }}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        loadingText="Caricamento media in approvazione…"
        emptyText={query.trim() ? 'Nessuna struttura trovata' : 'Nessuna struttura con media in attesa di approvazione'}
        emptyHint={query.trim() ? 'Prova con un altro nome, città o host.' : undefined}
        emptyIcon={query.trim() ? 'search-outline' : 'images-outline'}
        header={
          <View>
            <Text style={[sharedStyles.hint, sharedStyles.intro, { color: p.secondary }]}>
              Foto e video caricati dagli host: tocca una miniatura per aprire il viewer con lo zoom, poi
              approva o rifiuta la struttura.
            </Text>
            {total > 1 || query ? (
              <AdminSearchBar value={query} onChangeText={setQuery} placeholder="Cerca struttura, città o host" />
            ) : null}
          </View>
        }
      />
    </AdminScreen>
  );
}
