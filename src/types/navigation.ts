/**
 * Navigation Types - React Navigation
 */

import type { NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { UserRole } from './user';
import type { RevenueExploreRouteParams, RevenueHomeRouteParams, RevenueProfileRouteParams } from './navigation.revenue';

// Auth Stack
export type AuthStackParamList = {
  SignIn: undefined;
  SignUp: undefined;
  ForgotPassword: undefined;
  VerifyEmail: { email: string };
  VerifyEmailSecond: { email: string };
  ResetPassword: { token: string };
};

// Onboarding Stack
export type OnboardingStackParamList = {
  Welcome: undefined;
  RoleSelection: undefined;
  JollySubcategory: undefined;
  ProfileCompletion: { role?: UserRole };
  HostPropertyTypeSelection: undefined;
  HostPropertyBasicInfo: undefined;
  HostPropertyAmenities: undefined;
  HostPropertyPhotos: undefined;
  // Onboarding host: la struttura si crea solo all'ultimo passo (HostBasePrice), quindi niente propertyId
  HostCollaborationSettings: undefined;
  HostKolbedProgram: undefined;
  HostBasePrice: undefined;
  HostOnboarding: undefined;
  CreatorOnboarding: undefined;
  JollyOnboarding: undefined;
};

// Main Tabs
// HomeTab / ExploreTab / ProfileTab contengono uno stack: si può aprire direttamente una sua
// schermata, es. navigate('ProfileTab', { screen: 'MyBookings', initial: false }).
export type MainTabParamList = {
  HomeTab: NavigatorScreenParams<HomeStackParamList> | undefined;
  ExploreTab: NavigatorScreenParams<ExploreStackParamList> | undefined;
  Create: undefined;
  KOLBEDTab: undefined;
  ProfileTab: NavigatorScreenParams<ProfileStackParamList> | undefined;
};

// Home Stack
export type HomeStackParamList = {
  HomeFeed: undefined;
  PostDetail: { postId: string };
  UserProfile: { userId: string };
  PropertyDetail: { propertyId: string };
  Comments: { postId: string };
  /** "Scrivi" dal profilo pubblico aperto dal feed (screens/messages/ConversationScreen) */
  Conversation: { recipientId: string; recipientName: string };
} & RevenueHomeRouteParams;

// Explore Stack
export type ExploreStackParamList = {
  ExploreMap: undefined;
  /** refSlug = slug del link referral /r/<slug> (attribuzione al creator), inoltrato alla richiesta */
  PropertyDetail: { propertyId: string; refSlug?: string };
  /** Richiesta di prenotazione (schermata in screens/bookings); refSlug → bookingReferralSlug */
  BookingRequest: { propertyId: string; refSlug?: string };
  UserProfile: { userId: string };
  Filters: undefined;
} & RevenueExploreRouteParams;

export type ExploreScreenProps<T extends keyof ExploreStackParamList> = 
  NativeStackScreenProps<ExploreStackParamList, T>;

// Profile Stack
export type ProfileStackParamList = {
  Profile: undefined;
  EditProfile: undefined;
  Settings: undefined;
  Favorites: undefined;
  Bookings: undefined;
  Dashboard: undefined;
  HostStructure: { propertyId?: string };
  HostStructureView: { propertyId: string };
  EditStructure: { propertyId: string };
  NewPropertyOnboarding: undefined;
  MessagesList: undefined;
  NewConversation: undefined;
  Conversation: { recipientId: string; recipientName: string };
  Notifications: undefined;
  HostCollaborationRequestDetail: { requestId: string };
  ViewUserProfile: { userId: string };
  /** Dettaglio post: immagini, like, commenti (stesso stack del profilo) */
  PostDetail: { postId: string };
  /** Prenotazioni del viaggiatore (screens/bookings) */
  MyBookings: undefined;
  /** Host: richieste e prenotazioni ricevute (screens/bookings) */
  HostBookings: undefined;
  /** open: azione da aprire subito (link delle notifiche: paga, recensisci, conferma il soggiorno) */
  BookingDetail: { bookingId: string; open?: 'pay' | 'review' | 'stayCheck' };
  /** Utenti bloccati (screens/profile/BlockedUsersScreen) */
  BlockedUsers: undefined;
  /** Jolly: dashboard nativa (servizi, richieste, prenotazioni, collaborazioni, link, pagamenti) (screens/jolly) */
  JollyDashboard: undefined;

  // ── Collaborazioni native (screens/collaborations) ─────────────────────────
  // Sostituiscono "Gestisci le collaborazioni dal sito" e app/collaborations/[id] del sito.
  // Da KOL&BED, Dashboard e notifiche si aprono nella tab Profilo:
  // navigate('ProfileTab', { screen: 'CollabDetail', params: { collaborationId }, initial: false }).
  /** "Le mie collaborazioni" per ogni ruolo; initialStatus validato nella schermata ('all' se non valido) */
  CollabList: { initialStatus?: string } | undefined;
  /** Dettaglio di una collaborazione (tutte le parti, anche la prenotazione di servizi jolly) */
  CollabDetail: { collaborationId: string };
  /** Editor dei termini: 'counter' = controproposta dal passo 1, 'edit' = "Modifica termini" del passo 2 */
  CollabProposeTerms: { collaborationId: string; mode: 'counter' | 'edit' };

  // ── Servizi jolly nativi (screens/jolly) ───────────────────────────────────
  // Sostituiscono /dashboard/jolly/services/*, /services/[id]/manage, /dashboard/jolly/bookings/[id]
  // e la sezione link tracciati della dashboard jolly del sito.
  /** Crea (senza serviceId) / modifica (con serviceId) un servizio jolly */
  JollyServiceForm: { serviceId?: string } | undefined;
  /** Calendario per aprire/chiudere le date del servizio (opzionale: per pacchetto esperienza) */
  JollyServiceAvailability: { serviceId: string; packageId?: string; title?: string };
  /** Catalogo prodotti del servizio (fornitore / farmacista) */
  JollyServiceCatalog: { serviceId: string; title?: string };
  /** Dettaglio di una prenotazione di servizio pagata (transazione Stripe) */
  JollyBookingDetail: { transactionId: string };
  /** Link di condivisione e referral tracciati del jolly */
  JollyLinks: undefined;

  // ── Strutture nella tab Profilo (screens/host) ─────────────────────────────
  // Sostituiscono "Apri la struttura sul sito" (BookingDetail, KOL&BED senza Esplora,
  // "Anteprima pubblica" dell'host) e le azioni di /properties/[id]/manage del sito.
  /** Scheda struttura (wrapper di screens/property/PropertyDetailScreen con proxy di navigazione) */
  ProfilePropertyDetail: { propertyId: string };
  /** Richiesta di prenotazione aperta da ProfilePropertyDetail (wrapper di screens/bookings/BookingRequestScreen) */
  ProfileBookingRequest: { propertyId: string };
  /** Posizione della struttura sulla mappa (pin trascinabile + ricerca indirizzo) */
  HostPropertyLocation: { propertyId: string };
  /** Link della struttura: pubblico, ospite personale, referral creator (link /r/<slug> da condividere) */
  HostPropertyLinks: { propertyId: string };

  // ── Account e profilo (screens/profile/edit) ───────────────────────────────
  // Sostituiscono /onboarding?edit_step=social e la gestione del piano sul sito.
  /** Creator: follower per social e lingue parlate */
  AccountCreatorSocialEdit: undefined;
  /** Piano attuale (Account Pro: disdetta a fine periodo; annuale: richiesta all'assistenza). Mai acquisti. */
  AccountSubscription: undefined;
  /**
   * Pagamenti (Stripe Connect) di host, creator e jolly: al posto di "Attiva i pagamenti sul sito".
   * autoStart = notifica "Pagamenti approvati" (/profile?stripe=setup): la configurazione parte da sola.
   */
  AccountPayouts: { autoStart?: boolean } | undefined;
} & AdminStackParamList & RevenueProfileRouteParams;

/**
 * Pannello admin nativo (screens/admin): stesse sezioni del pannello del sito (/admin-panel),
 * registrate nello stack del profilo. Ogni schermata mostra "Accesso riservato agli admin"
 * se l'utente non è admin (AdminScreen in screens/admin/components/AdminUI.tsx).
 */
export type AdminStackParamList = {
  /** Home del pannello: gruppi Da approvare / Utenti / Messaggi / Crescita / Sistema */
  AdminHome: undefined;
  // Da approvare
  AdminHostPending: undefined;
  AdminJollyPending: undefined;
  AdminCleanerApprovals: undefined;
  AdminCreatorVerification: undefined;
  AdminPaymentActivation: undefined;
  AdminPropertyMedia: undefined;
  AdminPosts: undefined;
  AdminComments: undefined;
  AdminBioLinks: undefined;
  AdminSocialLinkRequests: undefined;
  AdminCreatorAnalytics: undefined;
  // Utenti
  AdminUsers: undefined;
  AdminUserDetail: { userId: string };
  AdminApprovedIncomplete: undefined;
  AdminWaitlist: undefined;
  AdminRoleVisibility: undefined;
  AdminCommissions: undefined;
  // Messaggi
  AdminSupport: undefined;
  AdminSupportThread: { ticketId: string };
  AdminHostCreatorMessages: undefined;
  AdminInvites: undefined;
  // Collaborazioni e chat
  AdminCollaborations: undefined;
  AdminChat: undefined;
  // Crescita
  AdminReferrals: undefined;
  AdminHostReferralLinks: undefined;
  AdminHostsByReferral: undefined;
  AdminBlog: undefined;
  // Sistema
  AdminResendEvents: undefined;
  AdminDebugEmail: undefined;
};

/**
 * Schermate del profilo TOLTE dalla navigazione (Fase 1): i loro dati stanno su tabelle
 * che in produzione non esistono (support_tickets*, affiliate_*, traveler_booking_links,
 * jolly_products) oppure sono solo admin (la moderazione si fa dal pannello admin del sito).
 * I sorgenti restano per il porting futuro su API del sito; non sono registrate in
 * ProfileStack, quindi dalle schermate raggiungibili non si può navigare qui (il tipo
 * ProfileStackParamList non le contiene).
 */
export type DisabledProfileStackParamList = {
  Admin: undefined;
  RequestSupport: undefined;
  SupportConversation: { ticketId?: string };
  AdminSupportTicket: { ticketId: string };
  /** Host: link pagamento / anteprima per viaggiatori */
  HostTravelerLink: undefined;
  AffiliateLinkRequests: undefined;
  JollyProductList: { jollyId: string };
  JollyMyProducts: undefined;
};

/**
 * Stack locale degli utenti "solo link" (profiles.link_only_path): montato da RootNavigator
 * in un NavigationContainer separato, al posto di Main. NON fa parte di RootStackParamList
 * né di ProfileStackParamList (come GuestStackParamList in navigation/GuestStack.tsx).
 * Sul sito questi utenti vedono solo la pagina del link (+ /properties, /share, /profile, /services…):
 * PropertyDetail / BookingRequest / UserProfile hanno gli stessi nomi dello stack Esplora,
 * così screens/property/PropertyDetailScreen naviga senza proxy.
 */
export type LinkOnlyStackParamList = {
  /** Base: risolve link_only_path in una schermata nativa (browser in-app solo per percorsi sconosciuti) */
  LinkOnlyHome: { path: string };
  /** Versione nativa di /share/<hostId> (target dei link /r/<slug> senza property_id) */
  AccountLinkHostProperties: { hostId: string; refSlug?: string };
  /** refSlug del link /r/<slug>: la scheda lo passa alla richiesta (bookingReferralSlug, come il sito) */
  PropertyDetail: { propertyId: string; refSlug?: string };
  BookingRequest: { propertyId: string; refSlug?: string };
  UserProfile: { userId: string };
};

export type LinkOnlyScreenProps<T extends keyof LinkOnlyStackParamList> =
  NativeStackScreenProps<LinkOnlyStackParamList, T>;

// Dashboard Stack (per ruolo)
export type DashboardStackParamList = {
  DashboardHome: { role: UserRole };
  // Host
  HostProperties: undefined;
  CreateProperty: undefined;
  EditProperty: { propertyId: string };
  PropertyBookings: { propertyId: string };
  // Creator
  CreatorAnalytics: undefined;
  CreatorSocial: undefined;
  CreatorSettings: undefined;
  // Jolly
  JollyServices: undefined;
  CreateService: undefined;
  EditService: { serviceId: string };
  ServiceRequests: undefined;
};

// Messages Stack
export type MessagesStackParamList = {
  MessagesList: undefined;
  Conversation: { conversationId: string; recipientId: string; recipientName: string };
  NewMessage: undefined;
};

// Communities Stack
export type CommunitiesStackParamList = {
  CommunitiesList: undefined;
  CommunityDetail: { communityId: string };
  CreateCommunity: undefined;
};

// Root Stack (top level)
export type RootStackParamList = {
  Auth: NavigatorScreenParams<AuthStackParamList>;
  /** Flusso ospite: vista struttura da link + Sign Up se torna indietro */
  GuestStack: { propertyId: string };
  Onboarding: NavigatorScreenParams<OnboardingStackParamList>;
  Main: NavigatorScreenParams<MainTabParamList>;
  // Modal screens
  CreatePost: undefined;
  ImageViewer: { images: string[]; initialIndex: number };
  SharePost: { postId: string };
  ReportContent: { contentType: 'post' | 'comment' | 'user'; contentId: string };
};

// Screen Props Types
export type AuthScreenProps<T extends keyof AuthStackParamList> = 
  NativeStackScreenProps<AuthStackParamList, T>;

export type OnboardingScreenProps<T extends keyof OnboardingStackParamList> = 
  NativeStackScreenProps<OnboardingStackParamList, T>;

export type MainTabScreenProps<T extends keyof MainTabParamList> = 
  BottomTabScreenProps<MainTabParamList, T>;

export type HomeScreenProps<T extends keyof HomeStackParamList> = 
  NativeStackScreenProps<HomeStackParamList, T>;

export type ProfileScreenProps<T extends keyof ProfileStackParamList> =
  NativeStackScreenProps<ProfileStackParamList, T>;

/** Props delle schermate del pannello admin (registrate nello stack del profilo). */
export type AdminRouteProps<T extends keyof AdminStackParamList> =
  NativeStackScreenProps<ProfileStackParamList, T>;

/** Props delle schermate disattivate (vedi DisabledProfileStackParamList): solo per far compilare i sorgenti conservati. */
export type DisabledProfileScreenProps<T extends keyof DisabledProfileStackParamList> =
  NativeStackScreenProps<ProfileStackParamList & DisabledProfileStackParamList, T>;

export type RootStackScreenProps<T extends keyof RootStackParamList> =
  NativeStackScreenProps<RootStackParamList, T>;
