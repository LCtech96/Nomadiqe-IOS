/**
 * Admin · Approvati non completati
 *
 * Porting di components/admin/approved-not-completed-panel.tsx del sito:
 *  - GET    /api/admin/waitlist/approved-not-completed → utenti approvati in waitlist che non si
 *    sono ancora registrati ("not_registered") o non hanno finito l'onboarding
 *    ("onboarding_incomplete", con fase e step attuali).
 *  - POST   /api/admin/send-onboarding-reminder { email, language } → email di sollecito nella
 *    lingua scelta (it / en / ru / fr / de).
 *  - DELETE /api/admin/users { userId: profile_id } se l'utente ha un profilo (eliminazione
 *    completa), altrimenti DELETE /api/admin/waitlist/approved-not-completed { email }
 *    (toglie solo la richiesta approvata in waitlist).
 * Come sul sito la lista si aggiorna da sola ogni 30 secondi mentre la schermata è aperta
 * (sospeso durante un'azione). In più: ricerca, filtro per stato e accesso alla scheda utente.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import { adminDelete, adminGet, adminPost, asArray, formatAdminDate } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminBadge,
  AdminButton,
  AdminRow,
  AdminScreen,
  AdminSearchBar,
  AdminSection,
  AdminSegmented,
  confirmAlert,
  useAdminAction,
  useAdminList,
} from './components/AdminUI';
import {
  RoleBadge,
  UsersListBody,
  UsersSummary,
  UsersToolbar,
  emitUserPatch,
  matchesQuery,
  openMail,
  openTel,
  usersStyles,
} from './users/UsersShared';

interface ApprovedNotCompletedUser {
  /** id della richiesta in waitlist */
  id: string;
  full_name: string | null;
  email: string | null;
  username: string | null;
  phone_number: string | null;
  role: string | null;
  created_at: string | null;
  status: 'not_registered' | 'onboarding_incomplete' | string;
  onboarding_phase?: string | null;
  onboarding_step?: number | null;
  profile_id?: string | null;
}

type EmailLocale = 'it' | 'en' | 'ru' | 'fr' | 'de';
type StatusFilter = 'all' | 'not_registered' | 'onboarding_incomplete';

const LOCALE_OPTIONS: ReadonlyArray<{ value: EmailLocale; label: string }> = [
  { value: 'it', label: 'Italiano' },
  { value: 'en', label: 'English' },
  { value: 'ru', label: 'Русский' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
];

const AUTO_REFRESH_MS = 30_000;

function statusLabel(u: ApprovedNotCompletedUser): string {
  if (u.onboarding_phase) return u.onboarding_phase;
  if (u.status === 'not_registered') return 'Non registrato';
  if (u.status === 'onboarding_incomplete') return 'Onboarding non completato';
  return u.status;
}

function personName(u: ApprovedNotCompletedUser): string {
  return (u.full_name || '').trim() || (u.username || '').trim() || (u.email || '').trim() || 'Utente';
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

export default function ApprovedIncompleteScreen({ navigation }: AdminRouteProps<'AdminApprovedIncomplete'>) {
  const action = useAdminAction();
  const { run, busyKey } = action;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [locale, setLocale] = useState<EmailLocale>('it');
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  const list = useAdminList<ApprovedNotCompletedUser[]>(async () => {
    const res = await adminGet<{ users?: unknown }>('/api/admin/waitlist/approved-not-completed');
    return asArray<ApprovedNotCompletedUser>(res?.users);
  });
  const { reload } = list;

  useEffect(() => {
    if (list.data) setLastUpdate(new Date());
  }, [list.data]);

  // Aggiornamento automatico ogni 30s mentre la schermata è a fuoco e nessuna azione è in corso
  const busyRef = useRef(false);
  busyRef.current = busyKey !== null;
  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => {
        if (!busyRef.current) void reload();
      }, AUTO_REFRESH_MS);
      return () => clearInterval(timer);
    }, [reload])
  );

  const users = useMemo(() => list.data ?? [], [list.data]);
  const notRegistered = useMemo(() => users.filter((u) => u.status === 'not_registered').length, [users]);

  const visible = useMemo(
    () =>
      users.filter((u) => {
        if (filter !== 'all' && u.status !== filter) return false;
        return matchesQuery(query, [u.full_name, u.email, u.username, u.phone_number, u.role]);
      }),
    [users, filter, query]
  );

  const localeLabel = LOCALE_OPTIONS.find((o) => o.value === locale)?.label ?? locale;

  const sendReminder = (u: ApprovedNotCompletedUser) => {
    const email = (u.email || '').trim();
    if (!email) return;
    confirmAlert(
      'Inviare il sollecito?',
      `Email di sollecito in ${localeLabel} a ${email}.`,
      () => {
        void run(`remind:${u.id}`, async () => {
          const res = await adminPost<{ messageId?: string; to?: string }>('/api/admin/send-onboarding-reminder', {
            email,
            language: locale,
          });
          Alert.alert(
            'Email inviata',
            res?.messageId
              ? `Sollecito a ${email}. ID Resend: ${res.messageId} (cerca in dashboard.resend.com se non arriva).`
              : `Sollecito inviato a ${email}.`
          );
        });
      },
      { confirmLabel: 'Invia' }
    );
  };

  const deleteUser = (u: ApprovedNotCompletedUser) => {
    const name = personName(u);
    confirmAlert(
      'Eliminare utente?',
      `${
        u.profile_id
          ? 'L\'utente verrà rimosso definitivamente dalla piattaforma e dal database (account, profilo, dati correlati e dalla waitlist).'
          : 'La richiesta in waitlist verrà eliminata definitivamente.'
      } L'operazione non è reversibile.\n\n${name}${u.email ? ` – ${u.email}` : ''}`,
      () => {
        void run(`delete:${u.id}`, async () => {
          if (u.profile_id) {
            await adminDelete('/api/admin/users', { userId: u.profile_id });
            emitUserPatch(u.profile_id, null);
          } else {
            await adminDelete('/api/admin/waitlist/approved-not-completed', { email: u.email });
          }
          list.setData((prev) => (prev ? prev.filter((x) => x.id !== u.id) : prev));
          Alert.alert(
            'Utente eliminato',
            u.profile_id
              ? 'L\'utente è stato rimosso definitivamente dalla piattaforma e dal database.'
              : 'La richiesta in waitlist è stata eliminata.'
          );
          void reload();
        });
      },
      { confirmLabel: 'Elimina definitivamente', destructive: true }
    );
  };

  const renderUser = (u: ApprovedNotCompletedUser) => {
    const reminding = busyKey === `remind:${u.id}`;
    const deleting = busyKey === `delete:${u.id}`;
    const rowBusy = reminding || deleting;
    const phone = (u.phone_number || '').trim();
    const profileId = u.profile_id;
    return (
      <AdminSection
        title={personName(u)}
        subtitle={u.username && (u.full_name || '').trim() ? `@${u.username}` : undefined}
        right={
          <AdminBadge label={statusLabel(u)} tone={u.status === 'not_registered' ? 'neutral' : 'warning'} />
        }
      >
        <AdminRow
          label="Email"
          icon="mail-outline"
          value={u.email}
          copyable
          onPress={u.email ? () => openMail(u.email) : undefined}
        />
        <AdminRow
          label="Cellulare"
          icon="call-outline"
          value={phone || null}
          mono
          copyable
          onPress={phone ? () => openTel(phone) : undefined}
        />
        <AdminRow label="Ruolo" icon="person-outline" value={<RoleBadge role={u.role} />} />
        {u.status === 'onboarding_incomplete' && u.onboarding_step != null ? (
          <AdminRow label="Step onboarding" icon="footsteps-outline" value={String(u.onboarding_step)} />
        ) : null}
        <AdminRow label="Data approvazione" icon="calendar-outline" value={formatAdminDate(u.created_at)} last />
        <View style={usersStyles.actions}>
          {profileId ? (
            <AdminButton
              label="Scheda"
              icon="person-circle-outline"
              variant="soft"
              tone="neutral"
              size="sm"
              onPress={() => navigation.navigate('AdminUserDetail', { userId: profileId })}
              style={usersStyles.grow}
            />
          ) : null}
          <AdminButton
            label="Invia sollecito"
            icon="mail-outline"
            variant="soft"
            tone="primary"
            size="sm"
            loading={reminding}
            disabled={!u.email || (busyKey !== null && !rowBusy) || deleting}
            onPress={() => sendReminder(u)}
            style={usersStyles.grow}
          />
          <AdminButton
            label="Elimina"
            icon="trash-outline"
            variant="soft"
            tone="error"
            size="sm"
            loading={deleting}
            disabled={(busyKey !== null && !rowBusy) || reminding}
            onPress={() => deleteUser(u)}
            style={usersStyles.grow}
          />
        </View>
      </AdminSection>
    );
  };

  const hasData = list.data !== null;
  const updatedText = lastUpdate
    ? `Aggiornato alle ${pad2(lastUpdate.getHours())}:${pad2(lastUpdate.getMinutes())}:${pad2(lastUpdate.getSeconds())} · auto-refresh 30s`
    : '—';

  return (
    <AdminScreen
      title="Approvati non completati"
      subtitle={hasData ? `${users.length} utenti` : undefined}
      scroll={false}
      rightAction={{
        icon: 'refresh',
        label: 'Aggiorna ora',
        loading: list.refreshing,
        onPress: () => {
          void list.refresh();
        },
      }}
    >
      {hasData ? (
        <UsersToolbar>
          <AdminSearchBar value={query} onChangeText={setQuery} placeholder="Cerca nome, email, telefono…" />
          <AdminSegmented<StatusFilter>
            options={[
              { value: 'all', label: 'Tutti', count: users.length },
              { value: 'not_registered', label: 'Non registrati', count: notRegistered },
              { value: 'onboarding_incomplete', label: 'Onboarding incompleto', count: users.length - notRegistered },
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
          void reload();
        }}
        onRefresh={() => {
          void list.refresh();
        }}
        loadingText="Caricamento utenti…"
        emptyText={
          users.length === 0
            ? 'Nessun utente approvato in attesa di completare l\'onboarding.'
            : 'Nessun utente corrisponde alla ricerca.'
        }
        emptyIcon="checkmark-done-outline"
        extraData={busyKey}
        header={
          <View>
            <AdminSection title="Lingua email" icon="language-outline" subtitle="Le email di sollecito verranno inviate in questa lingua">
              <AdminSegmented<EmailLocale>
                options={LOCALE_OPTIONS}
                value={locale}
                onChange={setLocale}
                style={styles.localeSegmented}
              />
            </AdminSection>
            <UsersSummary>
              {updatedText}
              {query.trim() || filter !== 'all' ? ` · mostrati ${visible.length} di ${users.length}` : ''}
            </UsersSummary>
          </View>
        }
      />
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  localeSegmented: { marginBottom: 0 },
});
