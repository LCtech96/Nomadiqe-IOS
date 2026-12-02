/**
 * Sign Up Screen
 * Registrazione con waitlist, tutta nell'app (niente supabase.auth.signUp):
 *  1. email → GET /api/waitlist/check
 *  2a. già approvata e senza account → POST /api/auth/register-approved (delivery 'code'):
 *      il sito invia un codice a 6 cifre e in VerifyEmail l'utente crea la password
 *      nell'app (codice + password) ed entra
 *  2b. già registrata → invito ad accedere (o a creare la password con un codice,
 *      POST /api/auth/signup-code, se non l'ha ancora fatto)
 *  2c. richiesta già inviata ma non approvata → "in valutazione"
 *  2d. nessuna richiesta → modulo waitlist (POST /api/waitlist/submit: email, cellulare,
 *      ruolo, codice invito facoltativo). Creator/Jolly/Host sono approvati subito
 *      (fast-track) e passano direttamente al punto 2a; i Traveler attendono l'admin.
 *
 * Accettazione obbligatoria di Termini, Privacy e Regole della community con tolleranza
 * zero verso i contenuti abusivi (App Store 1.2): casella nel passo email (che precede
 * ogni registrazione e richiesta) e ripetuta nel modulo waitlist, stesso stato. Le API
 * /api/waitlist/submit e /api/auth/register-approved non hanno campi per salvare il
 * consenso: per ora è solo un controllo nell'app (nessun campo inventato).
 *
 * La schermata è montata anche nel GuestStack (PropertyGuestView, SignUp, SignIn,
 * ForgotPassword e VerifyEmail): i pulsanti verso le altre schermate compaiono solo se
 * la rotta esiste nello stack corrente. Le pagine legali (Termini, Privacy, Regole)
 * si aprono nel browser in-app.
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
  isAuthFlowError,
  type WaitlistRole,
} from '../../services/auth.service';
import { isApiError } from '../../services/api';
import { theme } from '../../theme';
import { emailSchema } from '../../utils/validators';
import type { AuthScreenProps } from '../../types/navigation';
import { useAuthTexts, type AuthTextKey } from './authTexts';
import {
  AuthInfoNote,
  AuthStatusHeader,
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
  | 'registered'; // codice inviato (solo se VerifyEmail non è nello stack corrente)

const ROLE_TEXTS: Record<WaitlistRole, { label: AuthTextKey; desc: AuthTextKey; icon: keyof typeof Ionicons.glyphMap }> = {
  traveler: { label: 'auth.waitlist.roleTraveler', desc: 'auth.waitlist.roleTravelerDesc', icon: 'airplane-outline' },
  host: { label: 'auth.waitlist.roleHost', desc: 'auth.waitlist.roleHostDesc', icon: 'home-outline' },
  creator: { label: 'auth.waitlist.roleCreator', desc: 'auth.waitlist.roleCreatorDesc', icon: 'camera-outline' },
  jolly: { label: 'auth.waitlist.roleJolly', desc: 'auth.waitlist.roleJollyDesc', icon: 'construct-outline' },
};

/**
 * Link delle pagine legali del sito nel testo di accettazione: i segnaposto
 * [terms], [privacy] e [rules] di 'auth.terms.accept' (Regole della community =
 * Codice di Condotta Utenti, app/legal/user-conduct, con la tolleranza zero).
 */
const TERMS_LINKS: Record<string, { label: AuthTextKey; path: string }> = {
  '[terms]': { label: 'auth.waitlist.legalTerms', path: '/legal/terms' },
  '[privacy]': { label: 'auth.waitlist.legalPrivacy', path: '/legal/privacy' },
  '[rules]': { label: 'auth.terms.communityRules', path: '/legal/user-conduct' },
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

  // Accettazione Termini + Privacy + Regole della community (obbligatoria)
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsError, setTermsError] = useState<string | undefined>();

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

  /** Messaggio per gli errori di invio del codice (AuthService.sendSignupCode). */
  const sendCodeErrorText = (error: unknown): string => {
    if (isAuthFlowError(error)) {
      if (error.code === 'network') return tx('auth.signup.networkError');
      if (error.code === 'rate_limit') return tx('auth.reset.rateLimit');
    }
    return tx('auth.reset.sendError');
  };

  /** register-approved e gestione degli esiti (come app/auth/signup del sito, ma con il codice). */
  const registerApproved = async (roleHint: string | null, onNotApproved: Step) => {
    const result = await AuthService.registerApprovedEmail(normalizedEmail, roleHint, { locale });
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
    setEmailError(parsed.success ? undefined : tx('auth.signup.invalidEmail'));
    setTermsError(termsAccepted ? undefined : tx('auth.terms.required'));
    if (!parsed.success || !termsAccepted) return;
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
    setTermsError(termsAccepted ? undefined : tx('auth.terms.required'));
    if (!phoneOk || !role || !termsAccepted) return;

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

  /** Codice per creare la password nell'app (account approvato senza password). */
  const onSendCode = async () => {
    try {
      setResending(true);
      await AuthService.sendSignupCode(normalizedEmail, { locale });
      startResendCooldown();
      goToVerify();
    } catch (error) {
      Alert.alert(t('common.error'), sendCodeErrorText(error));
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

  const toggleTerms = () => {
    setTermsAccepted((v) => !v);
    if (termsError) setTermsError(undefined);
  };

  /** Casella obbligatoria: Termini + Privacy + Regole della community (tolleranza zero). */
  const renderTermsConsent = () => (
    <View style={styles.termsBlock}>
      <View style={styles.termsRow}>
        <TouchableOpacity
          onPress={toggleTerms}
          hitSlop={8}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: termsAccepted }}
          accessibilityLabel={tx('auth.terms.a11y')}
        >
          <Ionicons
            name={termsAccepted ? 'checkbox' : 'square-outline'}
            size={24}
            color={termsAccepted ? theme.colors.primary.blue : termsError ? theme.colors.error : colors.secondary}
          />
        </TouchableOpacity>
        <View style={styles.termsTextWrap}>
          <Text style={[styles.termsText, { color: colors.text }]} onPress={toggleTerms}>
            {tx('auth.terms.accept')
              .split(/(\[terms\]|\[privacy\]|\[rules\])/)
              .map((part, index) => {
                const link = TERMS_LINKS[part];
                if (!link) return <React.Fragment key={index}>{part}</React.Fragment>;
                return (
                  <Text
                    key={index}
                    style={[styles.termsLink, { color: theme.colors.primary.blue }]}
                    onPress={() => openWebsitePage(link.path)}
                    accessibilityRole="link"
                  >
                    {tx(link.label)}
                  </Text>
                );
              })}
          </Text>
          <Text style={[styles.termsNote, { color: colors.secondary }]} onPress={toggleTerms}>
            {tx('auth.terms.zeroTolerance')}
          </Text>
        </View>
      </View>
      {termsError ? <Text style={styles.errorText}>{termsError}</Text> : null}
    </View>
  );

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
        {renderTermsConsent()}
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

          {renderTermsConsent()}

          <Button
            onPress={onSubmitWaitlist}
            loading={loading}
            disabled={loading || rolesLoading}
            size="lg"
            style={styles.primaryButton}
          >
            {fastTrack ? tx('auth.waitlist.submitFastTrack') : tx('auth.waitlist.submit')}
          </Button>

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
        onPress={onSendCode}
        loading={resending}
        disabled={resending || resendRemaining > 0}
        variant="outline"
        size="lg"
        style={styles.secondaryButton}
      >
        {resendRemaining > 0 ? tx('auth.resendIn', { seconds: resendRemaining }) : tx('auth.create.sendCode')}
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

  /** Solo se VerifyEmail non è nello stack corrente (oggi è sia nell'AuthStack sia nel GuestStack). */
  const renderRegistered = () => (
    <>
      <AuthStatusHeader
        icon="mail-open-outline"
        title={tx('auth.create.title')}
        message={tx('auth.create.subtitle', { email: normalizedEmail })}
      />
      <AuthInfoNote text={tx('auth.create.note')} />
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
  termsBlock: {
    marginTop: theme.spacing.md,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  termsTextWrap: {
    flex: 1,
    marginLeft: theme.spacing.sm,
  },
  termsText: {
    ...theme.typography.subheadline,
  },
  termsLink: {
    fontWeight: '600',
  },
  termsNote: {
    ...theme.typography.footnote,
    marginTop: theme.spacing.xs,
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
