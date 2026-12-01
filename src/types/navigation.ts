/**
 * Navigation Types - React Navigation
 */

import type { NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { UserRole } from './user';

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
};

// Explore Stack
export type ExploreStackParamList = {
  ExploreMap: undefined;
  PropertyDetail: { propertyId: string };
  /** Richiesta di prenotazione (schermata in screens/bookings) */
  BookingRequest: { propertyId: string };
  UserProfile: { userId: string };
  Filters: undefined;
};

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
  BookingDetail: { bookingId: string };
  /** Utenti bloccati (screens/profile/BlockedUsersScreen) */
  BlockedUsers: undefined;
  /** Jolly: richieste e prenotazioni dei servizi, sola lettura (screens/jolly) */
  JollyDashboard: undefined;
} & AdminStackParamList;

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
