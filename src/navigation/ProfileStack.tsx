/**
 * Profile Stack Navigation
 * Stack per profilo, settings, dashboard
 *
 * Fase 1 (backend di produzione): NON sono registrate, e quindi non raggiungibili,
 * le schermate costruite su tabelle che in produzione non esistono o solo admin.
 * I file restano nel repo per il porting futuro (tipi in DisabledProfileStackParamList):
 *  - AdminScreen, AdminSupportTicketScreen → solo admin; la moderazione si fa dal pannello admin del sito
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
    </Stack.Navigator>
  );
}
