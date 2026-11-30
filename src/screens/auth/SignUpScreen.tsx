/**
 * Sign Up Screen
 * Registrazione come sul sito (niente supabase.auth.signUp, niente password nell'app):
 *  1. email → GET /api/waitlist/check
 *  2a. già approvata e senza account → POST /api/auth/register-approved: il sito invia
 *      un link (/auth/verify-email?ct=...) dove si crea la password; poi si accede nell'app
 *  2b. già registrata → invito ad accedere (o a farsi rinviare il link)
 *  2c. richiesta già inviata ma non approvata → "in valutazione"
 *  2d. nessuna richiesta → modulo waitlist (POST /api/waitlist/submit: email, cellulare,
 *      ruolo, codice invito facoltativo). Creator/Jolly/Host sono approvati subito
 *      (fast-track) e passano direttamente al punto 2a; i Traveler attendono l'admin.
 *
 * La schermata è montata anche nel GuestStack (PropertyGuestView, SignUp, SignIn,
 * ForgotPassword e VerifyEmail): i pulsanti verso le altre schermate compaiono solo se
 * la rotta esiste nello stack corrente.
 */

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Button, Input } from '../../components/ui';
import {
  AuthService,
  FAST_TRACK_WAITLIST_ROLES,
  WAITLIST_ROLES,
  type WaitlistRole,
} from '../../services/auth.service';
import { isApiError } from '../../services/api';
import { theme } from '../../theme';
import { emailSchema } from '../../utils/validators';
import type { AuthScreenProps } from '../../types/navigation';
import { useAuthTexts, type AuthTextKey } from './authTexts';
import {
  AuthStatusHeader,
  WebsitePasswordSteps,
  hasRoute,
  openWebsitePage,
  useAuthColors,
  useCooldown,
} from './AuthShared';

type Step =
  | 'email' // inserimento email
  | 'waitlist' // modulo richiesta di accesso
  | 'waitlistDone' // richiesta traveler inviata
  | 'pending' // richiesta già presente, non ancora approvata
  | 'existing' // account già registrato
  | 'registered'; // link inviato (solo se VerifyEmail non è nello stack, es. GuestStack)

const ROLE_TEXTS: Record<WaitlistRole, { label: AuthTextKey; desc: AuthTextKey; icon: keyof typeof Ionicons.glyphMap }> = {
  traveler: { label: 'auth.waitlist.roleTraveler', desc: 'auth.waitlist.roleTravelerDesc', icon: 'airplane-outline' },
  host: { label: 'auth.waitlist.roleHost', desc: 'auth.waitlist.roleHostDesc', icon: 'home-outline' },
  creator: { label: 'auth.waitlist.roleCreator', desc: 'auth.waitlist.roleCreatorDesc', icon: 'camera-outline' },
  jolly: { label: 'auth.waitlist.roleJolly', desc: 'auth.waitlist.roleJollyDesc', icon: 'construct-outline' },
};

export default function SignUpScreen({ navigation }: AuthScreenProps<'SignUp'>) {
  const { t, tx, locale } = useAuthTexts();
  const colors = useAuthColors();

  const [step, setStep] = useState<Step>('email');
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();

  // Modulo waitlist
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | undefined>();
  const [role, setRole] = useState<WaitlistRole | null>(null);
  const [roleError, setRoleError] = useState<string | undefined>();
  const [referralCode, setReferralCode] = useState('');
  const [roles, setRoles] = useState<WaitlistRole[]>([...WAITLIST_ROLES]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [duplicateRequest, setDuplicateRequest] = useState(false);

  const [resendRemaining, startResendCooldown] = useCooldown();
  const [resending, setResending] = useState(false);

  const canSignIn = hasRoute(navigation, 'SignIn');
  const canForgot = hasRoute(navigation, 'ForgotPassword');
  const canVerify = hasRoute(navigation, 'VerifyEmail');
  const normalizedEmail = AuthService.normalizeEmail(email);

  // Ruoli visibili (role_visibility) al primo ingresso nel modulo waitlist
  useEffect(() => {
    if (step !== 'waitlist') return;
    let cancelled = false;
    setRolesLoading(true);
    AuthService.getWaitlistRoles()
      .then((list) => {
        if (cancelled) return;
        setRoles(list);
        setRole((prev) => (prev && list.includes(prev) ? prev : list.length === 1 ? list[0] : null));
      })
      .finally(() => {
        if (!cancelled) setRolesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [step]);

  const errorText = (error: unknown): string => {
    if (isApiError(error)) {
      if (error.status === 0) return tx('auth.signup.networkError');
      if (error.message && error.status < 500) return error.message;
    }
    return tx('auth.signup.genericError');
  };

  const goToVerify = () => {
    if (canVerify) navigation.navigate('VerifyEmail', { email: normalizedEmail });
    else setStep('registered');
  };

  const goToSignIn = () => {
    if (canSignIn) navigation.navigate('SignIn');
  };

  /** register-approved e gestione degli esiti (come app/auth/signup del sito). */
  const registerApproved = async (roleHint: string | null, onNotApproved: Step) => {
    const result = await AuthService.registerApprovedEmail(normalizedEmail, roleHint);
    switch (result.status) {
      case 'email_sent':
        startResendCooldown();
        goToVerify();
        break;
      case 'already_registered':
        if (result.resent) {
          startResendCooldown();
          Alert.alert(tx('auth.signup.alreadyRegisteredTitle'), tx('auth.signup.alreadyRegisteredResent'));
          goToVerify();
        } else {
          setStep('existing');
        }
        break;
      case 'created_email_failed':
        if (!result.resent) Alert.alert(t('common.error'), tx('auth.signup.emailNotSent'));
        else startResendCooldown();
        goToVerify();
        break;
      case 'not_approved':
        setStep(onNotApproved);
        break;
    }
  };

  const onSubmitEmail = async () => {
    const parsed = emailSchema.safeParse(normalizedEmail);
    if (!parsed.success) {
      setEmailError(tx('auth.signup.invalidEmail'));
      return;
    }
    setEmailError(undefined);
    setEmail(normalizedEmail);

    try {
      setLoading(true);
      const check = await AuthService.checkWaitlistEmail(normalizedEmail);
      if (check.approved && check.hasProfile) {
        setStep('existing');
      } else if (check.approved) {
        await registerApproved(null, 'waitlist');
      } else {
        // Non approvata: richiesta già inviata (pending/standby) o da inviare?
        const status = await AuthService.getWaitlistStatus(normalizedEmail);
        if (status.status && status.status !== 'approved') {
          setStep('pending');
        } else {
          setDuplicateRequest(false);
          setStep('waitlist');
        }
      }
    } catch (error) {
      Alert.alert(t('common.error'), errorText(error));
    } finally {
      setLoading(false);
    }
  };

  const onSubmitWaitlist = async () => {
    const digits = phone.replace(/\D/g, '');
    const phoneOk = digits.length >= 6 && digits.length <= 15;
    setPhoneError(phoneOk ? undefined : tx('auth.waitlist.phoneInvalid'));
    setRoleError(role ? undefined : tx('auth.waitlist.roleRequired'));
    if (!phoneOk || !role) return;

    try {
      setLoading(true);
      const res = await AuthService.submitWaitlistRequest({
        email: normalizedEmail,
        phoneNumber: phone,
        role,
        referralCode,
        locale,
      });

      if (FAST_TRACK_WAITLIST_ROLES.includes(role)) {
        // Fast-track: la richiesta nasce approvata → registrazione subito (come la home del sito).
        // Se esisteva già una richiesta non approvata (duplicate) register-approved risponde 403.
        await registerApproved(role, 'pending');
        return;
      }

      setDuplicateRequest(res.duplicate);
      setStep('waitlistDone');
    } catch (error) {
      Alert.alert(t('common.error'), errorText(error));
    } finally {
      setLoading(false);
    }
  };

  const onResendLink = async () => {
    try {
      setResending(true);
      await AuthService.sendSignUpEmail(normalizedEmail, { locale });
      startResendCooldown();
      goToVerify();
    } catch {
      Alert.alert(t('common.error'), tx('auth.verify.resendError'));
    } finally {
      setResending(false);
    }
  };

  const backToEmail = () => {
    setStep('email');
    setPhoneError(undefined);
    setRoleError(undefined);
  };

  const onBack = () => {
    if (step === 'waitlist' || step === 'pending' || step === 'existing') backToEmail();
    else navigation.goBack();
  };

  // ---------------------------------------------------------------------------

  const renderSignInFooter = () =>
    canSignIn ? (
      <View style={styles.footer}>
        <Text style={[styles.footerText, { color: colors.secondary }]}>{t('auth.alreadyHaveAccount')} </Text>
        <TouchableOpacity onPress={goToSignIn}>
          <Text style={[styles.link, { color: theme.colors.primary.blue }]}>{t('auth.signIn')}</Text>
        </TouchableOpacity>
      </View>
    ) : null;

  const renderEmailStep = () => (
    <>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>{t('auth.signUp')}</Text>
        <Text style={[styles.subtitle, { color: colors.secondary }]}>{tx('auth.signup.subtitle')}</Text>
      </View>
      <View style={styles.form}>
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
          returnKeyType="go"
          onSubmitEditing={onSubmitEmail}
        />
        <Button onPress={onSubmitEmail} loading={loading} disabled={loading} size="lg" style={styles.primaryButton}>
          {tx('auth.signup.continue')}
        </Button>
      </View>
      {renderSignInFooter()}
    </>
  );

  const renderWaitlistStep = () => {
    const fastTrack = !!role && FAST_TRACK_WAITLIST_ROLES.includes(role);
    return (
      <>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>{tx('auth.waitlist.title')}</Text>
          <Text style={[styles.subtitle, { color: colors.secondary }]}>{tx('auth.waitlist.subtitle')}</Text>
        </View>

        <View style={[styles.emailRow, { backgroundColor: colors.card }]}>
          <Ionicons name="mail-outline" size={18} color={colors.secondary} />
          <Text style={[styles.emailRowText, { color: colors.text }]} numberOfLines={1}>
            {normalizedEmail}
          </Text>
          <TouchableOpacity onPress={backToEmail} hitSlop={8}>
            <Text style={[styles.link, { color: theme.colors.primary.blue }]}>{t('common.edit')}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.form}>
          <Input
            label={tx('auth.waitlist.phone')}
            placeholder={tx('auth.waitlist.phonePlaceholder')}
            value={phone}
            onChangeText={(v) => {
              setPhone(v);
              if (phoneError) setPhoneError(undefined);
            }}
            error={phoneError}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
          />

          <Text style={[styles.sectionLabel, { color: colors.text }]}>{tx('auth.waitlist.role')}</Text>
          {rolesLoading ? (
            <ActivityIndicator style={styles.rolesLoader} color={theme.colors.primary.blue} />
          ) : (
            roles.map((r) => {
              const selected = role === r;
              const meta = ROLE_TEXTS[r];
              return (
                <TouchableOpacity
                  key={r}
                  onPress={() => {
                    setRole(r);
                    if (roleError) setRoleError(undefined);
                  }}
                  style={[
                    styles.roleCard,
                    { backgroundColor: colors.card, borderColor: selected ? theme.colors.primary.blue : 'transparent' },
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <Ionicons
                    name={meta.icon}
                    size={24}
                    color={selected ? theme.colors.primary.blue : colors.secondary}
                    style={styles.roleIcon}
                  />
                  <View style={styles.roleTextWrap}>
                    <Text style={[styles.roleLabel, { color: colors.text }]}>{tx(meta.label)}</Text>
                    <Text style={[styles.roleDesc, { color: colors.secondary }]}>{tx(meta.desc)}</Text>
                  </View>
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={22}
                    color={selected ? theme.colors.primary.blue : colors.tertiary}
                  />
                </TouchableOpacity>
              );
            })
          )}
          {roleError ? <Text style={styles.errorText}>{roleError}</Text> : null}

          <Input
            label={tx('auth.waitlist.referral')}
            placeholder={tx('auth.waitlist.referralPlaceholder')}
            value={referralCode}
            onChangeText={setReferralCode}
            autoCapitalize="characters"
            autoCorrect={false}
            containerStyle={styles.referralInput}
          />

          <Button
            onPress={onSubmitWaitlist}
            loading={loading}
            disabled={loading || rolesLoading}
            size="lg"
            style={styles.primaryButton}
          >
            {fastTrack ? tx('auth.waitlist.submitFastTrack') : tx('auth.waitlist.submit')}
          </Button>

          <View style={styles.legalRow}>
            <TouchableOpacity onPress={() => openWebsitePage('/legal/terms')} hitSlop={6}>
              <Text style={[styles.legalLink, { color: colors.secondary }]}>{tx('auth.waitlist.legalTerms')}</Text>
            </TouchableOpacity>
            <Text style={[styles.legalLink, { color: colors.tertiary }]}> · </Text>
            <TouchableOpacity onPress={() => openWebsitePage('/legal/privacy')} hitSlop={6}>
              <Text style={[styles.legalLink, { color: colors.secondary }]}>{tx('auth.waitlist.legalPrivacy')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </>
    );
  };

  const renderWaitlistDone = () => (
    <>
      <AuthStatusHeader
        icon="checkmark-circle"
        iconColor={theme.colors.success}
        title={tx('auth.waitlist.doneTitle')}
        message={
          duplicateRequest
            ? tx('auth.waitlist.doneDuplicate', { email: normalizedEmail })
            : tx('auth.waitlist.doneMessage', { email: normalizedEmail })
        }
      />
      <Text style={[styles.infoText, { color: colors.secondary }]}>{tx('auth.waitlist.doneNext')}</Text>
      {canSignIn ? (
        <Button onPress={goToSignIn} size="lg" style={styles.primaryButton}>
          {t('auth.backToSignIn')}
        </Button>
      ) : (
        <Button onPress={() => navigation.goBack()} size="lg" style={styles.primaryButton}>
          {t('common.back')}
        </Button>
      )}
    </>
  );

  const renderPending = () => (
    <>
      <AuthStatusHeader
        icon="time-outline"
        title={tx('auth.signup.pendingTitle')}
        message={tx('auth.signup.pendingMessage', { email: normalizedEmail })}
      />
      {canSignIn ? (
        <Button onPress={goToSignIn} size="lg" style={styles.primaryButton}>
          {t('auth.backToSignIn')}
        </Button>
      ) : null}
      <Button onPress={backToEmail} variant="outline" size="lg" style={styles.secondaryButton}>
        {tx('auth.signup.changeEmail')}
      </Button>
    </>
  );

  const renderExisting = () => (
    <>
      <AuthStatusHeader
        icon="person-circle-outline"
        title={tx('auth.signup.existingTitle')}
        message={tx('auth.signup.existingMessage', { email: normalizedEmail })}
      />
      {canSignIn ? (
        <Button onPress={goToSignIn} size="lg" style={styles.primaryButton}>
          {tx('auth.signup.goToSignIn')}
        </Button>
      ) : null}
      <Text style={[styles.infoText, styles.infoTextSpaced, { color: colors.secondary }]}>
        {tx('auth.signup.existingNoPassword')}
      </Text>
      <Button
        onPress={onResendLink}
        loading={resending}
        disabled={resending || resendRemaining > 0}
        variant="outline"
        size="lg"
        style={styles.secondaryButton}
      >
        {resendRemaining > 0 ? tx('auth.resendIn', { seconds: resendRemaining }) : tx('auth.verify.resend')}
      </Button>
      {canForgot ? (
        <TouchableOpacity onPress={() => navigation.navigate('ForgotPassword')} style={styles.centerLink}>
          <Text style={[styles.link, { color: theme.colors.primary.blue }]}>{t('auth.forgotPassword')}</Text>
        </TouchableOpacity>
      ) : null}
      <TouchableOpacity onPress={backToEmail} style={styles.centerLink}>
        <Text style={[styles.link, { color: theme.colors.primary.blue }]}>{tx('auth.signup.changeEmail')}</Text>
      </TouchableOpacity>
    </>
  );

  const renderRegistered = () => (
    <>
      <AuthStatusHeader icon="mail" title={tx('auth.verify.title')} />
      <WebsitePasswordSteps email={normalizedEmail} />
      <Button
        onPress={onResendLink}
        loading={resending}
        disabled={resending || resendRemaining > 0}
        variant="outline"
        size="lg"
        style={styles.secondaryButton}
      >
        {resendRemaining > 0 ? tx('auth.resendIn', { seconds: resendRemaining }) : tx('auth.verify.resend')}
      </Button>
    </>
  );

  const renderStep = () => {
    switch (step) {
      case 'waitlist':
        return renderWaitlistStep();
      case 'waitlistDone':
        return renderWaitlistDone();
      case 'pending':
        return renderPending();
      case 'existing':
        return renderExisting();
      case 'registered':
        return renderRegistered();
      default:
        return renderEmailStep();
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.keyboardView}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <TouchableOpacity onPress={onBack} style={styles.backButton} accessibilityLabel={t('common.back')}>
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </TouchableOpacity>
          {renderStep()}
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
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing['3xl'],
  },
  backButton: {
    marginBottom: theme.spacing.lg,
    alignSelf: 'flex-start',
  },
  header: {
    marginBottom: theme.spacing['2xl'],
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
    marginBottom: theme.spacing.xl,
  },
  primaryButton: {
    marginTop: theme.spacing.md,
  },
  secondaryButton: {
    marginTop: theme.spacing.md,
  },
  emailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.borderRadius.lg,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  emailRowText: {
    ...theme.typography.callout,
    flex: 1,
    marginHorizontal: theme.spacing.sm,
  },
  sectionLabel: {
    ...theme.typography.subheadline,
    fontWeight: '600',
    marginBottom: theme.spacing.sm,
  },
  rolesLoader: {
    marginVertical: theme.spacing.lg,
  },
  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.borderRadius.card,
    borderWidth: 2,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  roleIcon: {
    marginRight: theme.spacing.md,
  },
  roleTextWrap: {
    flex: 1,
    marginRight: theme.spacing.sm,
  },
  roleLabel: {
    ...theme.typography.headline,
  },
  roleDesc: {
    ...theme.typography.footnote,
    marginTop: 2,
  },
  errorText: {
    ...theme.typography.footnote,
    color: theme.colors.error,
    marginBottom: theme.spacing.sm,
  },
  referralInput: {
    marginTop: theme.spacing.md,
  },
  legalRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: theme.spacing.lg,
  },
  legalLink: {
    ...theme.typography.footnote,
  },
  infoText: {
    ...theme.typography.callout,
    textAlign: 'center',
    marginBottom: theme.spacing.md,
  },
  infoTextSpaced: {
    marginTop: theme.spacing.xl,
    marginBottom: 0,
  },
  centerLink: {
    alignSelf: 'center',
    marginTop: theme.spacing.lg,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  footerText: {
    ...theme.typography.body,
  },
  link: {
    ...theme.typography.body,
    fontWeight: '600',
  },
});
