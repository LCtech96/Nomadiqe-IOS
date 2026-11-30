/**
 * Verify Email Screen
 * Dopo la registrazione (POST /api/auth/register-approved) il sito invia un'email con
 * il link /auth/verify-email?ct=...: la password si crea SUL SITO, poi si accede
 * nell'app con email e password. Niente supabase.auth.resend/signUp: "Invia di nuovo"
 * usa POST /api/auth/send-verification-email (stesso link con ct, nessun magic link,
 * che con Supabase Auth v2.198 cancellerebbe la password).
 */

import React, { useEffect, useState } from 'react';
import { StyleSheet, Alert, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../components/ui';
import { theme } from '../../theme';
import { AuthService } from '../../services/auth.service';
import type { AuthScreenProps } from '../../types/navigation';
import { useAuthTexts } from './authTexts';
import { AuthStatusHeader, WebsitePasswordSteps, useAuthColors, useCooldown } from './AuthShared';

export default function VerifyEmailScreen({ navigation, route }: AuthScreenProps<'VerifyEmail'>) {
  const { t, tx, locale } = useAuthTexts();
  const colors = useAuthColors();
  const email = AuthService.normalizeEmail(route.params?.email ?? '');
  const [resending, setResending] = useState(false);
  const [cooldown, startCooldown] = useCooldown();

  // L'email è appena partita: evita invii doppi immediati
  useEffect(() => {
    startCooldown(30);
  }, [startCooldown]);

  const onResend = async () => {
    try {
      setResending(true);
      await AuthService.sendSignUpEmail(email, { locale });
      startCooldown();
      Alert.alert(t('common.success'), tx('auth.verify.resendSuccess'));
    } catch {
      Alert.alert(t('common.error'), tx('auth.verify.resendError'));
    } finally {
      setResending(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <AuthStatusHeader icon="mail" title={tx('auth.verify.title')} />
        <WebsitePasswordSteps email={email} />

        <Button onPress={() => navigation.navigate('SignIn')} size="lg" style={styles.button}>
          {tx('auth.verify.goToSignIn')}
        </Button>

        <Button
          onPress={onResend}
          loading={resending}
          disabled={resending || cooldown > 0 || !email}
          variant="outline"
          size="lg"
          style={styles.button}
        >
          {cooldown > 0 ? tx('auth.resendIn', { seconds: cooldown }) : tx('auth.verify.resend')}
        </Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: theme.spacing.screenPadding,
  },
  button: {
    width: '100%',
    marginBottom: theme.spacing.md,
  },
});
