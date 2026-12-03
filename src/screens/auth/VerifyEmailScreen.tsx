/**
 * Verify Email Screen → "Crea la tua password" (tutto nell'app, nessun passaggio dal sito)
 *
 * Dopo la registrazione (POST /api/auth/register-approved con delivery 'code') il sito
 * invia all'email dell'account un codice a 6 cifre. Qui l'utente inserisce codice +
 * nuova password:
 *  1. verifyOtp({ type: 'email' }) su un client Supabase isolato (AuthService.verifySignupCode):
 *     il codice dimostra che possiede la casella e conferma l'account;
 *  2. updateUser({ password }), passi di prima verifica (complete-first, ruolo della
 *     waitlist, link-guest) e accesso nell'app (PasswordResetSession in modalità 'signup').
 * La verifica parte solo insieme alla password (come ForgotPassword), così l'account
 * non resta confermato senza password. "Invia di nuovo il codice" usa
 * POST /api/auth/signup-code (risposta sempre uguale: non rivela lo stato dell'account).
 *
 * Montata sia nell'AuthStack sia nel GuestStack: i link verso SignIn e ForgotPassword
 * compaiono solo se la rotta esiste nello stack corrente.
 *
 * SPEC §10 n. 18: con il codice già verificato il link "invia di nuovo" sparisce; se la sessione
 * del codice scade prima del salvataggio della password compare "Chiedi un nuovo codice"
 * (AuthService.sendPasswordResetCode); accanto a "Password dimenticata" c'è un suggerimento.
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
import { useRevenueT } from '../../i18n/revenue';
import { theme } from '../../theme';
import type { AuthScreenProps } from '../../types/navigation';
import { useAuthTexts, type AuthTextKey } from './authTexts';
import { AuthInfoNote, AuthStatusHeader, hasRoute, useAuthColors, useCooldown } from './AuthShared';

/** Minimo di Supabase Auth e del sito (MIN_PASSWORD_LENGTH in /api/auth/confirm-email). */
const MIN_PASSWORD_LENGTH = 6;

/** Codice OTP: 6 cifre di default (fino a 10 se configurato nel progetto Supabase). */
const CODE_REGEX = /^\d{6,10}$/;

/** Il server accetta un invio al minuto per account (/api/auth/signup-code). */
const RESEND_COOLDOWN_SECONDS = 60;

export default function VerifyEmailScreen({ navigation, route }: AuthScreenProps<'VerifyEmail'>) {
  const { t, tx, locale } = useAuthTexts();
  const rt = useRevenueT();
  const colors = useAuthColors();
  const email = AuthService.normalizeEmail(route.params?.email ?? '');

  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | undefined>();
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmError, setConfirmError] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [codeVerified, setCodeVerified] = useState(false);
  /** Il codice era stato verificato ma la sessione è scaduta prima del salvataggio della password. */
  const [sessionLost, setSessionLost] = useState(false);
  const [requestingNewCode, setRequestingNewCode] = useState(false);
  const [cooldown, startCooldown] = useCooldown();

  /** Codice già verificato (se updateUser fallisce si riprova senza un nuovo codice). */
  const signupSession = useRef<PasswordResetSession | null>(null);

  const canSignIn = hasRoute(navigation, 'SignIn');
  const canForgot = hasRoute(navigation, 'ForgotPassword');

  // Il codice è appena partito (registrazione o richiesta dalla schermata precedente)
  useEffect(() => {
    startCooldown(RESEND_COOLDOWN_SECONDS);
  }, [startCooldown]);

  useEffect(
    () => () => {
      signupSession.current?.dispose();
      signupSession.current = null;
    },
    []
  );

  const flowErrorText = (error: unknown, fallback: AuthTextKey): string => {
    if (isAuthFlowError(error)) {
      switch (error.code) {
        case 'network':
          return tx('auth.signup.networkError');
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

  const discardVerifiedCode = () => {
    signupSession.current?.dispose();
    signupSession.current = null;
    setCodeVerified(false);
  };

  const onResendCode = async () => {
    try {
      setResending(true);
      // Un nuovo codice invalida quello già verificato
      discardVerifiedCode();
      setCode('');
      setCodeError(undefined);
      await AuthService.sendSignupCode(email, { locale });
      startCooldown(RESEND_COOLDOWN_SECONDS);
      Alert.alert(tx('auth.create.codeResent'), tx('auth.create.codeResentMessage', { email }));
    } catch (error) {
      Alert.alert(t('common.error'), flowErrorText(error, 'auth.reset.sendError'));
    } finally {
      setResending(false);
    }
  };

  /**
   * SPEC §10 n. 18: sessione del codice persa dopo la verifica (l'account è già confermato, quindi
   * /api/auth/signup-code potrebbe non inviare nulla). Si chiede un codice di accesso
   * (AuthService.sendPasswordResetCode, signInWithOtp): la verifica in modalità 'signup' accetta
   * anche questo tipo di codice, che si inserisce qui insieme alla password.
   */
  const onRequestNewCode = async () => {
    try {
      setRequestingNewCode(true);
      discardVerifiedCode();
      setCode('');
      setCodeError(undefined);
      await AuthService.sendPasswordResetCode(email);
      setSessionLost(false);
      startCooldown(RESEND_COOLDOWN_SECONDS);
      Alert.alert(rt('onboarding.verifyRequestNewCode'), rt('onboarding.verifyNewCodeSent', { email }));
    } catch (error) {
      Alert.alert(t('common.error'), flowErrorText(error, 'auth.reset.sendError'));
    } finally {
      setRequestingNewCode(false);
    }
  };

  const onChangeEmail = () => {
    discardVerifiedCode();
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('SignUp');
  };

  const goToSignIn = () => {
    discardVerifiedCode();
    if (canSignIn) navigation.navigate('SignIn');
  };

  const goToForgot = () => {
    discardVerifiedCode();
    if (canForgot) navigation.navigate('ForgotPassword');
  };

  const onSubmit = async () => {
    const token = code.replace(/\s+/g, '');
    const codeOk = codeVerified || CODE_REGEX.test(token);
    const passwordOk = password.length >= MIN_PASSWORD_LENGTH;
    const confirmOk = password === confirmPassword;
    setCodeError(codeOk ? undefined : tx('auth.reset.codeInvalidFormat'));
    setPasswordError(passwordOk ? undefined : tx('auth.reset.passwordTooShort'));
    setConfirmError(confirmOk ? undefined : t('auth.passwordsDontMatch'));
    if (!codeOk || !passwordOk || !confirmOk) return;

    // true dopo la verifica del codice: un invalid_code successivo = sessione del codice scaduta
    let verified = false;
    try {
      setLoading(true);
      let session = signupSession.current;
      if (!session || !session.isActive) {
        session = await AuthService.verifySignupCode(email, token);
        signupSession.current = session;
        setCodeVerified(true);
      }
      verified = true;
      setSessionLost(false);
      const { signedIn } = await session.setNewPassword(password);
      signupSession.current = null;
      if (signedIn) {
        // La sessione è passata al client dell'app: RootNavigator apre onboarding o app
        Alert.alert(tx('auth.create.successTitle'), tx('auth.create.successSignedIn'));
      } else {
        Alert.alert(tx('auth.create.successTitle'), tx('auth.create.successSignIn'), [
          {
            text: t('common.ok'),
            onPress: () => {
              if (canSignIn) navigation.navigate('SignIn');
              else if (navigation.canGoBack()) navigation.goBack();
            },
          },
        ]);
      }
    } catch (error) {
      if (isAuthFlowError(error) && error.code === 'invalid_code') {
        // Codice errato/scaduto (o sessione del codice scaduta): va reinserito
        discardVerifiedCode();
        if (verified) {
          // Codice già usato per confermare l'account: serve un codice nuovo (vedi onRequestNewCode)
          setSessionLost(true);
          Alert.alert(rt('onboarding.verifySessionLostTitle'), rt('onboarding.verifySessionLostBody'));
          return;
        }
        setCodeError(tx('auth.reset.invalidCode'));
      }
      Alert.alert(t('common.error'), flowErrorText(error, 'auth.create.error'));
    } finally {
      setLoading(false);
    }
  };

  if (!email) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <ScrollView contentContainerStyle={styles.centerContent} showsVerticalScrollIndicator={false}>
          <AuthStatusHeader
            icon="alert-circle-outline"
            iconColor={theme.colors.error}
            title={tx('auth.create.title')}
            message={tx('auth.create.missingEmail')}
          />
          <Button onPress={onChangeEmail} size="lg">
            {t('common.back')}
          </Button>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.keyboardView}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <TouchableOpacity
            onPress={onChangeEmail}
            disabled={loading}
            style={styles.backButton}
            accessibilityLabel={t('common.back')}
          >
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </TouchableOpacity>

          <View style={styles.header}>
            <Ionicons name="mail-open-outline" size={64} color={theme.colors.primary.blue} style={styles.icon} />
            <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
              {tx('auth.create.title')}
            </Text>
            <Text style={[styles.subtitle, { color: colors.secondary }]}>{tx('auth.create.subtitle', { email })}</Text>
          </View>

          {sessionLost && !codeVerified ? (
            <View style={[styles.sessionLostBox, { backgroundColor: colors.card }]}>
              <View style={styles.sessionLostHeader}>
                <Ionicons name="time-outline" size={20} color={theme.colors.warning} />
                <Text style={[styles.sessionLostTitle, { color: colors.text }]}>
                  {rt('onboarding.verifySessionLostTitle')}
                </Text>
              </View>
              <Text style={[styles.sessionLostBody, { color: colors.secondary }]}>
                {rt('onboarding.verifySessionLostBody')}
              </Text>
              <Button
                onPress={onRequestNewCode}
                loading={requestingNewCode}
                disabled={requestingNewCode || loading || cooldown > 0}
                variant="outline"
                size="md"
                style={styles.sessionLostButton}
              >
                {cooldown > 0 ? tx('auth.resendIn', { seconds: cooldown }) : rt('onboarding.verifyRequestNewCode')}
              </Button>
            </View>
          ) : null}

          {codeVerified ? (
            <View style={[styles.verifiedRow, { backgroundColor: colors.card }]}>
              <Ionicons name="checkmark-circle" size={20} color={theme.colors.success} />
              <Text style={[styles.verifiedText, { color: colors.text }]}>{tx('auth.create.codeVerified')}</Text>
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
            label={t('auth.password')}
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

          <Button onPress={onSubmit} loading={loading} disabled={loading} size="lg" style={styles.submitButton}>
            {tx('auth.create.submit')}
          </Button>

          <View style={[styles.linksRow, codeVerified || sessionLost ? styles.linksRowEnd : null]}>
            {/* SPEC §10 n. 18: con il codice già verificato "invia di nuovo" non serve (e lo annullerebbe);
                a sessione persa si usa "Chiedi un nuovo codice" qui sopra */}
            {codeVerified || sessionLost ? null : (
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
            )}
            <TouchableOpacity onPress={onChangeEmail} disabled={loading} hitSlop={6}>
              <Text style={[styles.link, { color: theme.colors.primary.blue }]}>{tx('auth.reset.changeEmail')}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.noteWrap}>
            <AuthInfoNote text={tx('auth.create.note')} />
          </View>

          {canSignIn ? (
            <View style={styles.footer}>
              <Text style={[styles.footerText, { color: colors.secondary }]}>{tx('auth.create.haveAccount')} </Text>
              <TouchableOpacity onPress={goToSignIn} disabled={loading} hitSlop={6}>
                <Text style={[styles.link, { color: theme.colors.primary.blue }]}>{t('auth.signIn')}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {canForgot ? (
            <>
              <Text style={[styles.forgotHint, { color: colors.secondary }]}>{rt('onboarding.verifyForgotHint')}</Text>
              <TouchableOpacity onPress={goToForgot} disabled={loading} style={styles.forgotLink} hitSlop={6}>
                <Text style={[styles.link, { color: theme.colors.primary.blue }]}>{t('auth.forgotPassword')}</Text>
              </TouchableOpacity>
            </>
          ) : null}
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
  centerContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: theme.spacing.screenPadding,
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
  linksRowEnd: {
    justifyContent: 'flex-end',
  },
  sessionLostBox: {
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  sessionLostHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sessionLostTitle: {
    ...theme.typography.headline,
    marginLeft: theme.spacing.sm,
    flex: 1,
  },
  sessionLostBody: {
    ...theme.typography.subheadline,
    marginTop: theme.spacing.xs,
  },
  sessionLostButton: {
    marginTop: theme.spacing.md,
  },
  forgotHint: {
    ...theme.typography.footnote,
    textAlign: 'center',
    marginTop: theme.spacing.xl,
  },
  forgotLink: {
    alignSelf: 'center',
    marginTop: theme.spacing.xs,
  },
  link: {
    ...theme.typography.subheadline,
    fontWeight: '600',
  },
  noteWrap: {
    marginTop: theme.spacing.xl,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginTop: theme.spacing.xl,
  },
  footerText: {
    ...theme.typography.subheadline,
  },
  centerLink: {
    alignSelf: 'center',
    marginTop: theme.spacing.lg,
  },
});
