/**
 * Admin · Commissioni
 *
 * Porting di components/admin/user-commission-overrides-panel.tsx del sito (tab "Commissioni"):
 *  - GET /api/admin/users → elenco filtrato a host / creator / jolly (gli unici con override).
 *  - Tocco su un utente → foglio con piano pagamenti, % Nomadiqe effettiva, link referral attivi
 *    e form degli override (GET/PATCH /api/admin/users/{id}/commission-overrides, vedi
 *    users/CommissionOverrides.tsx).
 * Ricerca locale (email, nome, username, ruolo, id) e filtro per ruolo.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';

import { theme } from '../../theme';
import { adminGet, asArray } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminListItem,
  AdminScreen,
  AdminSearchBar,
  AdminSegmented,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  RoleBadge,
  UsersListBody,
  UsersSummary,
  UsersToolbar,
  applyUserPatch,
  matchesQuery,
  normRole,
  subscribeUserPatch,
  userDisplayName,
  type AdminUserRow,
} from './users/UsersShared';
import { COMMISSION_ROLES, CommissionOverridesSheet } from './users/CommissionOverrides';

type RoleFilter = 'all' | 'host' | 'creator' | 'jolly';

export default function CommissionsScreen({ navigation }: AdminRouteProps<'AdminCommissions'>) {
  const p = useAdminPalette();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RoleFilter>('all');
  const [selected, setSelected] = useState<AdminUserRow | null>(null);

  const list = useAdminList<AdminUserRow[]>(
    async () => {
      const res = await adminGet<{ users?: unknown }>('/api/admin/users', undefined, { timeoutMs: 60_000 });
      return asArray<AdminUserRow>(res?.users).filter((u) => COMMISSION_ROLES.includes(normRole(u.role)));
    },
    [],
    // Lista lunga: si aggiorna con pull-to-refresh
    { reloadOnFocus: false }
  );
  const { setData } = list;

  // Utenti eliminati / modificati nella scheda utente
  useEffect(
    () =>
      subscribeUserPatch((userId, patch) => {
        setData((prev) => applyUserPatch(prev, userId, patch));
      }),
    [setData]
  );

  const users = useMemo(() => list.data ?? [], [list.data]);

  const counts = useMemo(() => {
    const c = { host: 0, creator: 0, jolly: 0 };
    for (const u of users) {
      const r = normRole(u.role);
      if (r === 'host' || r === 'creator' || r === 'jolly') c[r] += 1;
    }
    return c;
  }, [users]);

  const visible = useMemo(
    () =>
      users.filter(
        (u) =>
          (filter === 'all' || normRole(u.role) === filter) &&
          matchesQuery(query, [u.email, u.full_name, u.username, u.role, u.id])
      ),
    [users, filter, query]
  );

  const openUser = useCallback((u: AdminUserRow) => setSelected(u), []);

  const renderUser = (u: AdminUserRow, index: number) => (
    <View style={[styles.row, { backgroundColor: p.card }, index === 0 && styles.firstRow]}>
      <AdminListItem
        title={userDisplayName(u)}
        subtitle={u.email}
        avatarUri={u.avatar_url}
        showAvatar
        right={<RoleBadge role={u.role} />}
        onPress={() => openUser(u)}
        last
      />
    </View>
  );

  const hasData = list.data !== null;

  return (
    <AdminScreen
      title="Commissioni"
      subtitle={hasData ? `${users.length} host, creator e jolly` : undefined}
      scroll={false}
    >
      {hasData ? (
        <UsersToolbar>
          <AdminSearchBar value={query} onChangeText={setQuery} placeholder="Cerca per email, nome, username…" />
          <AdminSegmented<RoleFilter>
            options={[
              { value: 'all', label: 'Tutti', count: users.length },
              { value: 'host', label: 'Host', count: counts.host },
              { value: 'creator', label: 'Creator', count: counts.creator },
              { value: 'jolly', label: 'Jolly', count: counts.jolly },
            ]}
            value={filter}
            onChange={setFilter}
          />
        </UsersToolbar>
      ) : null}
      <UsersListBody
        items={visible}
        keyExtractor={(u) => u.id}
        renderItem={renderUser}
        loading={list.loading}
        refreshing={list.refreshing}
        error={list.error}
        hasData={hasData}
        onRetry={() => {
          void list.reload();
        }}
        onRefresh={() => {
          void list.refresh();
        }}
        loadingText="Caricamento utenti…"
        emptyText={users.length === 0 ? 'Nessun utente host/creator/jolly trovato' : 'Nessun utente corrisponde alla ricerca.'}
        emptyIcon="pie-chart-outline"
        initialNumToRender={12}
        header={
          <UsersSummary>
            {query.trim() || filter !== 'all'
              ? `Mostrati ${visible.length} di ${users.length}. `
              : ''}
            Tocca un utente per vedere piano, % effettiva, link referral e impostare gli override.
          </UsersSummary>
        }
      />

      <CommissionOverridesSheet
        visible={!!selected}
        userId={selected?.id ?? null}
        title={selected ? `Commissioni · ${userDisplayName(selected)}` : 'Commissioni'}
        onClose={() => setSelected(null)}
        onOpenUser={(userId) => {
          setSelected(null);
          // Si naviga dopo la chiusura del foglio modale
          setTimeout(() => navigation.navigate('AdminUserDetail', { userId }), 350);
        }}
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  row: { borderRadius: theme.borderRadius.xl, marginBottom: theme.spacing.sm, overflow: 'hidden' },
  firstRow: { marginTop: 0 },
});
