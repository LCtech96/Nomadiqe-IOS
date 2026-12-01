/**
 * Profile Stack Navigation
 * Stack per profilo, settings, dashboard
 *
 * Fase 1 (backend di produzione): NON sono registrate, e quindi non raggiungibili,
 * le schermate costruite su tabelle che in produzione non esistono o solo admin.
 * I file restano nel repo per il porting futuro (tipi in DisabledProfileStackParamList):
 *  - AdminScreen, AdminSupportTicketScreen (screens/profile) → vecchie schermate admin su tabelle
 *    assenti; sostituite dal pannello admin nativo in screens/admin (rotte Admin*, sotto)
 *  - RequestSupportScreen, SupportConversationScreen → support_tickets* assenti
 *    (l'assistenza è un link email/sito in Impostazioni)
 *  - AffiliateLinkRequestsScreen → affiliate_* assenti
 *  - HostTravelerLinkScreen → traveler_booking_links assente
 *  - JollyProductListScreen, JollyMyProductsScreen → jolly_products assente
 *
 * Registrate ma adattate alla produzione:
 *  - MessagesList / NewConversation / Conversation → /api/messages del sito (messages senza grant per l'app)
 *  - Notifications → /api/notifications/inbox del sito (notifications senza grant per l'app)
 *  - HostStructure / HostStructureView / EditStructure / NewPropertyOnboarding → lettura di properties +
 *    scritture via /api/properties/* (forma ridotta: video, calendario e iCal → "Gestisci dal sito")
 *
 * Fase 2:
 *  - MyBookings / HostBookings / BookingDetail → bookings (RLS) + /api/messages (richieste) +
 *    /api/bookings/accept|reject (services/bookings.service.ts)
 *  - JollyDashboard → /api/service-requests/mine e /api/jolly/inbox in sola lettura
 *  - BlockedUsers → /api/moderation/blocked (utenti bloccati)
 *
 * Pannello admin nativo (solo email admin, constants/admin.ts):
 *  - AdminHome + una schermata per sezione del pannello del sito → /api/admin/* (services/admin.service.ts)
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ProfileStackParamList } from '../types/navigation';

import ProfileScreen from '../screens/profile/ProfileScreen';
import DashboardScreen from '../screens/profile/DashboardScreen';
import HostStructureScreen from '../screens/host/HostStructureScreen';
import HostStructureViewScreen from '../screens/host/HostStructureViewScreen';
import EditStructureScreen from '../screens/host/EditStructureScreen';
import NewPropertyOnboardingScreen from '../screens/host/NewPropertyOnboardingScreen';
import NotificationsScreen from '../screens/profile/NotificationsScreen';
import MessagesListScreen from '../screens/messages/MessagesListScreen';
import NewConversationScreen from '../screens/messages/NewConversationScreen';
import ConversationScreen from '../screens/messages/ConversationScreen';

import SettingsScreen from '../screens/profile/SettingsScreen';
import EditProfileScreen from '../screens/profile/EditProfileScreen';
import HostCollaborationRequestDetailScreen from '../screens/profile/HostCollaborationRequestDetailScreen';
import ViewUserProfileScreen from '../screens/profile/ViewUserProfileScreen';
import PostDetailScreen from '../screens/home/PostDetailScreen';
import BlockedUsersScreen from '../screens/profile/BlockedUsersScreen';

// Fase 2: prenotazioni (viaggiatore / host) e dashboard jolly in sola lettura
import MyBookingsScreen from '../screens/bookings/MyBookingsScreen';
import HostBookingsScreen from '../screens/bookings/HostBookingsScreen';
import BookingDetailScreen from '../screens/bookings/BookingDetailScreen';
import JollyDashboardScreen from '../screens/jolly/JollyDashboardScreen';

// Pannello admin nativo (screens/admin): stesse sezioni di /admin-panel del sito.
// Raggiungibile da Profilo → "Pannello admin" (solo email admin); ogni schermata
// ricontrolla l'admin (AdminScreen) e le API /api/admin/* verificano la sessione.
import AdminHomeScreen from '../screens/admin/AdminHomeScreen';
import AdminHostPendingScreen from '../screens/admin/HostPendingScreen';
import AdminJollyPendingScreen from '../screens/admin/JollyPendingScreen';
import AdminCleanerApprovalsScreen from '../screens/admin/CleanerApprovalsScreen';
import AdminCreatorVerificationScreen from '../screens/admin/CreatorVerificationScreen';
import AdminPaymentActivationScreen from '../screens/admin/PaymentActivationScreen';
import AdminPropertyMediaScreen from '../screens/admin/PropertyMediaScreen';
import AdminPostsScreen from '../screens/admin/PostsScreen';
import AdminCommentsScreen from '../screens/admin/CommentsScreen';
import AdminBioLinksScreen from '../screens/admin/BioLinksScreen';
import AdminSocialLinkRequestsScreen from '../screens/admin/SocialLinkRequestsScreen';
import AdminCreatorAnalyticsScreen from '../screens/admin/CreatorAnalyticsScreen';
import AdminUsersScreen from '../screens/admin/UsersScreen';
import AdminUserDetailScreen from '../screens/admin/UserDetailScreen';
import AdminApprovedIncompleteScreen from '../screens/admin/ApprovedIncompleteScreen';
import AdminWaitlistScreen from '../screens/admin/WaitlistScreen';
import AdminRoleVisibilityScreen from '../screens/admin/RoleVisibilityScreen';
import AdminCommissionsScreen from '../screens/admin/CommissionsScreen';
import AdminSupportScreen from '../screens/admin/SupportScreen';
import AdminSupportThreadScreen from '../screens/admin/SupportThreadScreen';
import AdminHostCreatorMessagesScreen from '../screens/admin/HostCreatorMessagesScreen';
import AdminInvitesScreen from '../screens/admin/InvitesScreen';
import AdminCollaborationsScreen from '../screens/admin/CollaborationsScreen';
import AdminChatScreen from '../screens/admin/ChatScreen';
import AdminReferralsScreen from '../screens/admin/ReferralsScreen';
import AdminHostReferralLinksScreen from '../screens/admin/HostReferralLinksScreen';
import AdminHostsByReferralScreen from '../screens/admin/HostsByReferralScreen';
import AdminBlogScreen from '../screens/admin/BlogScreen';
import AdminResendEventsScreen from '../screens/admin/ResendEventsScreen';
import AdminDebugEmailScreen from '../screens/admin/DebugEmailScreen';

const Stack = createNativeStackNavigator<ProfileStackParamList>();

export function ProfileStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="Profile" component={ProfileScreen} />
      <Stack.Screen name="EditProfile" component={EditProfileScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="Dashboard" component={DashboardScreen} />
      <Stack.Screen name="HostCollaborationRequestDetail" component={HostCollaborationRequestDetailScreen} />
      <Stack.Screen name="ViewUserProfile" component={ViewUserProfileScreen} />
      <Stack.Screen name="HostStructure" component={HostStructureScreen} />
      <Stack.Screen name="HostStructureView" component={HostStructureViewScreen} />
      <Stack.Screen name="EditStructure" component={EditStructureScreen} />
      <Stack.Screen name="NewPropertyOnboarding" component={NewPropertyOnboardingScreen} />
      <Stack.Screen name="MessagesList" component={MessagesListScreen} />
      <Stack.Screen name="NewConversation" component={NewConversationScreen} />
      <Stack.Screen name="Conversation" component={ConversationScreen} />
      <Stack.Screen name="Notifications" component={NotificationsScreen} />
      <Stack.Screen
        name="PostDetail"
        component={PostDetailScreen}
        options={{ gestureEnabled: true, fullScreenGestureEnabled: true }}
      />
      <Stack.Screen name="MyBookings" component={MyBookingsScreen} />
      <Stack.Screen name="HostBookings" component={HostBookingsScreen} />
      <Stack.Screen name="BookingDetail" component={BookingDetailScreen} />
      <Stack.Screen name="JollyDashboard" component={JollyDashboardScreen} />
      <Stack.Screen name="BlockedUsers" component={BlockedUsersScreen} />

      {/* Pannello admin nativo */}
      <Stack.Screen name="AdminHome" component={AdminHomeScreen} />
      <Stack.Screen name="AdminHostPending" component={AdminHostPendingScreen} />
      <Stack.Screen name="AdminJollyPending" component={AdminJollyPendingScreen} />
      <Stack.Screen name="AdminCleanerApprovals" component={AdminCleanerApprovalsScreen} />
      <Stack.Screen name="AdminCreatorVerification" component={AdminCreatorVerificationScreen} />
      <Stack.Screen name="AdminPaymentActivation" component={AdminPaymentActivationScreen} />
      <Stack.Screen name="AdminPropertyMedia" component={AdminPropertyMediaScreen} />
      <Stack.Screen name="AdminPosts" component={AdminPostsScreen} />
      <Stack.Screen name="AdminComments" component={AdminCommentsScreen} />
      <Stack.Screen name="AdminBioLinks" component={AdminBioLinksScreen} />
      <Stack.Screen name="AdminSocialLinkRequests" component={AdminSocialLinkRequestsScreen} />
      <Stack.Screen name="AdminCreatorAnalytics" component={AdminCreatorAnalyticsScreen} />
      <Stack.Screen name="AdminUsers" component={AdminUsersScreen} />
      <Stack.Screen name="AdminUserDetail" component={AdminUserDetailScreen} />
      <Stack.Screen name="AdminApprovedIncomplete" component={AdminApprovedIncompleteScreen} />
      <Stack.Screen name="AdminWaitlist" component={AdminWaitlistScreen} />
      <Stack.Screen name="AdminRoleVisibility" component={AdminRoleVisibilityScreen} />
      <Stack.Screen name="AdminCommissions" component={AdminCommissionsScreen} />
      <Stack.Screen name="AdminSupport" component={AdminSupportScreen} />
      <Stack.Screen name="AdminSupportThread" component={AdminSupportThreadScreen} />
      <Stack.Screen name="AdminHostCreatorMessages" component={AdminHostCreatorMessagesScreen} />
      <Stack.Screen name="AdminInvites" component={AdminInvitesScreen} />
      <Stack.Screen name="AdminCollaborations" component={AdminCollaborationsScreen} />
      <Stack.Screen name="AdminChat" component={AdminChatScreen} />
      <Stack.Screen name="AdminReferrals" component={AdminReferralsScreen} />
      <Stack.Screen name="AdminHostReferralLinks" component={AdminHostReferralLinksScreen} />
      <Stack.Screen name="AdminHostsByReferral" component={AdminHostsByReferralScreen} />
      <Stack.Screen name="AdminBlog" component={AdminBlogScreen} />
      <Stack.Screen name="AdminResendEvents" component={AdminResendEventsScreen} />
      <Stack.Screen name="AdminDebugEmail" component={AdminDebugEmailScreen} />
    </Stack.Navigator>
  );
}
