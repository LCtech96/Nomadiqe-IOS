/**
 * Forgot Password Screen
 * Recupero password con codice OTP, come il sito (/auth/reset-password e
 * /auth/reset-password-verify), senza deep link:
 *  1. email → supabase.auth.signInWithOtp({ shouldCreateUser: false }) invia un codice a 6 cifre
 *  2. codice + nuova password → verifyOtp({ type: 'email' }) e updateUser({ password }),
 *     poi accesso automatico nell'app (vedi PasswordResetSession in auth.service).
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Button, Input } from '../../components/ui';
import { AuthService, isAuthFlowError, type PasswordResetSession } from '../../services/auth.service';
import { theme } from '../../theme';
import { emailSchema } from '../../utils/validators';
import type { AuthScreenProps } from '../../types/navigation';
import { useAuthTexts } from './authTexts';
import { hasRoute, useAuthColors, useCooldown } from './AuthShared';

/** Minimo di Supabase Auth e del sito (MIN_PASSWORD_LENGTH in /api/auth/confirm-email). */
const MIN_PASSWORD_LENGTH = 6;

type Step = 'email' | 'code';

export default function ForgotPasswordScreen({ navigation }: AuthScreenProps<'ForgotPassword'>) {
  const { t, tx } = useAuthTexts();
  const colors = useAuthColors();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | undefined>();
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmError, setConfirmError] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [codeVerified, setCodeVerified] = useState(false);
  const [cooldown, startCooldown] = useCooldown();

  /** Codice già verificato (se updateUser fallisce si riprova senza un nuovo codice). */
  const resetSession = useRef<PasswordResetSession | null>(null);

  const normalizedEmail = AuthService.normalizeEmail(email);

  useEffect(
    () => () => {
      resetSession.current?.dispose();
      resetSession.current = null;
    },
    []
  );

  const flowErrorText = (error: unknown, fallback: Parameters<typeof tx>[0]): string => {
    if (isAuthFlowError(error)) {
      switch (error.code) {
        case 'network':
          return tx('auth.signup.networkError');
        case 'account_not_found':
          return tx('auth.reset.accountNotFound');
        case 'rate_limit':
          return tx('auth.reset.rateLimit');
        case 'invalid_code':
          return tx('auth.reset.invalidCode');
        case 'weak_password':
          return tx('auth.reset.weakPassword');
        case 'same_password':
          return tx('auth.reset.samePassword');
        default:
          break;
      }
    }
    return tx(fallback);
  };

  const sendCode = async (isResend: boolean) => {
    await AuthService.sendPasswordResetCode(normalizedEmail);
    startCooldown();
    if (isResend) Alert.alert(tx('auth.reset.codeResent'), tx('auth.reset.codeSentTo', { email: normalizedEmail }));
  };

  const onSubmitEmail = async () => {
    if (!emailSchema.safeParse(normalizedEmail).success) {
      setEmailError(tx('auth.signup.invalidEmail'));
      return;
    }
    setEmailError(undefined);
    setEmail(normalizedEmail);
    try {
      setLoading(true);
      await sendCode(false);
      setStep('code');
    } catch (error) {
      Alert.alert(t('common.error'), flowErrorText(error, 'auth.reset.sendError'));
    } finally {
      setLoading(false);
    }
  };

  const onResendCode = async () => {
    try {
      setResending(true);
      // Un nuovo codice invalida quello già verificato
      resetSession.current?.dispose();
      resetSession.current = null;
      setCodeVerified(false);
      setCode('');
      await sendCode(true);
    } catch (error) {
      Alert.alert(t('common.error'), flowErrorText(error, 'auth.reset.sendError'));
    } finally {
      setResending(false);
    }
  };

  const onChangeEmail = () => {
    resetSession.current?.dispose();
    resetSession.current = null;
    setCodeVerified(false);
    setCode('');
    setPassword('');
    setConfirmPassword('');
    setCodeError(undefined);
    setPasswordError(undefined);
    setConfirmError(undefined);
    setStep('email');
  };

  const onSubmitReset = async () => {
    const token = code.replace(/\s+/g, '');
    const codeOk = codeVerified || /^\d{6,10}$/.test(token);
    const passwordOk = password.length >= MIN_PASSWORD_LENGTH;
    const confirmOk = password === confirmPassword;
    setCodeError(codeOk ? undefined : tx('auth.reset.codeInvalidFormat'));
    setPasswordError(passwordOk ? undefined : tx('auth.reset.passwordTooShort'));
    setConfirmError(confirmOk ? undefined : t('auth.passwordsDontMatch'));
    if (!codeOk || !passwordOk || !confirmOk) return;

    try {
      setLoading(true);
      let session = resetSession.current;
      if (!session || !session.isActive) {
        session = await AuthService.verifyPasswordResetCode(normalizedEmail, token);
        resetSession.current = session;
        setCodeVerified(true);
      }
      const { signedIn } = await session.setNewPassword(password);
      resetSession.current = null;
      if (signedIn) {
        // La sessione è passata al client dell'app: RootNavigator lascia le schermate di Auth
        Alert.alert(tx('auth.reset.successTitle'), tx('auth.reset.successSignedIn'));
      } else {
        Alert.alert(tx('auth.reset.successTitle'), tx('auth.reset.successSignIn'), [
          {
            text: t('common.ok'),
            onPress: () => {
              if (hasRoute(navigation, 'SignIn')) navigation.navigate('SignIn');
              else navigation.goBack();
            },
          },
        ]);
      }
    } catch (error) {
      if (isAuthFlowError(error) && error.code === 'invalid_code') {
        // Codice errato/scaduto (o sessione del codice scaduta): va reinserito
        resetSession.current?.dispose();
        resetSession.current = null;
        setCodeVerified(false);
        setCodeError(tx('auth.reset.invalidCode'));
      }
      Alert.alert(t('common.error'), flowErrorText(error, 'auth.reset.updateError'));
    } finally {
      setLoading(false);
    }
  };

  const renderEmailStep = () => (
    <>
      <View style={styles.header}>
        <Ionicons name="lock-closed-outline" size={64} color={theme.colors.primary.blue} style={styles.icon} />
        <Text style={[styles.title, { color: colors.text }]}>{t('auth.resetPassword')}</Text>
        <Text style={[styles.subtitle, { color: colors.secondary }]}>{tx('auth.reset.subtitle')}</Text>
      </View>
      <Input
        label={t('auth.email')}
        placeholder="your@email.com"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          if (emailError) setEmailError(undefined);
        }}
        error={emailError}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={onSubmitEmail}
      />
      <Button onPress={onSubmitEmail} loading={loading} disabled={loading} size="lg" style={styles.submitButton}>
        {tx('auth.reset.sendCode')}
      </Button>
    </>
  );

  const renderCodeStep = () => (
    <>
      <View style={styles.header}>
        <Ionicons name="mail-open-outline" size={64} color={theme.colors.primary.blue} style={styles.icon} />
        <Text style={[styles.title, { color: colors.text }]}>{t('auth.resetPassword')}</Text>
        <Text style={[styles.subtitle, { color: colors.secondary }]}>
          {tx('auth.reset.codeSentTo', { email: normalizedEmail })}
        </Text>
      </View>

      {codeVerified ? (
        <View style={[styles.verifiedRow, { backgroundColor: colors.card }]}>
          <Ionicons name="checkmark-circle" size={20} color={theme.colors.success} />
          <Text style={[styles.verifiedText, { color: colors.text }]}>{tx('auth.reset.codeVerified')}</Text>
        </View>
      ) : (
        <Input
          label={tx('auth.reset.code')}
          placeholder="123456"
          value={code}
          onChangeText={(v) => {
            setCode(v.replace(/[^\d]/g, ''));
            if (codeError) setCodeError(undefined);
          }}
          error={codeError}
          keyboardType="number-pad"
          maxLength={10}
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          autoFocus
        />
      )}

      <Input
        label={tx('auth.reset.newPassword')}
        placeholder="••••••••"
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          if (passwordError) setPasswordError(undefined);
        }}
        error={passwordError}
        secureTextEntry
        showPasswordToggle
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <Input
        label={t('auth.confirmPassword')}
        placeholder="••••••••"
        value={confirmPassword}
        onChangeText={(v) => {
          setConfirmPassword(v);
          if (confirmError) setConfirmError(undefined);
        }}
        error={confirmError}
        secureTextEntry
        showPasswordToggle
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
      />

      <Button onPress={onSubmitReset} loading={loading} disabled={loading} size="lg" style={styles.submitButton}>
        {tx('auth.reset.submit')}
      </Button>

      <View style={styles.linksRow}>
        <TouchableOpacity onPress={onResendCode} disabled={resending || loading || cooldown > 0} hitSlop={6}>
          <Text
            style={[
              styles.link,
              { color: cooldown > 0 || resending ? colors.tertiary : theme.colors.primary.blue },
            ]}
          >
            {cooldown > 0 ? tx('auth.resendIn', { seconds: cooldown }) : tx('auth.reset.resendCode')}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onChangeEmail} disabled={loading} hitSlop={6}>
          <Text style={[styles.link, { color: theme.colors.primary.blue }]}>{tx('auth.reset.changeEmail')}</Text>
        </TouchableOpacity>
      </View>
    </>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.keyboardView}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <TouchableOpacity
            onPress={() => (step === 'code' ? onChangeEmail() : navigation.goBack())}
            style={styles.backButton}
            accessibilityLabel={t('common.back')}
          >
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </TouchableOpacity>
          {step === 'email' ? renderEmailStep() : renderCodeStep()}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: theme.spacing.screenPadding,
    paddingBottom: theme.spacing['3xl'],
  },
  backButton: {
    marginBottom: theme.spacing.lg,
    alignSelf: 'flex-start',
  },
  header: {
    alignItems: 'center',
    marginBottom: theme.spacing['3xl'],
  },
  icon: {
    marginBottom: theme.spacing['2xl'],
  },
  title: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
    marginBottom: theme.spacing.sm,
    textAlign: 'center',
  },
  subtitle: {
    ...theme.typography.body,
    textAlign: 'center',
    paddingHorizontal: theme.spacing.lg,
  },
  submitButton: {
    marginTop: theme.spacing.md,
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  verifiedText: {
    ...theme.typography.callout,
    marginLeft: theme.spacing.sm,
    flex: 1,
  },
  linksRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: theme.spacing.xl,
  },
  link: {
    ...theme.typography.subheadline,
    fontWeight: '600',
  },
});
