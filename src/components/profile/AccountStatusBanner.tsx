/**
 * Stato dell'account in revisione (SPEC §10 n. 13, 34, 45), come i banner di app/profile/page.tsx
 * del sito (righe 1263-1315):
 *  - jolly con jolly_approval_status 'pending' → "Registrazione completata", in attesa di approvazione
 *    ('rejected' → richiesta non approvata);
 *  - host con dashboard_enabled e ql_embed_enabled entrambi false → "Profilo in attesa di attivazione".
 * Con `kind="calendarLocked"` (scheda struttura host) spiega invece che il calendario si attiva con
 * l'approvazione, al posto della vecchia nota grigia.
 *
 * Non mostra nulla se non c'è niente da dire (restituisce null). Solo lettura del profilo già
 * caricato (AuthContext): nessuna scrittura.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { useRevenueT, type RevenueKey } from '../../i18n/revenue';
import { theme } from '../../theme';
import type { UserProfile } from '../../types';

export type AccountStatusKind = 'hostPending' | 'jollyPending' | 'jollyRejected' | 'calendarLocked';

type StatusProfile = Pick<
  UserProfile,
  'role' | 'jolly_approval_status' | 'dashboard_enabled' | 'ql_embed_enabled' | 'calendar_enabled'
>;

/** Stato da mostrare nel Profilo (null = nessun banner). Stesse condizioni del sito. */
export function resolveAccountStatus(profile: StatusProfile | null | undefined): AccountStatusKind | null {
  if (!profile) return null;
  const role = String(profile.role ?? '').trim().toLowerCase();
  if (role === 'jolly') {
    const approval = String(profile.jolly_approval_status ?? '').trim().toLowerCase();
    if (approval === 'pending') return 'jollyPending';
    if (approval === 'rejected') return 'jollyRejected';
    return null;
  }
  if (role === 'host' && profile.dashboard_enabled === false && profile.ql_embed_enabled === false) {
    return 'hostPending';
  }
  return null;
}

const TEXT_KEYS: Record<AccountStatusKind, { title: RevenueKey; subtitle?: RevenueKey; body: RevenueKey }> = {
  hostPending: {
    title: 'onboarding.statusHostPendingTitle',
    subtitle: 'onboarding.statusHostPendingSubtitle',
    body: 'onboarding.statusHostPendingBody',
  },
  jollyPending: {
    title: 'onboarding.statusJollyPendingTitle',
    subtitle: 'onboarding.statusJollyPendingSubtitle',
    body: 'onboarding.statusJollyPendingBody',
  },
  jollyRejected: {
    title: 'onboarding.statusJollyRejectedTitle',
    body: 'onboarding.statusJollyRejectedBody',
  },
  calendarLocked: {
    title: 'onboarding.statusCalendarLockedTitle',
    body: 'onboarding.statusCalendarLockedBody',
  },
};

const ICONS: Record<AccountStatusKind, keyof typeof Ionicons.glyphMap> = {
  hostPending: 'shield-half-outline',
  jollyPending: 'shield-half-outline',
  jollyRejected: 'alert-circle-outline',
  calendarLocked: 'calendar-outline',
};

interface AccountStatusBannerProps {
  /** Profilo dell'utente (AuthContext). Ignorato se `kind` è indicato. */
  profile?: StatusProfile | null;
  /** Stato esplicito (es. 'calendarLocked' nella scheda struttura). */
  kind?: AccountStatusKind | null;
  /** Se presente mostra "Aggiorna" (es. refreshProfile per vedere subito l'approvazione). */
  onRefresh?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function AccountStatusBanner({ profile, kind, onRefresh, style }: AccountStatusBannerProps) {
  const { isDark } = useTheme();
  const t = useRevenueT();
  const status = kind ?? resolveAccountStatus(profile);
  if (!status) return null;

  const keys = TEXT_KEYS[status];
  const palette = isDark
    ? {
        bg: 'rgba(146,64,14,0.22)',
        border: 'rgba(180,83,9,0.6)',
        iconBg: 'rgba(146,64,14,0.45)',
        icon: '#FCD34D',
        title: '#FEF3C7',
        text: '#FDE68A',
      }
    : {
        bg: '#FFFBEB',
        border: '#FCD34D',
        iconBg: 'rgba(253,230,138,0.7)',
        icon: '#B45309',
        title: '#78350F',
        text: '#92400E',
      };

  return (
    <View
      style={[styles.card, { backgroundColor: palette.bg, borderColor: palette.border }, style]}
      accessibilityRole="summary"
    >
      <View style={styles.row}>
        <View style={[styles.iconWrap, { backgroundColor: palette.iconBg }]}>
          <Ionicons name={ICONS[status]} size={20} color={palette.icon} />
        </View>
        <View style={styles.texts}>
          <Text style={[styles.title, { color: palette.title }]}>{t(keys.title)}</Text>
          {keys.subtitle ? <Text style={[styles.subtitle, { color: palette.text }]}>{t(keys.subtitle)}</Text> : null}
          <Text style={[styles.body, { color: palette.text }]}>{t(keys.body)}</Text>
          {onRefresh ? (
            <TouchableOpacity onPress={onRefresh} hitSlop={8} style={styles.refresh} accessibilityRole="button">
              <Ionicons name="refresh" size={14} color={palette.title} />
              <Text style={[styles.refreshText, { color: palette.title }]}>{t('onboarding.statusRefresh')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export default AccountStatusBanner;

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.md,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  texts: { flex: 1, gap: 4 },
  title: { ...theme.typography.subheadline, fontWeight: '700' },
  subtitle: { ...theme.typography.footnote },
  body: { ...theme.typography.footnote, opacity: 0.95 },
  refresh: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: theme.spacing.xs,
  },
  refreshText: { ...theme.typography.footnote, fontWeight: '600' },
});
