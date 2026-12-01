/**
 * Admin · Visibilità ruoli
 *
 * Porting di components/admin/role-visibility-panel.tsx del sito:
 *  - GET  /api/admin/role-visibility → ruoli con is_visible e display_order (tabella role_visibility).
 *  - POST /api/admin/role-visibility { visibility: { [ruolo]: boolean } } → mostra / nasconde un
 *    ruolo in fase di registrazione (waitlist) e durante l'onboarding.
 * Lo switch cambia subito (ottimistico) e torna com'era se il salvataggio non riesce.
 */

import React, { useState } from 'react';
import { Alert } from 'react-native';

import { adminGet, adminPost, asArray, errorMessage } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminScreen,
  AdminSection,
  useAdminList,
  type AdminIconName,
} from './components/AdminUI';
import { SwitchRow, roleLabel } from './users/UsersShared';

interface RoleRow {
  role: string;
  is_visible: boolean;
  display_order: number | null;
}

const ROLE_ICONS: Record<string, AdminIconName> = {
  host: 'business-outline',
  creator: 'person-circle-outline',
  jolly: 'briefcase-outline',
  traveler: 'people-outline',
};

export default function RoleVisibilityScreen(_props: AdminRouteProps<'AdminRoleVisibility'>) {
  const [savingRole, setSavingRole] = useState<string | null>(null);

  const list = useAdminList<RoleRow[]>(async () => {
    const res = await adminGet<{ roles?: unknown }>('/api/admin/role-visibility');
    return asArray<RoleRow>(res?.roles);
  });
  const { setData } = list;

  const roles = list.data ?? [];

  const setVisible = (role: string, isVisible: boolean) => {
    setData((prev) => (prev ? prev.map((r) => (r.role === role ? { ...r, is_visible: isVisible } : r)) : prev));
  };

  const handleToggle = async (role: string, isVisible: boolean) => {
    if (savingRole) return;
    setSavingRole(role);
    setVisible(role, isVisible);
    try {
      await adminPost('/api/admin/role-visibility', { visibility: { [role]: isVisible } });
    } catch (err) {
      setVisible(role, !isVisible);
      Alert.alert('Errore', errorMessage(err, 'Impossibile salvare.'));
    } finally {
      setSavingRole(null);
    }
  };

  const hasData = list.data !== null;

  let content: React.ReactNode;
  if (list.loading && !hasData) {
    content = <AdminLoading text="Caricamento ruoli…" />;
  } else if (list.error && !hasData) {
    content = (
      <AdminError
        message={list.error}
        onRetry={() => {
          void list.reload();
        }}
      />
    );
  } else if (roles.length === 0) {
    content = (
      <AdminEmpty
        icon="eye-off-outline"
        text="Nessun ruolo configurato"
        hint="Esegui la migration 97_ROLE_VISIBILITY.sql nel SQL editor di Supabase."
      />
    );
  } else {
    const visibleCount = roles.filter((r) => r.is_visible).length;
    content = (
      <>
        {list.error ? (
          <AdminNotice tone="warning" title="Aggiornamento non riuscito">
            {list.error}
          </AdminNotice>
        ) : null}
        <AdminNotice tone="info">
          I ruoli visibili sono mostrati agli utenti in fase di registrazione (waitlist) e durante l&apos;onboarding.
          Nascondi i ruoli che non vuoi offrire in questa fase.
        </AdminNotice>
        <AdminSection
          title="Ruoli"
          subtitle={`${visibleCount} di ${roles.length} visibili`}
          icon="eye-outline"
        >
          {roles.map((r, i) => (
            <SwitchRow
              key={r.role}
              title={roleLabel(r.role)}
              description={
                r.is_visible
                  ? 'Visibile in waitlist e onboarding'
                  : 'Nascosto: non si può scegliere in registrazione'
              }
              icon={ROLE_ICONS[r.role] ?? 'person-outline'}
              value={!!r.is_visible}
              onValueChange={(v) => {
                void handleToggle(r.role, v);
              }}
              busy={savingRole === r.role}
              disabled={savingRole !== null}
              showState
              last={i === roles.length - 1}
            />
          ))}
        </AdminSection>
        {visibleCount === 0 ? (
          <AdminNotice tone="warning">
            Tutti i ruoli sono nascosti: nessuno potrà scegliere un ruolo in registrazione.
          </AdminNotice>
        ) : null}
      </>
    );
  }

  return (
    <AdminScreen
      title="Visibilità ruoli"
      subtitle="Waitlist e onboarding"
      onRefresh={hasData ? list.refresh : undefined}
      refreshing={list.refreshing}
    >
      {content}
    </AdminScreen>
  );
}
