/**
 * Sign In Screen
 * Schermata di login con email/password (supabase.auth.signInWithPassword, stesso
 * account del sito). Niente login Google: il pulsante non aveva un handler e
 * offrire un login social su iOS obbliga ad aggiungere anche Sign in with Apple.
 * Account non ancora attivo (email_not_confirmed): "Crea la password" invia il codice
 * (POST /api/auth/signup-code) e apre VerifyEmail, dove la password si crea nell'app.
 */

import React, { useState } from 'react';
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
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import { Button, Input } from '../../components/ui';
import { AuthService, isAuthFlowError } from '../../services/auth.service';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../contexts/I18nContext';
import { theme } from '../../theme';
import { emailSchema } from '../../utils/validators';
import type { AuthScreenProps } from '../../types/navigation';
import { useAuthTexts } from './authTexts';

type SignInFormData = { email: string; password: string };

export default function SignInScreen({ navigation }: AuthScreenProps<'SignIn'>) {
  const { signIn } = useAuth();
  const { isDark } = useTheme();
  const { t } = useI18n();
  const { tx, locale } = useAuthTexts();
  const [loading, setLoading] = useState(false);

  /** Account approvato senza password: codice via email e creazione della password nell'app. */
  const startCreatePassword = async (rawEmail: string) => {
    const email = AuthService.normalizeEmail(rawEmail);
    try {
      setLoading(true);
      await AuthService.sendSignupCode(email, { locale });
      navigation.navigate('VerifyEmail', { email });
    } catch (error) {
      const text =
        isAuthFlowError(error) && error.code === 'network'
          ? tx('auth.signup.networkError')
          : isAuthFlowError(error) && error.code === 'rate_limit'
            ? tx('auth.reset.rateLimit')
            : tx('auth.reset.sendError');
      Alert.alert(t('common.error'), text);
    } finally {
      setLoading(false);
    }
  };

  const signInSchema = React.useMemo(
    () =>
      z.object({
        email: emailSchema,
        password: z.string().min(1, t('auth.passwordRequired')),
      }),
    [t]
  );

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<SignInFormData>({
    resolver: zodResolver(signInSchema),
  });

  const onSubmit = async (data: SignInFormData) => {
    try {
      setLoading(true);
      await signIn(data.email.trim(), data.password);
    } catch (error: any) {
      // Messaggi tradotti per i casi più comuni (codici di Supabase Auth)
      const code = typeof error?.code === 'string' ? error.code : '';
      const message = typeof error?.message === 'string' ? error.message : '';
      let text = message || t('auth.signInError');
      if (code === 'invalid_credentials' || /invalid login credentials/i.test(message)) {
        text = tx('auth.signin.invalidCredentials');
      } else if (code === 'email_not_confirmed' || /email not confirmed/i.test(message)) {
        Alert.alert(t('common.error'), tx('auth.signin.emailNotConfirmed'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: tx('auth.signin.createPassword'), onPress: () => void startCreatePassword(data.email) },
        ]);
        return;
      } else if (error?.name === 'AuthRetryableFetchError' || /network request failed/i.test(message)) {
        text = tx('auth.signup.networkError');
      }
      Alert.alert(t('common.error'), text);
    } finally {
      setLoading(false);
    }
  };

  const backgroundColor = isDark
    ? theme.colors.dark.background
    : theme.colors.light.background;

  const textColor = isDark
    ? theme.colors.dark.label
    : theme.colors.light.label;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: textColor }]}>
              {t('auth.signIn')}
            </Text>
            <Text
              style={[
                styles.subtitle,
                {
                  color: isDark
                    ? theme.colors.dark.secondaryLabel
                    : theme.colors.light.secondaryLabel,
                },
              ]}
            >
              {tx('auth.signin.subtitle')}
            </Text>
          </View>

          {/* Form */}
          <View style={styles.form}>
            <Controller
              control={control}
              name="email"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('auth.email')}
                  placeholder="your@email.com"
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  error={errors.email?.message}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                />
              )}
            />

            <Controller
              control={control}
              name="password"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('auth.password')}
                  placeholder="••••••••"
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  error={errors.password?.message}
                  secureTextEntry
                  showPasswordToggle
                  autoCapitalize="none"
                  autoComplete="password"
                />
              )}
            />

            <TouchableOpacity
              onPress={() => navigation.navigate('ForgotPassword')}
              style={styles.forgotPassword}
            >
              <Text style={[styles.forgotPasswordText, { color: theme.colors.primary.blue }]}>
                {t('auth.forgotPassword')}
              </Text>
            </TouchableOpacity>

            <Button
              onPress={() => { void handleSubmit(onSubmit)(); }}
              loading={loading}
              disabled={loading}
              size="lg"
              style={styles.signInButton}
            >
              {t('auth.signIn')}
            </Button>
          </View>

          {/* Sign Up Link */}
          <View style={styles.signUpContainer}>
            <Text
              style={[
                styles.signUpText,
                {
                  color: isDark
                    ? theme.colors.dark.secondaryLabel
                    : theme.colors.light.secondaryLabel,
                },
              ]}
            >
              {t('auth.dontHaveAccount')}{' '}
            </Text>
            <TouchableOpacity onPress={() => navigation.navigate('SignUp')}>
              <Text style={[styles.signUpLink, { color: theme.colors.primary.blue }]}>
                {t('auth.signUp')}
              </Text>
            </TouchableOpacity>
          </View>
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
    padding: theme.spacing.screenPadding,
    paddingTop: theme.spacing['3xl'],
  },
  header: {
    marginBottom: theme.spacing['4xl'],
  },
  title: {
    ...theme.typography.largeTitle,
    fontWeight: '700',
    marginBottom: theme.spacing.sm,
  },
  subtitle: {
    ...theme.typography.body,
  },
  form: {
    marginBottom: theme.spacing['2xl'],
  },
  forgotPassword: {
    alignSelf: 'flex-end',
    marginBottom: theme.spacing.lg,
  },
  forgotPasswordText: {
    ...theme.typography.subheadline,
    fontWeight: '600',
  },
  signInButton: {
    marginTop: theme.spacing.md,
  },
  signUpContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  signUpText: {
    ...theme.typography.body,
  },
  signUpLink: {
    ...theme.typography.body,
    fontWeight: '600',
  },
});
