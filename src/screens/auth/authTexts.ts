/**
 * Testi delle schermate di autenticazione (registrazione con waitlist, creazione
 * della password nell'app con codice via email, recupero password con codice OTP).
 *
 * Le chiavi stanno sotto `auth.*` del sistema i18n (contexts/I18nContext): se
 * vengono aggiunte a constants/translations.ts hanno la precedenza; altrimenti si
 * usa il testo qui sotto (italiano per 'it', inglese per tutte le altre lingue).
 * Placeholder nello stesso formato di translations.ts: {{nome}}.
 */

import { useI18n } from '../../contexts/I18nContext';

const it = {
  // Accedi
  'auth.signin.subtitle': 'Bentornato su Nomadiqe',
  'auth.signin.invalidCredentials':
    'Email o password non corretti. Se non hai ancora creato la password, tocca "Registrati" e inserisci la tua email: ti invieremo un codice per crearla qui nell\'app. Altrimenti usa "Password dimenticata?".',
  'auth.signin.emailNotConfirmed':
    'Il tuo account non è ancora attivo: crea la tua password nell\'app con il codice che ti inviamo via email.',
  'auth.signin.createPassword': 'Crea la password',

  // Registrati (passo email)
  'auth.signup.subtitle':
    'Nomadiqe è in beta su invito. Inserisci la tua email: se è già approvata completi la registrazione, altrimenti richiedi l\'accesso.',
  'auth.signup.continue': 'Continua',
  'auth.signup.invalidEmail': 'Inserisci un indirizzo email valido',
  'auth.signup.genericError': 'Non è stato possibile completare la richiesta. Riprova.',
  'auth.signup.networkError': 'Connessione non disponibile. Controlla la rete e riprova.',
  'auth.signup.existingTitle': 'Hai già un account',
  'auth.signup.existingMessage': 'L\'email {{email}} è già registrata su Nomadiqe. Accedi con email e password.',
  'auth.signup.existingNoPassword':
    'Non hai ancora creato la password? Ti inviamo un codice via email per crearla qui nell\'app.',
  'auth.signup.alreadyRegisteredTitle': 'Account già esistente',
  'auth.signup.alreadyRegisteredResent':
    'Questa email ha già un account. Se non hai ancora creato la password, ti abbiamo inviato un codice per crearla nell\'app.',
  'auth.signup.alreadyRegisteredNotResent':
    'Questa email ha già un account. Accedi con la tua password oppure usa "Password dimenticata?".',
  'auth.signup.emailNotSent':
    'Account creato, ma non siamo riusciti a inviare l\'email con il codice. Tocca "Invia di nuovo il codice" tra un minuto.',
  'auth.signup.pendingTitle': 'Richiesta in valutazione',
  'auth.signup.pendingMessage':
    'Abbiamo già ricevuto la tua richiesta di accesso per {{email}}. Ti scriveremo via email (controlla anche lo spam) appena sarà approvata: a quel punto torna qui e completa la registrazione.',
  'auth.signup.changeEmail': 'Usa un\'altra email',
  'auth.signup.goToSignIn': 'Vai ad Accedi',

  // Richiesta di accesso (waitlist)
  'auth.waitlist.title': 'Richiedi l\'accesso',
  'auth.waitlist.subtitle':
    'Host, Creator e Jolly completano subito la registrazione; le richieste dei Traveler vengono valutate dal nostro team.',
  'auth.waitlist.phone': 'Numero di cellulare',
  'auth.waitlist.phonePlaceholder': '+39 333 123 4567',
  'auth.waitlist.phoneInvalid': 'Inserisci un numero di cellulare valido',
  'auth.waitlist.role': 'Seleziona il tuo ruolo',
  'auth.waitlist.roleRequired': 'Seleziona un ruolo',
  'auth.waitlist.referral': 'Codice invito (facoltativo)',
  'auth.waitlist.referralPlaceholder': 'Es. ABC123',
  'auth.waitlist.submit': 'Invia richiesta',
  'auth.waitlist.submitFastTrack': 'Continua la registrazione',
  'auth.waitlist.roleTraveler': 'Traveler',
  'auth.waitlist.roleTravelerDesc': 'Scopri e prenota soggiorni nelle strutture Nomadiqe',
  'auth.waitlist.roleHost': 'Host',
  'auth.waitlist.roleHostDesc': 'Pubblica le tue strutture e collabora con i creator',
  'auth.waitlist.roleCreator': 'Creator',
  'auth.waitlist.roleCreatorDesc': 'Crea contenuti e collabora con gli host',
  'auth.waitlist.roleJolly': 'Jolly',
  'auth.waitlist.roleJollyDesc': 'Offri servizi professionali a host e creator',
  'auth.waitlist.legalTerms': 'Termini di servizio',
  'auth.waitlist.legalPrivacy': 'Informativa privacy',

  // Accettazione di Termini, Privacy e Regole della community (App Store 1.2).
  // [terms], [privacy] e [rules] diventano link alle pagine legali del sito.
  'auth.terms.accept': 'Ho letto e accetto i [terms], l\'[privacy] e le [rules].',
  'auth.terms.communityRules': 'Regole della community',
  'auth.terms.zeroTolerance':
    'Su Nomadiqe vale la tolleranza zero verso contenuti offensivi, discriminatori o abusivi e verso chi li pubblica: i contenuti segnalati vengono rimossi e gli account responsabili possono essere esclusi in modo permanente.',
  'auth.terms.required': 'Per continuare accetta Termini di servizio, Informativa privacy e Regole della community.',
  'auth.terms.a11y': 'Accetto Termini di servizio, Informativa privacy e Regole della community',
  'auth.waitlist.doneTitle': 'Richiesta inviata',
  'auth.waitlist.doneMessage':
    'Grazie! Abbiamo ricevuto la tua richiesta di accesso a Nomadiqe. Ti scriveremo a {{email}} nelle prossime 2-4 settimane (controlla anche lo spam).',
  'auth.waitlist.doneDuplicate':
    'Avevamo già ricevuto una richiesta per {{email}}: è in valutazione e ti scriveremo via email.',
  'auth.waitlist.doneNext':
    'Quando sarai approvato, torna qui, tocca "Registrati" e inserisci la stessa email per completare la registrazione.',

  // Creazione della password nell'app (codice via email, schermata VerifyEmail)
  'auth.create.title': 'Crea la tua password',
  'auth.create.subtitle':
    'Abbiamo inviato un codice a 6 cifre a {{email}}. Inseriscilo qui sotto e scegli la tua password (controlla anche lo spam).',
  'auth.create.codeVerified': 'Codice verificato: scegli la tua password',
  'auth.create.submit': 'Crea password e accedi',
  'auth.create.codeResent': 'Richiesta inviata',
  'auth.create.codeResentMessage':
    'Se il tuo account deve ancora creare la password, riceverai un nuovo codice a {{email}} entro pochi minuti. Il codice precedente non è più valido.',
  'auth.create.note':
    'Il codice arriva solo agli account approvati che non hanno ancora una password. Se hai già una password, accedi oppure usa "Password dimenticata?".',
  'auth.create.successTitle': 'Account attivato',
  'auth.create.successSignedIn': 'La tua password è stata creata e hai effettuato l\'accesso. Benvenuto su Nomadiqe!',
  'auth.create.successSignIn': 'La tua password è stata creata. Ora accedi con la tua email e la nuova password.',
  'auth.create.error': 'Non è stato possibile creare la password. Riprova.',
  'auth.create.sendCode': 'Crea la password con un codice',
  'auth.create.haveAccount': 'Hai già una password?',
  'auth.create.missingEmail': 'Email mancante: torna indietro e inserisci la tua email.',

  // Recupero password (codice OTP)
  'auth.reset.subtitle': 'Inserisci l\'email del tuo account: ti invieremo un codice di verifica a 6 cifre.',
  'auth.reset.sendCode': 'Invia codice',
  'auth.reset.codeSentTo': 'Abbiamo inviato un codice a 6 cifre a {{email}}. Controlla anche lo spam.',
  'auth.reset.code': 'Codice di verifica',
  'auth.reset.codeInvalidFormat': 'Inserisci il codice a 6 cifre ricevuto via email',
  'auth.reset.codeVerified': 'Codice verificato: scegli la nuova password',
  'auth.reset.newPassword': 'Nuova password',
  'auth.reset.passwordTooShort': 'La password deve avere almeno 6 caratteri',
  'auth.reset.submit': 'Reimposta password',
  'auth.reset.resendCode': 'Invia di nuovo il codice',
  'auth.reset.codeResent': 'Ti abbiamo inviato un nuovo codice.',
  'auth.reset.changeEmail': 'Cambia email',
  'auth.reset.accountNotFound': 'Non esiste un account con questa email. Verifica l\'indirizzo e riprova.',
  'auth.reset.rateLimit': 'Troppi tentativi. Aspetta qualche minuto prima di riprovare.',
  'auth.reset.sendError': 'Non è stato possibile inviare il codice. Riprova.',
  'auth.reset.invalidCode': 'Codice non valido o scaduto. Controlla il codice o richiedine uno nuovo.',
  'auth.reset.weakPassword': 'Password troppo debole: scegline una più lunga o complessa.',
  'auth.reset.samePassword': 'La nuova password deve essere diversa da quella attuale.',
  'auth.reset.updateError': 'Non è stato possibile aggiornare la password. Riprova.',
  'auth.reset.successTitle': 'Password aggiornata',
  'auth.reset.successSignedIn': 'La password è stata aggiornata e hai effettuato l\'accesso.',
  'auth.reset.successSignIn': 'La password è stata aggiornata. Ora accedi con la nuova password.',

  // Comuni
  'auth.resendIn': 'Riprova tra {{seconds}} s',
};

export type AuthTextKey = keyof typeof it;

const en: Record<AuthTextKey, string> = {
  'auth.signin.subtitle': 'Welcome back to Nomadiqe',
  'auth.signin.invalidCredentials':
    'Wrong email or password. If you have not created your password yet, tap "Sign Up" and enter your email: we will send you a code to create it right here in the app. Otherwise use "Forgot password?".',
  'auth.signin.emailNotConfirmed':
    'Your account is not active yet: create your password in the app with the code we email you.',
  'auth.signin.createPassword': 'Create password',

  'auth.signup.subtitle':
    'Nomadiqe is in invite-only beta. Enter your email: if it is already approved you complete the registration, otherwise you request access.',
  'auth.signup.continue': 'Continue',
  'auth.signup.invalidEmail': 'Enter a valid email address',
  'auth.signup.genericError': 'We could not complete the request. Please try again.',
  'auth.signup.networkError': 'No connection. Check your network and try again.',
  'auth.signup.existingTitle': 'You already have an account',
  'auth.signup.existingMessage': '{{email}} is already registered on Nomadiqe. Sign in with your email and password.',
  'auth.signup.existingNoPassword':
    'Haven\'t created your password yet? We will email you a code to create it right here in the app.',
  'auth.signup.alreadyRegisteredTitle': 'Account already exists',
  'auth.signup.alreadyRegisteredResent':
    'This email already has an account. If you have not created your password yet, we sent you a code to create it in the app.',
  'auth.signup.alreadyRegisteredNotResent':
    'This email already has an account. Sign in with your password or use "Forgot password?".',
  'auth.signup.emailNotSent':
    'Account created, but we could not send the email with the code. Tap "Resend code" in a minute.',
  'auth.signup.pendingTitle': 'Request under review',
  'auth.signup.pendingMessage':
    'We already received your access request for {{email}}. We will email you (check spam too) as soon as it is approved: then come back here and complete the registration.',
  'auth.signup.changeEmail': 'Use another email',
  'auth.signup.goToSignIn': 'Go to Sign In',

  'auth.waitlist.title': 'Request access',
  'auth.waitlist.subtitle':
    'Hosts, Creators and Jollies complete the registration right away; Traveler requests are reviewed by our team.',
  'auth.waitlist.phone': 'Mobile number',
  'auth.waitlist.phonePlaceholder': '+39 333 123 4567',
  'auth.waitlist.phoneInvalid': 'Enter a valid mobile number',
  'auth.waitlist.role': 'Select your role',
  'auth.waitlist.roleRequired': 'Select a role',
  'auth.waitlist.referral': 'Invite code (optional)',
  'auth.waitlist.referralPlaceholder': 'E.g. ABC123',
  'auth.waitlist.submit': 'Send request',
  'auth.waitlist.submitFastTrack': 'Continue registration',
  'auth.waitlist.roleTraveler': 'Traveler',
  'auth.waitlist.roleTravelerDesc': 'Discover and book stays at Nomadiqe properties',
  'auth.waitlist.roleHost': 'Host',
  'auth.waitlist.roleHostDesc': 'List your properties and collaborate with creators',
  'auth.waitlist.roleCreator': 'Creator',
  'auth.waitlist.roleCreatorDesc': 'Create content and collaborate with hosts',
  'auth.waitlist.roleJolly': 'Jolly',
  'auth.waitlist.roleJollyDesc': 'Offer professional services to hosts and creators',
  'auth.waitlist.legalTerms': 'Terms of Service',
  'auth.waitlist.legalPrivacy': 'Privacy Policy',

  'auth.terms.accept': 'I have read and accept the [terms], the [privacy] and the [rules].',
  'auth.terms.communityRules': 'Community Rules',
  'auth.terms.zeroTolerance':
    'Nomadiqe has zero tolerance for offensive, discriminatory or abusive content and for users who post it: reported content is removed and the responsible accounts may be permanently banned.',
  'auth.terms.required': 'To continue, accept the Terms of Service, Privacy Policy and Community Rules.',
  'auth.terms.a11y': 'I accept the Terms of Service, Privacy Policy and Community Rules',
  'auth.waitlist.doneTitle': 'Request sent',
  'auth.waitlist.doneMessage':
    'Thank you! We received your request to access Nomadiqe. We will write to {{email}} within the next 2-4 weeks (check spam too).',
  'auth.waitlist.doneDuplicate':
    'We had already received a request for {{email}}: it is under review and we will email you.',
  'auth.waitlist.doneNext':
    'Once approved, come back here, tap "Sign Up" and enter the same email to complete the registration.',

  'auth.create.title': 'Create your password',
  'auth.create.subtitle':
    'We sent a 6-digit code to {{email}}. Enter it below and choose your password (check spam too).',
  'auth.create.codeVerified': 'Code verified: choose your password',
  'auth.create.submit': 'Create password and sign in',
  'auth.create.codeResent': 'Request sent',
  'auth.create.codeResentMessage':
    'If your account still needs a password, you will receive a new code at {{email}} within a few minutes. The previous code is no longer valid.',
  'auth.create.note':
    'The code is only sent to approved accounts that do not have a password yet. If you already have a password, sign in or use "Forgot password?".',
  'auth.create.successTitle': 'Account activated',
  'auth.create.successSignedIn': 'Your password has been created and you are now signed in. Welcome to Nomadiqe!',
  'auth.create.successSignIn': 'Your password has been created. Now sign in with your email and the new password.',
  'auth.create.error': 'We could not create the password. Please try again.',
  'auth.create.sendCode': 'Create your password with a code',
  'auth.create.haveAccount': 'Already have a password?',
  'auth.create.missingEmail': 'Email missing: go back and enter your email.',

  'auth.reset.subtitle': 'Enter your account email: we will send you a 6-digit verification code.',
  'auth.reset.sendCode': 'Send code',
  'auth.reset.codeSentTo': 'We sent a 6-digit code to {{email}}. Check spam too.',
  'auth.reset.code': 'Verification code',
  'auth.reset.codeInvalidFormat': 'Enter the 6-digit code you received by email',
  'auth.reset.codeVerified': 'Code verified: choose your new password',
  'auth.reset.newPassword': 'New password',
  'auth.reset.passwordTooShort': 'Password must be at least 6 characters',
  'auth.reset.submit': 'Reset password',
  'auth.reset.resendCode': 'Resend code',
  'auth.reset.codeResent': 'We sent you a new code.',
  'auth.reset.changeEmail': 'Change email',
  'auth.reset.accountNotFound': 'There is no account with this email. Check the address and try again.',
  'auth.reset.rateLimit': 'Too many attempts. Wait a few minutes before trying again.',
  'auth.reset.sendError': 'We could not send the code. Please try again.',
  'auth.reset.invalidCode': 'Invalid or expired code. Check the code or request a new one.',
  'auth.reset.weakPassword': 'Password too weak: choose a longer or more complex one.',
  'auth.reset.samePassword': 'The new password must be different from the current one.',
  'auth.reset.updateError': 'We could not update the password. Please try again.',
  'auth.reset.successTitle': 'Password updated',
  'auth.reset.successSignedIn': 'Your password has been updated and you are now signed in.',
  'auth.reset.successSignIn': 'Your password has been updated. Now sign in with the new password.',

  'auth.resendIn': 'Retry in {{seconds}} s',
};

/**
 * `t` del sistema i18n + `tx` per le chiavi sopra (con testo di riserva).
 */
export function useAuthTexts() {
  const { t, locale } = useI18n();
  const defaults = locale === 'it' ? it : en;
  const tx = (key: AuthTextKey, params?: Record<string, unknown>) =>
    t(key, { ...params, defaultValue: defaults[key] });
  return { t, tx, locale };
}
