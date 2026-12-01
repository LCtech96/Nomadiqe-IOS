/**
 * Selettore di un utente (pannello admin nativo, usato da ChatScreen).
 *
 * L'elenco arriva da GET /api/admin/users (tutti i profili, anche migliaia: il filtro è
 * locale) e resta in memoria per qualche minuto, così riaprire il selettore è immediato.
 * Ricerca per nome, username, email o id; filtro per ruolo; se si incolla un id utente
 * (UUID) che non è nell'elenco si può usare comunque.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Modal, FlatList, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../../theme';
import { resolveMediaUrl } from '../../../services/explore.service';
import { adminDisplayName, adminGet, asArray, errorMessage } from '../../../services/admin.service';
import {
  AdminError,
  AdminListItem,
  AdminLoading,
  AdminSearchBar,
  AdminSegmented,
  useAdminPalette,
  useIsAdmin,
} from '../components/AdminUI';
import { RoleBadge, includesQuery, isUuid, type AdminUserRef } from './shared';

interface DirectoryUser extends AdminUserRef {
  created_at?: string | null;
}

/** Cache dell'elenco utenti condivisa tra le aperture del selettore. */
let directoryCache: { at: number; users: DirectoryUser[] } | null = null;
const CACHE_MS = 5 * 60_000;
/** L'elenco completo dei profili può essere grande: timeout più ampio. */
const LOAD_TIMEOUT_MS = 60_000;

function freshCache(): DirectoryUser[] | null {
  return directoryCache && Date.now() - directoryCache.at < CACHE_MS ? directoryCache.users : null;
}

/** Elenco di tutti gli utenti (per il selettore), caricato solo quando `enabled` e solo per gli admin. */
function useAdminUserDirectory(enabled: boolean) {
  const isAdmin = useIsAdmin();
  const [users, setUsers] = useState<DirectoryUser[] | null>(() => freshCache());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(
    async (force: boolean) => {
      if (!isAdmin) return;
      const cached = force ? null : freshCache();
      if (cached) {
        setUsers(cached);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await adminGet<{ users?: unknown } | null>('/api/admin/users', undefined, {
          timeoutMs: LOAD_TIMEOUT_MS,
        });
        const list = asArray<DirectoryUser>(res?.users).filter((u) => u && typeof u.id === 'string');
        directoryCache = { at: Date.now(), users: list };
        if (mounted.current) setUsers(list);
      } catch (err) {
        if (mounted.current) setError(errorMessage(err, 'Impossibile caricare gli utenti.'));
      } finally {
        if (mounted.current) setLoading(false);
      }
    },
    [isAdmin]
  );

  useEffect(() => {
    if (enabled) void load(false);
  }, [enabled, load]);

  return { users, loading, error, reload: () => load(true) };
}

type RoleFilter = 'all' | 'host' | 'creator' | 'jolly' | 'traveler';

const ROLE_OPTIONS: ReadonlyArray<{ value: RoleFilter; label: string }> = [
  { value: 'all', label: 'Tutti' },
  { value: 'host', label: 'Host' },
  { value: 'creator', label: 'Creator' },
  { value: 'jolly', label: 'Jolly' },
  { value: 'traveler', label: 'Viaggiatori' },
];

export interface UserPickerModalProps {
  visible: boolean;
  title: string;
  /** Utente da non proporre (es. quello già scelto nell'altro campo) */
  excludeId?: string | null;
  onSelect: (user: AdminUserRef) => void;
  onClose: () => void;
}

export default function UserPickerModal({ visible, title, excludeId, onSelect, onClose }: UserPickerModalProps) {
  const p = useAdminPalette();
  const { users, loading, error, reload } = useAdminUserDirectory(visible);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<RoleFilter>('all');

  // Ricerca azzerata a ogni apertura
  useEffect(() => {
    if (visible) setQuery('');
  }, [visible]);

  const filtered = useMemo(() => {
    const list = users ?? [];
    return list.filter((u) => {
      if (excludeId && u.id === excludeId) return false;
      if (role !== 'all') {
        const r = String(u.role ?? '').toLowerCase();
        if (role === 'traveler' ? r !== 'traveler' && r !== 'guest' : r !== role) return false;
      }
      return includesQuery(query, [u.full_name, u.username, u.email, u.id]);
    });
  }, [users, excludeId, role, query]);

  const trimmed = query.trim();
  const pastedId = isUuid(trimmed) && !(users ?? []).some((u) => u.id.toLowerCase() === trimmed.toLowerCase()) ? trimmed : null;

  const renderItem = useCallback(
    ({ item, index }: { item: DirectoryUser; index: number }) => (
      <AdminListItem
        title={adminDisplayName(item, item.id.slice(0, 8))}
        subtitle={[item.username ? `@${item.username}` : null, item.email].filter(Boolean).join(' · ') || null}
        avatarUri={resolveMediaUrl(item.avatar_url) || null}
        showAvatar
        badge={<RoleBadge role={item.role} />}
        onPress={() => onSelect(item)}
        chevron={false}
        last={index === filtered.length - 1}
      />
    ),
    [filtered.length, onSelect]
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: p.bg }]}>
        <View style={[styles.header, { borderBottomColor: p.border }]}>
          <Text style={[styles.headerTitle, { color: p.text }]} numberOfLines={1}>
            {title}
          </Text>
          <TouchableOpacity
            onPress={onClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Chiudi"
            style={[styles.closeBtn, { backgroundColor: p.card }]}
          >
            <Ionicons name="close" size={22} color={p.text} />
          </TouchableOpacity>
        </View>

        <View style={styles.filters}>
          <AdminSearchBar
            value={query}
            onChangeText={setQuery}
            placeholder="Cerca per nome, username, email o id"
            loading={loading && users !== null}
          />
          <AdminSegmented<RoleFilter> options={ROLE_OPTIONS} value={role} onChange={setRole} />
        </View>

        {users === null && loading ? <AdminLoading text="Caricamento utenti…" /> : null}
        {users === null && !loading && error ? <AdminError message={error} onRetry={() => void reload()} /> : null}

        {users !== null ? (
          <FlatList
            data={filtered}
            keyExtractor={(u) => u.id}
            renderItem={renderItem}
            ListHeaderComponent={
              pastedId ? (
                <AdminListItem
                  title="Usa questo id utente"
                  subtitle={pastedId}
                  icon="key-outline"
                  onPress={() => onSelect({ id: pastedId })}
                />
              ) : undefined
            }
            ListEmptyComponent={
              !pastedId ? (
                <Text style={[styles.empty, { color: p.secondary }]}>
                  {trimmed ? 'Nessun utente corrisponde alla ricerca.' : 'Nessun utente.'}
                </Text>
              ) : undefined
            }
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={20}
            maxToRenderPerBatch={20}
            windowSize={11}
          />
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700', flex: 1 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filters: { paddingHorizontal: theme.spacing.screenPadding, paddingTop: theme.spacing.md },
  listContent: { paddingBottom: 48 },
  empty: { ...theme.typography.footnote, textAlign: 'center', paddingVertical: theme.spacing['2xl'] },
});
