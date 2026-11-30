/**
 * Main Tabs Navigation
 * Bottom tab bar con Home, Explore, Create, KOL&BED, Profile
 *
 * Gating (stesse regole del sito, vedi constants/permissions.ts → AuthContext.permissions):
 *   home → HomeTab · explore → ExploreTab · createPost → Create (FAB +) · kolBed → KOLBEDTab.
 * Profilo è sempre presente (è anche il tab di ripiego di getInitialMainTab), quindi ogni
 * ruolo ha almeno un tab: es. traveler → Home, Explore, Profilo; jolly in attesa → solo Profilo.
 */

import React from 'react';
import { Platform } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { MainTabParamList } from '../types/navigation';
import { theme } from '../theme';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import * as Haptics from 'expo-haptics';

// Import stacks
import { HomeStack } from './HomeStack';
import { ExploreStack } from './ExploreStack';
import { ProfileStack } from './ProfileStack';

import KOLBEDScreen from '../screens/kolbed/KOLBEDScreen';

import { View } from 'react-native';

const CreatePlaceholderScreen = () => <View style={{ flex: 1 }} />;

const Tab = createBottomTabNavigator<MainTabParamList>();

export function MainTabs() {
  const { isDark } = useTheme();
  const { permissions } = useAuth();

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarIcon: ({ focused, color, size }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home';

          if (route.name === 'HomeTab') {
            iconName = focused ? 'home' : 'home-outline';
          } else if (route.name === 'ExploreTab') {
            iconName = focused ? 'map' : 'map-outline';
          } else if (route.name === 'Create') {
            iconName = 'add-circle';
          } else if (route.name === 'KOLBEDTab') {
            iconName = focused ? 'people' : 'people-outline';
          } else if (route.name === 'ProfileTab') {
            iconName = focused ? 'person' : 'person-outline';
          }

          return <Ionicons name={iconName} size={size} color={color} />;
        },
        tabBarActiveTintColor: theme.colors.primary.blue,
        tabBarInactiveTintColor: isDark
          ? theme.colors.dark.tertiaryLabel
          : theme.colors.light.tertiaryLabel,
        tabBarStyle: {
          backgroundColor: isDark
            ? theme.colors.dark.secondaryBackground
            : theme.colors.light.background,
          borderTopColor: isDark
            ? theme.colors.dark.separator
            : theme.colors.light.separator,
          borderTopWidth: 0.5,
          height: Platform.OS === 'ios' ? 88 : 60,
          paddingBottom: Platform.OS === 'ios' ? 28 : 8,
          paddingTop: 8,
        },
        tabBarLabelStyle: {
          ...theme.typography.caption2,
          fontWeight: '500',
        },
      })}
      screenListeners={{
        tabPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        },
      }}
    >
      {permissions.home && (
        <Tab.Screen
          name="HomeTab"
          component={HomeStack}
          options={{ tabBarLabel: 'Home' }}
        />
      )}
      {permissions.explore && (
        <Tab.Screen
          name="ExploreTab"
          component={ExploreStack}
          options={{ tabBarLabel: 'Explore' }}
        />
      )}
      {permissions.createPost && (
        <Tab.Screen
          name="Create"
          component={CreatePlaceholderScreen}
          options={{
            tabBarLabel: '',
            tabBarIconStyle: { marginTop: -8 },
          }}
          listeners={({ navigation }) => ({
            tabPress: (e) => {
              e.preventDefault();
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              (navigation.getParent() as { navigate: (name: string) => void } | undefined)
                ?.navigate('CreatePost');
            },
          })}
        />
      )}
      {permissions.kolBed && (
        <Tab.Screen
          name="KOLBEDTab"
          component={KOLBEDScreen}
          options={{ tabBarLabel: 'KOL&BED' }}
        />
      )}
      {/* Sempre presente: tab di ripiego per ogni ruolo */}
      <Tab.Screen
        name="ProfileTab"
        component={ProfileStack}
        options={{ tabBarLabel: 'Profile' }}
      />
    </Tab.Navigator>
  );
}
