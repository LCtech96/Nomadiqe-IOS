/**
 * Componenti e hook condivisi dalle schermate di autenticazione.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';

import { config } from '../../constants/config';
import { withEmbedParam } from '../../services/legal.service';
import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';

/**
 * Apre una pagina del sito (solo documenti legali, es. /legal/privacy) nel browser
 * in-app (expo-web-browser, come TermsAcceptanceScreen); se non è disponibile, nel
 * browser di sistema. Nessun flusso dell'app (registrazione, password) passa dal sito.
 * Sempre in modalità app (?embed=app, SPEC §0.6/§0.7): niente barra del sito, prezzi
 * o link di accesso.
 */
export function openWebsitePage(path: string): void {
  const url = withEmbedParam(`${config.website.baseUrl}${path.startsWith('/') ? path : `/${path}`}`);
  WebBrowser.openBrowserAsync(url).catch(() => {
    Linking.openURL(url).catch((err) => console.warn('[auth] Impossibile aprire', url, err));
  });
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

/** Riquadro informativo (icona + testo piccolo), es. note sotto i moduli. */
export function AuthInfoNote({
  text,
  icon = 'information-circle-outline',
}: {
  text: string;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const colors = useAuthColors();
  return (
    <View style={[styles.infoNote, { backgroundColor: colors.card }]}>
      <Ionicons name={icon} size={20} color={colors.secondary} style={styles.infoNoteIcon} />
      <Text style={[styles.infoNoteText, { color: colors.secondary }]}>{text}</Text>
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
  infoNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.md,
  },
  infoNoteIcon: {
    marginRight: theme.spacing.sm,
    marginTop: 1,
  },
  infoNoteText: {
    ...theme.typography.footnote,
    flex: 1,
  },
});
