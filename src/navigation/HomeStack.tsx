/**
 * Home Stack Navigation
 * Stack per feed, post detail, commenti, profili pubblici e conversazione ("Scrivi").
 *
 * ViewUserProfileScreen e ConversationScreen sono tipizzate sul ProfileStack: qui ricevono
 * gli stessi parametri (userId / recipientId, recipientName) e navigano con helper che
 * controllano le schermate presenti nello stack corrente (openUserProfile, openConversation,
 * openPostDetail in ViewUserProfileScreen).
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { HomeScreenProps, HomeStackParamList, ProfileScreenProps } from '../types/navigation';

import HomeFeedScreen from '../screens/home/HomeFeedScreen';
import CommentsScreen from '../screens/home/CommentsScreen';
import PostDetailScreen from '../screens/home/PostDetailScreen';
import ViewUserProfileScreen from '../screens/profile/ViewUserProfileScreen';
import ConversationScreen from '../screens/messages/ConversationScreen';
import { renderRevenueRoutes } from './revenueRoutes';

const Stack = createNativeStackNavigator<HomeStackParamList>();

/** Profilo pubblico dell'autore di un post / commento, senza cambiare tab. */
function UserProfileScreen(props: HomeScreenProps<'UserProfile'>) {
  return <ViewUserProfileScreen {...(props as unknown as ProfileScreenProps<'ViewUserProfile'>)} />;
}

/** Conversazione aperta da "Scrivi" sul profilo pubblico, senza cambiare tab. */
function HomeConversationScreen(props: HomeScreenProps<'Conversation'>) {
  return <ConversationScreen {...(props as unknown as ProfileScreenProps<'Conversation'>)} />;
}

export function HomeStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="HomeFeed" component={HomeFeedScreen} />
      <Stack.Screen
        name="PostDetail"
        component={PostDetailScreen}
        options={{ gestureEnabled: true, fullScreenGestureEnabled: true }}
      />
      <Stack.Screen name="Comments" component={CommentsScreen} />
      <Stack.Screen name="UserProfile" component={UserProfileScreen} />
      <Stack.Screen name="Conversation" component={HomeConversationScreen} />
      {renderRevenueRoutes(Stack, 'Home')}
    </Stack.Navigator>
  );
}
