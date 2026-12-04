/**
 * Testi di onboarding e strumenti account (P11, SPEC §10 PR-1): benvenuto, registrazione,
 * verifica email, validatori, menu di uscita dall'onboarding, stato dell'account (host e jolly in
 * revisione), revisione host, passo jolly, profilo del viaggiatore, collaborazioni.
 * PR-2: conferma della richiesta di collaborazione, testo KOL&BED dell'onboarding host (P10),
 * schermate degli utenti "solo link" (account, chat con i propri host).
 * Italiano per primo; `en` con le stesse chiavi. Segnaposto: %{nome}.
 */

const it = {
  // Profilo del viaggiatore (richiesta una tantum, saltabile)
  travelerProfilePromptTitle: 'Completa il tuo profilo',
  travelerProfilePromptSkip: 'Più tardi',
  travelerProfilePromptIntro:
    'Gli host vedono il tuo nome quando ricevono una richiesta di prenotazione. Aggiungi nome e cognome e, se vuoi, una foto.',
  travelerProfilePromptName: 'Nome e cognome',
  travelerProfilePromptNamePlaceholder: 'Es. Giulia Rossi',
  travelerProfilePromptNameInvalid: 'Inserisci nome e cognome (almeno 2 caratteri).',
  travelerProfilePromptPhoto: 'Aggiungi una foto',
  travelerProfilePromptChangePhoto: 'Cambia foto',
  travelerProfilePromptSave: 'Salva',
  travelerProfilePromptSaved: 'Profilo aggiornato.',
  travelerProfilePromptError: 'Salvataggio non riuscito. Controlla la connessione e riprova.',
  travelerProfilePromptPhotoError: 'Caricamento della foto non riuscito. Riprova.',
  photoPermission: "Consenti l'accesso alle foto per scegliere un'immagine.",
  creatorMediaKitTitle: 'Media kit',
  creatorReferralTitle: 'Link referral',

  // Benvenuto (WelcomeScreen)
  welcomeTitle: 'Benvenuto su Nomadiqe',
  welcomeSubtitle: 'Connettiti, collabora e scopri soggiorni unici in tutto il mondo',
  welcomeStart: 'Inizia',

  // Registrazione (SignUpScreen)
  signupWaitlistSubtitleAllFastTrack:
    'Scegli il tuo ruolo e inserisci il cellulare: dopo l’invio ricevi subito il codice per creare la password ed entrare nell’app.',
  signupCreatorInviteHint: 'Il ruolo Creator è disponibile con un codice invito: inseriscilo qui sotto.',

  // Verifica email (VerifyEmailScreen)
  verifyForgotHint: 'Hai già creato una password e non la ricordi? Usa “Password dimenticata”.',
  verifySessionLostTitle: 'Codice scaduto',
  verifySessionLostBody:
    'Il codice verificato è scaduto prima del salvataggio della password. Chiedi un nuovo codice e inseriscilo qui insieme alla password.',
  verifyRequestNewCode: 'Chiedi un nuovo codice',
  verifyNewCodeSent: 'Ti abbiamo inviato un nuovo codice a %{email}.',

  // Validatori (utils/validators.ts)
  validatorEmailRequired: "Inserisci l'email",
  validatorEmailInvalid: 'Indirizzo email non valido',
  validatorPasswordMin: 'La password deve avere almeno 8 caratteri',
  validatorPasswordLower: 'La password deve contenere almeno una lettera minuscola',
  validatorPasswordUpper: 'La password deve contenere almeno una lettera maiuscola',
  validatorPasswordNumber: 'La password deve contenere almeno un numero',
  validatorUsernameMin: 'Il nome utente deve avere almeno 3 caratteri',
  validatorUsernameMax: 'Il nome utente può avere al massimo 30 caratteri',
  validatorUsernameChars: 'Il nome utente può contenere solo lettere, numeri e trattino basso (_)',
  validatorBioMax: 'La descrizione può avere al massimo 30 caratteri',

  // Menu di uscita dall'onboarding (OnboardingExitMenu)
  exitMenuA11y: 'Opzioni account',
  exitSignOut: 'Esci',
  exitDeleteAccount: 'Elimina account',
  exitCancel: 'Annulla',
  exitClose: 'Chiudi',
  exitSignOutTitle: 'Vuoi uscire?',
  exitSignOutBody: 'Potrai riprendere la registrazione da dove eri accedendo di nuovo.',
  exitDeleteChecking: "Verifica dell'account in corso…",
  exitDeleteCheckError: 'Non riusciamo a verificare il tuo account. Controlla la connessione e riprova.',
  exitDeleteTitle: "Eliminare l'account?",
  exitDeleteBody:
    "L'eliminazione è definitiva: profilo, foto, strutture e dati collegati vengono cancellati. Per confermare scrivi %{word} qui sotto.",
  exitDeleteConfirmLabel: 'Conferma',
  exitDeleteMismatch: 'Scrivi %{word} in maiuscolo per confermare.',
  exitDeleteForever: 'Elimina definitivamente',
  exitDeleteError:
    "Non è stato possibile eliminare l'account: nessun dato è stato cancellato. Riprova o scrivi a %{email}.",
  exitDeletedTitle: 'Account eliminato',
  exitDeletedBody: 'Il tuo account e i dati collegati sono stati eliminati.',
  exitDeleteBlockedTitle: "Prima di eliminare l'account",
  exitDeleteBlockedBody:
    "Hai un abbonamento attivo o un account Stripe collegato: scrivi all'assistenza, ti aiutiamo a chiuderli e a completare l'eliminazione.",
  exitWriteSupport: "Scrivi all'assistenza",
  exitOpenError: 'Impossibile aprire il link. Scrivici a %{email}.',

  // Stato dell'account (AccountStatusBanner)
  statusHostPendingTitle: 'Profilo in attesa di attivazione',
  statusHostPendingSubtitle: 'Il team Nomadiqe sta revisionando il tuo profilo host e la tua struttura.',
  statusHostPendingBody:
    'Ti avviseremo via email non appena le funzioni del tuo account (dashboard, calendario, KOL&BED) verranno attivate. Nel frattempo puoi controllare e completare il tuo profilo.',
  statusJollyPendingTitle: 'Registrazione completata',
  statusJollyPendingSubtitle: 'La tua richiesta è in attesa di approvazione dal team Nomadiqe.',
  statusJollyPendingBody:
    'Stiamo revisionando il tuo profilo e i servizi che offri: ti contatteremo via email non appena verrai approvato.',
  statusJollyRejectedTitle: 'Richiesta non approvata',
  statusJollyRejectedBody:
    "La tua richiesta come Jolly non è stata approvata. Per informazioni scrivi all'assistenza.",
  statusCalendarLockedTitle: 'Calendario non ancora attivo',
  statusCalendarLockedBody:
    'Il calendario con i prezzi per data e la sincronizzazione con Airbnb e Booking.com si attiva quando il team Nomadiqe approva il tuo account host.',
  statusAddPropertyLocked:
    'Potrai aggiungere altre strutture quando il team Nomadiqe avrà attivato la Dashboard del tuo account.',
  statusRefresh: 'Aggiorna',

  // Revisione host (HostInReviewScreen + accettazione documenti)
  hostLegalTitle: 'Documenti da accettare',
  hostLegalTerms: 'Accetto i Termini di servizio',
  hostLegalPrivacy: "Ho letto l'Informativa privacy",
  hostLegalHostTerms: 'Accetto le Condizioni per gli host',
  hostLegalRead: 'Leggi',
  hostLegalRequired: 'Accetta tutti i documenti per continuare.',
  hostFinishTitle: 'Completa la registrazione host',
  hostFinishBody: 'Accetta i documenti qui sotto per inviare il tuo profilo e la tua struttura alla revisione.',
  hostSubmitForReview: 'Invia per la revisione',
  hostCompleteError: 'Invio non riuscito. Controlla la connessione e riprova.',
  hostPropertyMissing: 'Prima di inviare la richiesta aggiungi la tua struttura.',
  hostAddProperty: 'Aggiungi la struttura',
  hostInReviewTitle: 'Richiesta inviata',
  hostInReviewBody:
    'Il team Nomadiqe sta controllando il tuo profilo e la tua struttura. Ti avviseremo via email appena il tuo account sarà attivo.',
  hostInReviewNextTitle: 'Cosa succede ora',
  hostInReviewNext1: 'Controlliamo i dati e le foto della struttura.',
  hostInReviewNext2: "All'approvazione si attivano la dashboard e il calendario con i prezzi per data.",
  hostInReviewNext3: "Nel frattempo puoi completare il profilo ed esplorare l'app.",
  hostActiveTitle: 'Il tuo account host è attivo',
  hostActiveBody: "Puoi gestire la struttura, il calendario e le prenotazioni dall'app.",
  goToApp: "Vai all'app",

  // Passo jolly (JollyOnboardingScreen)
  jollyStepTitle: 'Il tuo primo servizio',
  jollyStepBody:
    'Per inviare la richiesta di approvazione crea almeno un servizio: tipo, descrizione, prezzo e foto. Potrai modificarlo e aggiungerne altri in seguito.',
  jollyStepCreateService: 'Crea il servizio',
  jollyStepAddAnother: 'Aggiungi un altro servizio',
  jollyStepServicesCount: 'Servizi creati: %{count}',
  jollyStepNoServices: 'Nessun servizio ancora.',
  jollyStepSubmit: "Invia per l'approvazione",
  jollyStepServiceRequired: "Crea almeno un servizio prima di inviare la richiesta.",
  jollyStepSubmitError: 'Invio non riuscito. Controlla la connessione e riprova.',
  jollyStepLoadError: 'Non riusciamo a leggere i tuoi servizi. Tira giù per riprovare.',
  jollyStepSubmittedTitle: 'Richiesta inviata',
  jollyStepSubmittedBody:
    'Il team Nomadiqe sta revisionando il tuo profilo e i tuoi servizi: ti avviseremo via email appena verrai approvato.',

  // Scelta del ruolo (RoleSelectionScreen, GET /api/onboarding/allowed-roles)
  roleRequestPending: 'La tua richiesta come %{role} è in valutazione. Nel frattempo puoi entrare come Traveler.',
  rolesLoadError:
    'Non riusciamo a verificare i ruoli disponibili: scegli il tuo ruolo, lo controlleremo al salvataggio.',

  // Profilo
  profileCollaborations: 'Collaborazioni',
  profileJollyDashboard: 'Dashboard jolly',

  // Richiesta di collaborazione inviata (CollaborationRequestSheet, SPEC §10 n. 29)
  collabRequestSentTitle: 'Richiesta inviata',
  collabRequestSentCreatorBody: "L'host ha 10 giorni per rispondere.",
  collabRequestSentHostBody: 'Ti avviseremo quando il creator risponde.',
  collabRequestSentView: 'Vedi',
  collabRequestSentOk: 'OK',

  // Programma KOL&BED nell'onboarding host (testo P10)
  kolbedProgramCleaningDesc:
    "Il creator viene ospitato e paga solo le spese di pulizia, prenotando le notti tramite Nomadiqe. In cambio promuove la struttura all'esterno con il link dell'host.",
  kolbedCommissionNote:
    'Le collaborazioni con i creator non hanno costi per l’host. Sulle prenotazioni pagate tramite Nomadiqe si applica una commissione del 5%, ridotta dai punti host fino allo 0%. Dalla data comunicata con preavviso, il creator paga a Nomadiqe una quota di servizio di 5 € e una cauzione di 20 € ogni 2 notti, restituita quando consegna i contenuti.',

  // Utenti "solo link" (LinkOnlyStack, SPEC §10 n. 5 e n. 46)
  linkOnlyMyBookings: 'Le mie prenotazioni',
  linkOnlyAccount: 'Account',
  linkOnlyAccountTitle: 'Account',
  linkOnlyAccountIntro:
    'Il tuo account è stato creato da un link condiviso: da qui vedi le tue prenotazioni, leggi i documenti legali, esci o elimini l’account.',
  linkOnlyAccountDocuments: 'Documenti',
  linkOnlyAccountTerms: 'Termini di servizio',
  linkOnlyAccountPrivacy: 'Informativa privacy',
  linkOnlyAccountCommunity: 'Regole della community',
  linkOnlyAccountOpenError: 'Impossibile aprire la pagina. Riprova più tardi.',
  linkOnlySignOutBody: 'Potrai accedere di nuovo con la tua email per ritrovare le tue prenotazioni.',
  linkOnlyChatTitle: 'Messaggi',
  linkOnlyChatChecking: 'Apertura della chat…',
  linkOnlyChatDeniedTitle: 'Chat non disponibile',
  linkOnlyChatDeniedBody:
    'Con un account creato da un link condiviso puoi scrivere solo agli host delle strutture che hai richiesto o prenotato.',
  linkOnlyChatError: 'Non riusciamo ad aprire la chat. Controlla la connessione e riprova.',
  linkOnlyRetry: 'Riprova',
  linkOnlyBack: 'Indietro',
  linkOnlyBookingsEmptyHint:
    "Apri il link che hai ricevuto per scegliere le date e inviare la richiesta all'host: la risposta arriverà via email e in questa pagina.",
};

const en: Record<keyof typeof it, string> = {
  travelerProfilePromptTitle: 'Complete your profile',
  travelerProfilePromptSkip: 'Later',
  travelerProfilePromptIntro:
    'Hosts see your name when they receive a booking request. Add your full name and, if you like, a photo.',
  travelerProfilePromptName: 'Full name',
  travelerProfilePromptNamePlaceholder: 'E.g. Julia Smith',
  travelerProfilePromptNameInvalid: 'Enter your full name (at least 2 characters).',
  travelerProfilePromptPhoto: 'Add a photo',
  travelerProfilePromptChangePhoto: 'Change photo',
  travelerProfilePromptSave: 'Save',
  travelerProfilePromptSaved: 'Profile updated.',
  travelerProfilePromptError: 'Saving failed. Check your connection and try again.',
  travelerProfilePromptPhotoError: 'Photo upload failed. Please try again.',
  photoPermission: 'Allow access to your photos to choose an image.',
  creatorMediaKitTitle: 'Media kit',
  creatorReferralTitle: 'Referral links',

  welcomeTitle: 'Welcome to Nomadiqe',
  welcomeSubtitle: 'Connect, collaborate, and discover unique stays worldwide',
  welcomeStart: 'Get Started',

  signupWaitlistSubtitleAllFastTrack:
    'Choose your role and enter your phone number: right after sending you get the code to create your password and enter the app.',
  signupCreatorInviteHint: 'The Creator role is available with an invite code: enter it below.',

  verifyForgotHint: 'Already created a password and forgot it? Use “Forgot password”.',
  verifySessionLostTitle: 'Code expired',
  verifySessionLostBody:
    'The verified code expired before your password was saved. Request a new code and enter it here together with your password.',
  verifyRequestNewCode: 'Request a new code',
  verifyNewCodeSent: 'We sent a new code to %{email}.',

  validatorEmailRequired: 'Email is required',
  validatorEmailInvalid: 'Invalid email address',
  validatorPasswordMin: 'Password must be at least 8 characters',
  validatorPasswordLower: 'Password must contain at least one lowercase letter',
  validatorPasswordUpper: 'Password must contain at least one uppercase letter',
  validatorPasswordNumber: 'Password must contain at least one number',
  validatorUsernameMin: 'Username must be at least 3 characters',
  validatorUsernameMax: 'Username must be at most 30 characters',
  validatorUsernameChars: 'Username can only contain letters, numbers and underscores (_)',
  validatorBioMax: 'The description can be at most 30 characters',

  exitMenuA11y: 'Account options',
  exitSignOut: 'Sign out',
  exitDeleteAccount: 'Delete account',
  exitCancel: 'Cancel',
  exitClose: 'Close',
  exitSignOutTitle: 'Sign out?',
  exitSignOutBody: 'You can resume your registration where you left off by signing in again.',
  exitDeleteChecking: 'Checking your account…',
  exitDeleteCheckError: 'We could not check your account. Check your connection and try again.',
  exitDeleteTitle: 'Delete your account?',
  exitDeleteBody:
    'Deletion is permanent: profile, photos, properties and related data are deleted. To confirm, type %{word} below.',
  exitDeleteConfirmLabel: 'Confirmation',
  exitDeleteMismatch: 'Type %{word} in capital letters to confirm.',
  exitDeleteForever: 'Delete permanently',
  exitDeleteError: 'We could not delete your account: no data was deleted. Try again or write to %{email}.',
  exitDeletedTitle: 'Account deleted',
  exitDeletedBody: 'Your account and the related data have been deleted.',
  exitDeleteBlockedTitle: 'Before deleting your account',
  exitDeleteBlockedBody:
    'You have an active subscription or a connected Stripe account: write to support and we will help you close them and complete the deletion.',
  exitWriteSupport: 'Write to support',
  exitOpenError: 'Unable to open the link. Write to us at %{email}.',

  statusHostPendingTitle: 'Profile awaiting activation',
  statusHostPendingSubtitle: 'The Nomadiqe team is reviewing your host profile and your property.',
  statusHostPendingBody:
    'We will email you as soon as your account features (dashboard, calendar, KOL&BED) are activated. In the meantime you can review and complete your profile.',
  statusJollyPendingTitle: 'Registration completed',
  statusJollyPendingSubtitle: 'Your request is awaiting approval from the Nomadiqe team.',
  statusJollyPendingBody:
    'We are reviewing your profile and the services you offer: we will email you as soon as you are approved.',
  statusJollyRejectedTitle: 'Request not approved',
  statusJollyRejectedBody: 'Your Jolly request was not approved. For more information write to support.',
  statusCalendarLockedTitle: 'Calendar not active yet',
  statusCalendarLockedBody:
    'The calendar with per-date prices and the Airbnb and Booking.com sync is activated when the Nomadiqe team approves your host account.',
  statusAddPropertyLocked:
    'You can add more properties once the Nomadiqe team has activated the Dashboard of your account.',
  statusRefresh: 'Refresh',

  hostLegalTitle: 'Documents to accept',
  hostLegalTerms: 'I accept the Terms of Service',
  hostLegalPrivacy: 'I have read the Privacy Policy',
  hostLegalHostTerms: 'I accept the Host Conditions',
  hostLegalRead: 'Read',
  hostLegalRequired: 'Accept all the documents to continue.',
  hostFinishTitle: 'Complete your host registration',
  hostFinishBody: 'Accept the documents below to send your profile and your property for review.',
  hostSubmitForReview: 'Send for review',
  hostCompleteError: 'Sending failed. Check your connection and try again.',
  hostPropertyMissing: 'Add your property before sending the request.',
  hostAddProperty: 'Add your property',
  hostInReviewTitle: 'Request sent',
  hostInReviewBody:
    'The Nomadiqe team is checking your profile and your property. We will email you as soon as your account is active.',
  hostInReviewNextTitle: 'What happens next',
  hostInReviewNext1: 'We check the details and photos of your property.',
  hostInReviewNext2: 'Once approved, the dashboard and the calendar with per-date prices are activated.',
  hostInReviewNext3: 'In the meantime you can complete your profile and explore the app.',
  hostActiveTitle: 'Your host account is active',
  hostActiveBody: 'You can manage your property, calendar and bookings from the app.',
  goToApp: 'Go to the app',

  jollyStepTitle: 'Your first service',
  jollyStepBody:
    'To send your approval request, create at least one service: type, description, price and photos. You can edit it and add more later.',
  jollyStepCreateService: 'Create the service',
  jollyStepAddAnother: 'Add another service',
  jollyStepServicesCount: 'Services created: %{count}',
  jollyStepNoServices: 'No services yet.',
  jollyStepSubmit: 'Send for approval',
  jollyStepServiceRequired: 'Create at least one service before sending your request.',
  jollyStepSubmitError: 'Sending failed. Check your connection and try again.',
  jollyStepLoadError: 'We could not read your services. Pull down to try again.',
  jollyStepSubmittedTitle: 'Request sent',
  jollyStepSubmittedBody:
    'The Nomadiqe team is reviewing your profile and your services: we will email you as soon as you are approved.',

  roleRequestPending: 'Your %{role} request is under review. In the meantime you can join as a Traveler.',
  rolesLoadError: 'We could not check the available roles: choose your role, we will check it when saving.',

  profileCollaborations: 'Collaborations',
  profileJollyDashboard: 'Jolly dashboard',

  collabRequestSentTitle: 'Request sent',
  collabRequestSentCreatorBody: 'The host has 10 days to reply.',
  collabRequestSentHostBody: 'We will let you know when the creator replies.',
  collabRequestSentView: 'View',
  collabRequestSentOk: 'OK',

  kolbedProgramCleaningDesc:
    "The creator is hosted and only pays the cleaning costs, booking the nights through Nomadiqe. In return they promote the property externally with the host's link.",
  kolbedCommissionNote:
    'Collaborations with creators are free for hosts. Bookings paid through Nomadiqe carry a 5% commission, reduced by host points down to 0%. From the date stated in the notice, the creator pays Nomadiqe a €5 service fee plus a €20 deposit every 2 nights, returned when the content is delivered.',

  linkOnlyMyBookings: 'My bookings',
  linkOnlyAccount: 'Account',
  linkOnlyAccountTitle: 'Account',
  linkOnlyAccountIntro:
    'Your account was created from a shared link: from here you can see your bookings, read the legal documents, sign out or delete your account.',
  linkOnlyAccountDocuments: 'Documents',
  linkOnlyAccountTerms: 'Terms of Service',
  linkOnlyAccountPrivacy: 'Privacy Policy',
  linkOnlyAccountCommunity: 'Community rules',
  linkOnlyAccountOpenError: 'Unable to open the page. Please try again later.',
  linkOnlySignOutBody: 'You can sign in again with your email to find your bookings.',
  linkOnlyChatTitle: 'Messages',
  linkOnlyChatChecking: 'Opening the chat…',
  linkOnlyChatDeniedTitle: 'Chat not available',
  linkOnlyChatDeniedBody:
    'With an account created from a shared link you can only write to the hosts of the properties you requested or booked.',
  linkOnlyChatError: 'We could not open the chat. Check your connection and try again.',
  linkOnlyRetry: 'Try again',
  linkOnlyBack: 'Back',
  linkOnlyBookingsEmptyHint:
    'Open the link you received to choose the dates and send the request to the host: the answer will arrive by email and on this page.',
};

export const onboarding = { it, en };
