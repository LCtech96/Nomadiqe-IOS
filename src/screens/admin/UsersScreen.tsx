/**
 * Admin · Utenti registrati
 *
 * Porting di components/admin/users-panel.tsx del sito (tab "Utenti"):
 *  - GET    /api/admin/users → tutti i profili (il server pagina a blocchi di 1000), con
 *    toggle funzione, livello struttura, sblocco host e verifica creator.
 *  - PATCH  /api/admin/users { userId, structureLevel } → livello struttura host (— / 1-4).
 *  - POST   /api/admin/send-email { userId, subject, message } → email dall'admin.
 *  - DELETE /api/admin/users { userId } → eliminazione definitiva (RPC admin_delete_user).
 * Ricerca locale (email, nome, username, telefono, ruolo, id) come sul sito, più filtri per
 * ruolo e per stato (host da sbloccare, creator da verificare). Tocco su un utente → scheda
 * completa (AdminUserDetail) con toggle, sblocco/verifica, immagini e azioni.
 *
 * La lista può contenere migliaia di righe: FlatList con righe memoizzate e nessuna ricarica
 * automatica al ritorno; la scheda utente comunica le modifiche con emitUserPatch.
 */

import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../theme';
import { Avatar } from '../../components/ui';
import {
  adminDelete,
  adminGet,
  adminPatch,
  adminPost,
  asArray,
  formatAdminDate,
} from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminBadge,
  AdminButton,
  AdminScreen,
  AdminSearchBar,
  AdminSegmented,
  confirmAlert,
  useAdminAction,
  useAdminList,
  useAdminPalette,
} from './components/AdminUI';
import {
  EmailComposeModal,
  FeatureChips,
  LevelPicker,
  RoleBadge,
  UsersListBody,
  UsersSummary,
  UsersToolbar,
  applyUserPatch,
  getRoleFeatures,
  matchesQuery,
  normRole,
  subscribeUserPatch,
  userDisplayName,
  userStatus,
  type AdminUserRow,
} from './users/UsersShared';

type UserFilter = 'all' | 'host' | 'creator' | 'jolly' | 'traveler' | 'other' | 'host_unlock' | 'creator_verify';

const MAIN_ROLES = new Set(['host', 'creator', 'jolly', 'traveler']);

function isHostAwaitingUnlock(u: AdminUserRow): boolean {
  return normRole(u.role) === 'host' && !u.payment_activation_approved && !!u.onboarding_completed;
}

function isCreatorToVerify(u: AdminUserRow): boolean {
  return normRole(u.role) === 'creator' && !u.creator_verified_at;
}

function matchesFilter(u: AdminUserRow, filter: UserFilter): boolean {
  const r = normRole(u.role);
  switch (filter) {
    case 'all':
      return true;
    case 'other':
      return !MAIN_ROLES.has(r);
    case 'host_unlock':
      return isHostAwaitingUnlock(u);
    case 'creator_verify':
      return isCreatorToVerify(u);
    default:
      return r === filter;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Riga utente (memoizzata: la lista può avere migliaia di elementi)
// ─────────────────────────────────────────────────────────────────────────────

interface UserCardProps {
  user: AdminUserRow;
  levelBusy: boolean;
  deleting: boolean;
  actionsDisabled: boolean;
  onOpen: (u: AdminUserRow) => void;
  onEmail: (u: AdminUserRow) => void;
  onDelete: (u: AdminUserRow) => void;
  onLevel: (u: AdminUserRow, level: number | null) => void;
}

const UserCard = memo(function UserCard({
  user: u,
  levelBusy,
  deleting,
  actionsDisabled,
  onOpen,
  onEmail,
  onDelete,
  onLevel,
}: UserCardProps) {
  const p = useAdminPalette();
  const status = userStatus(u);
  const features = getRoleFeatures(u.role);
  const isHost = normRole(u.role) === 'host';
  const name = userDisplayName(u);

  return (
    <View style={[styles.card, { backgroundColor: p.card }]}>
      <TouchableOpacity
        onPress={() => onOpen(u)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Apri la scheda di ${name}`}
        style={styles.cardTop}
      >
        <Avatar uri={u.avatar_url} size={42} />
        <View style={styles.cardBody}>
          <Text style={[styles.name, { color: p.text }]} numberOfLines={1}>
            {name}
          </Text>
          {u.email ? (
            <Text style={[styles.meta, { color: p.secondary }]} numberOfLines={1}>
              {u.email}
            </Text>
          ) : null}
          {u.phone_number ? (
            <Text style={[styles.meta, { color: p.secondary }]} numberOfLines={1}>
              {u.phone_number}
            </Text>
          ) : null}
          <View style={styles.badges}>
            <RoleBadge role={u.role} />
            {status ? <AdminBadge label={status.label} tone={status.tone} /> : null}
            {u.created_at ? (
              <Text style={[styles.date, { color: p.tertiary }]}>dal {formatAdminDate(u.created_at)}</Text>
            ) : null}
          </View>
        </View>
        <Ionicons name="chevron-forward" size={18} color={p.tertiary} />
      </TouchableOpacity>

      {features.length > 0 ? <FeatureChips record={u} features={features} style={styles.chips} /> : null}

      {isHost ? (
        <View style={styles.levelBlock}>
          <Text style={[styles.levelLabel, { color: p.secondary }]}>Livello struttura</Text>
          <LevelPicker
            value={u.structure_level}
            onChange={(level) => onLevel(u, level)}
            busy={levelBusy}
            disabled={actionsDisabled}
          />
        </View>
      ) : null}

      <View style={[styles.actions, { borderTopColor: p.border }]}>
        <AdminButton
          label="Dettagli"
          icon="person-circle-outline"
          variant="soft"
          tone="primary"
          size="sm"
          onPress={() => onOpen(u)}
          style={styles.grow}
        />
        <AdminButton
          label="Email"
          icon="mail-outline"
          variant="soft"
          tone="neutral"
          size="sm"
          disabled={!u.email || actionsDisabled}
          onPress={() => onEmail(u)}
          style={styles.grow}
        />
        <AdminButton
          label="Elimina"
          icon="trash-outline"
          variant="soft"
          tone="error"
          size="sm"
          loading={deleting}
          disabled={actionsDisabled}
          onPress={() => onDelete(u)}
          style={styles.grow}
        />
      </View>
    </View>
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// Schermata
// ─────────────────────────────────────────────────────────────────────────────

export default function UsersScreen({ navigation }: AdminRouteProps<'AdminUsers'>) {
  const action = useAdminAction();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<UserFilter>('all');
  const [emailTarget, setEmailTarget] = useState<AdminUserRow | null>(null);
  const [sendingEmail, setSendingEmail] = useState(false);

  const list = useAdminList<AdminUserRow[]>(
    async () => {
      const res = await adminGet<{ users?: unknown }>('/api/admin/users', undefined, { timeoutMs: 60_000 });
      return asArray<AdminUserRow>(res?.users);
    },
    [],
    // Migliaia di righe: niente ricarica a ogni ritorno (pull-to-refresh o pulsante in alto)
    { reloadOnFocus: false }
  );

  const { setData } = list;

  // Modifiche fatte nella scheda utente (toggle, sblocco, verifica, eliminazione)
  useEffect(
    () =>
      subscribeUserPatch((userId, patch) => {
        setData((prev) => applyUserPatch(prev, userId, patch));
      }),
    [setData]
  );

  const users = useMemo(() => list.data ?? [], [list.data]);

  const counts = useMemo(() => {
    const c = { host: 0, creator: 0, jolly: 0, traveler: 0, other: 0, host_unlock: 0, creator_verify: 0 };
    for (const u of users) {
      const r = normRole(u.role);
      if (r === 'host' || r === 'creator' || r === 'jolly' || r === 'traveler') c[r] += 1;
      else c.other += 1;
      if (isHostAwaitingUnlock(u)) c.host_unlock += 1;
      if (isCreatorToVerify(u)) c.creator_verify += 1;
    }
    return c;
  }, [users]);

  const visible = useMemo(
    () =>
      users.filter(
        (u) =>
          matchesFilter(u, filter) &&
          matchesQuery(query, [u.email, u.full_name, u.username, u.phone_number, u.role, u.id])
      ),
    [users, filter, query]
  );

  const openUser = useCallback(
    (u: AdminUserRow) => {
      navigation.navigate('AdminUserDetail', { userId: u.id });
    },
    [navigation]
  );

  const openEmail = useCallback((u: AdminUserRow) => {
    setEmailTarget(u);
  }, []);

  const { run } = action;

  const deleteUser = useCallback(
    (u: AdminUserRow) => {
      const name = userDisplayName(u);
      confirmAlert(
        'Eliminare utente?',
        `Eliminerai definitivamente ${name}. Questa azione non può essere annullata.`,
        () => {
          void run(`delete:${u.id}`, async () => {
            await adminDelete('/api/admin/users', { userId: u.id });
            setData((prev) => applyUserPatch(prev, u.id, null));
            Alert.alert('Utente eliminato', 'L\'utente è stato rimosso dal database.');
          });
        },
        { confirmLabel: 'Elimina definitivamente', destructive: true }
      );
    },
    [run, setData]
  );

  const changeLevel = useCallback(
    (u: AdminUserRow, level: number | null) => {
      void run(`level:${u.id}`, async () => {
        await adminPatch('/api/admin/users', { userId: u.id, structureLevel: level });
        setData((prev) => applyUserPatch(prev, u.id, { structure_level: level }));
      });
    },
    [run, setData]
  );

  const sendEmail = async (subject: string, message: string) => {
    if (!emailTarget) return;
    const target = emailTarget;
    setSendingEmail(true);
    try {
      const res = await run(
        `email:${target.id}`,
        () => adminPost<{ success?: boolean }>('/api/admin/send-email', { userId: target.id, subject, message }),
        { errorFallback: 'Invio non riuscito.' }
      );
      if (res !== undefined) {
        setEmailTarget(null);
        Alert.alert('Email inviata', `Messaggio inviato a ${target.email || userDisplayName(target)}.`);
      }
    } finally {
      setSendingEmail(false);
    }
  };

  const busyKey = action.busyKey;
  const hasData = list.data !== null;

  const renderUser = (u: AdminUserRow) => (
    <UserCard
      user={u}
      levelBusy={busyKey === `level:${u.id}`}
      deleting={busyKey === `delete:${u.id}`}
      actionsDisabled={busyKey !== null && (busyKey.startsWith('level:') || busyKey.startsWith('delete:'))}
      onOpen={openUser}
      onEmail={openEmail}
      onDelete={deleteUser}
      onLevel={changeLevel}
    />
  );

  return (
    <AdminScreen
      title="Utenti registrati"
      subtitle={hasData ? `${users.length} utenti` : undefined}
      scroll={false}
      rightAction={{
        icon: 'refresh',
        label: 'Aggiorna',
        loading: list.refreshing,
        onPress: () => {
          void list.refresh();
        },
      }}
    >
      {hasData ? (
        <UsersToolbar>
          <AdminSearchBar
            value={query}
            onChangeText={setQuery}
            placeholder="Cerca email, nome, username, telefono, ruolo o id…"
          />
          <AdminSegmented<UserFilter>
            options={[
              { value: 'all', label: 'Tutti', count: users.length },
              { value: 'host', label: 'Host', count: counts.host },
              { value: 'creator', label: 'Creator', count: counts.creator },
              { value: 'jolly', label: 'Jolly', count: counts.jolly },
              { value: 'traveler', label: 'Traveler', count: counts.traveler },
              { value: 'host_unlock', label: 'Host da sbloccare', count: counts.host_unlock },
              { value: 'creator_verify', label: 'Creator da verificare', count: counts.creator_verify },
              { value: 'other', label: 'Altri', count: counts.other },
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
        emptyText={users.length === 0 ? 'Nessun utente registrato.' : 'Nessun utente corrisponde alla ricerca.'}
        emptyIcon="people-outline"
        extraData={busyKey}
        initialNumToRender={6}
        header={
          query.trim() || filter !== 'all' ? (
            <UsersSummary>
              Mostrati {visible.length} di {users.length} utenti
            </UsersSummary>
          ) : (
            <UsersSummary>
              Tutti gli utenti. Tocca un utente per vedere info complete, immagini, toggle e approvare o revocare
              l&apos;accesso.
            </UsersSummary>
          )
        }
      />

      <EmailComposeModal
        visible={!!emailTarget}
        title="Invia email all'utente"
        recipient={emailTarget ? `${userDisplayName(emailTarget)}${emailTarget.email ? ` · ${emailTarget.email}` : ''}` : null}
        description="L'email parte dall'indirizzo di Nomadiqe con il layout standard del sito."
        sending={sendingEmail}
        onCancel={() => setEmailTarget(null)}
        onSend={(subject, message) => {
          void sendEmail(subject, message);
        }}
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: theme.borderRadius['2xl'],
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  cardBody: { flex: 1, minWidth: 0 },
  name: { ...theme.typography.subheadline, fontWeight: '700' },
  meta: { ...theme.typography.caption1, marginTop: 1 },
  badges: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  date: { ...theme.typography.caption2 },
  chips: { marginTop: theme.spacing.sm },
  levelBlock: { marginTop: theme.spacing.sm },
  levelLabel: { ...theme.typography.caption1, fontWeight: '600', marginBottom: 6 },
  actions: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.md,
    paddingTop: theme.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  grow: { flex: 1 },
});
