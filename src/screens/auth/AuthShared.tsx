/**
 * Componenti e hook condivisi dalle schermate di autenticazione.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { config } from '../../constants/config';
import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { useAuthTexts } from './authTexts';

/** Apre una pagina del sito (es. /legal/privacy) nel browser di sistema (expo-web-browser non è installato). */
export function openWebsitePage(path: string): void {
  const url = `${config.website.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  Linking.openURL(url).catch((err) => console.warn('[auth] Impossibile aprire', url, err));
}

/**
 * true se lo stack corrente ha la schermata `name`. SignUpScreen è montata anche
 * nel GuestStack (PropertyGuestView, SignUp, SignIn, ForgotPassword e VerifyEmail).
 */
export function hasRoute(navigation: { getState: () => { routeNames?: readonly string[] } | undefined }, name: string): boolean {
  try {
    return !!navigation.getState()?.routeNames?.includes(name);
  } catch {
    return false;
  }
}

/** Conto alla rovescia per "invia di nuovo" (limite Supabase/Resend: ~60 s tra due invii). */
export function useCooldown(): [number, (seconds?: number) => void] {
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (remaining <= 0) return;
    const id = setTimeout(() => setRemaining((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [remaining]);

  const start = useCallback((seconds = 60) => setRemaining(seconds), []);

  return [remaining, start];
}

/** Colori testo secondari secondo il tema. */
export function useAuthColors() {
  const { isDark } = useTheme();
  return {
    isDark,
    background: isDark ? theme.colors.dark.background : theme.colors.light.background,
    text: isDark ? theme.colors.dark.label : theme.colors.light.label,
    secondary: isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel,
    tertiary: isDark ? theme.colors.dark.tertiaryLabel : theme.colors.light.tertiaryLabel,
    card: isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.secondaryBackground,
    separator: isDark ? theme.colors.dark.separator : theme.colors.light.opaqueSeparator,
  };
}

/** Intestazione di stato (icona + titolo + testo) per i passi informativi. */
export function AuthStatusHeader({
  icon,
  iconColor = theme.colors.primary.blue,
  title,
  message,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  title: string;
  message?: string;
}) {
  const colors = useAuthColors();
  return (
    <View style={styles.statusHeader}>
      <Ionicons name={icon} size={72} color={iconColor} style={styles.statusIcon} />
      <Text style={[styles.statusTitle, { color: colors.text }]}>{title}</Text>
      {message ? <Text style={[styles.statusMessage, { color: colors.secondary }]}>{message}</Text> : null}
    </View>
  );
}

/**
 * I tre passi dopo la registrazione: email → password sul sito → accesso nell'app.
 * (Supabase Auth v2.198 cancella la password se un account non confermato viene
 * confermato via magic link/OTP: per questo la password si crea solo dal link
 * /auth/verify-email?ct=... del sito.)
 */
export function WebsitePasswordSteps({ email }: { email: string }) {
  const colors = useAuthColors();
  const { tx } = useAuthTexts();
  const steps = [tx('auth.verify.step1'), tx('auth.verify.step2'), tx('auth.verify.step3')];

  return (
    <View>
      <Text style={[styles.sentTo, { color: colors.secondary }]}>{tx('auth.verify.sentTo')}</Text>
      <Text style={[styles.email, { color: theme.colors.primary.blue }]}>{email}</Text>
      <View style={[styles.stepsCard, { backgroundColor: colors.card }]}>
        {steps.map((step, i) => (
          <View key={i} style={[styles.stepRow, i < steps.length - 1 && styles.stepRowSpacing]}>
            <View style={styles.stepBadge}>
              <Text style={styles.stepBadgeText}>{i + 1}</Text>
            </View>
            <Text style={[styles.stepText, { color: colors.text }]}>{step}</Text>
          </View>
        ))}
      </View>
      <Text style={[styles.note, { color: colors.tertiary }]}>{tx('auth.verify.note')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  statusHeader: {
    alignItems: 'center',
    marginBottom: theme.spacing['2xl'],
  },
  statusIcon: {
    marginBottom: theme.spacing.xl,
  },
  statusTitle: {
    ...theme.typography.title1,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: theme.spacing.md,
  },
  statusMessage: {
    ...theme.typography.body,
    textAlign: 'center',
  },
  sentTo: {
    ...theme.typography.body,
    textAlign: 'center',
    marginBottom: theme.spacing.xs,
  },
  email: {
    ...theme.typography.headline,
    textAlign: 'center',
    marginBottom: theme.spacing.xl,
  },
  stepsCard: {
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.cardPadding,
    marginBottom: theme.spacing.md,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  stepRowSpacing: {
    marginBottom: theme.spacing.md,
  },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: theme.colors.primary.blue,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: theme.spacing.md,
    marginTop: 1,
  },
  stepBadgeText: {
    ...theme.typography.footnote,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  stepText: {
    ...theme.typography.callout,
    flex: 1,
  },
  note: {
    ...theme.typography.footnote,
    textAlign: 'center',
    marginBottom: theme.spacing.xl,
  },
});
