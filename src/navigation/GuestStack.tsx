/**
 * Guest Stack
 * Flusso per chi apre il link di condivisione struttura senza essere loggato:
 * PropertyGuestView → (back) → Sign Up → VerifyEmail / Sign In / ForgotPassword.
 *
 * Le schermate di autenticazione sono le stesse dell'AuthStack: così chi si registra
 * (o ha già un account) può accedere subito, senza riavviare l'app. Dopo l'accesso
 * RootNavigator sostituisce questo stack con Onboarding/Main (cambia la sessione).
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useRoute, RouteProp } from '@react-navigation/native';

import PropertyGuestViewScreen from '../screens/property/PropertyGuestViewScreen';
import SignInScreen from '../screens/auth/SignInScreen';
import SignUpScreen from '../screens/auth/SignUpScreen';
import ForgotPasswordScreen from '../screens/auth/ForgotPasswordScreen';
import VerifyEmailScreen from '../screens/auth/VerifyEmailScreen';
import type { AuthStackParamList, RootStackParamList } from '../types/navigation';

export type GuestStackParamList = {
  PropertyGuestView: { propertyId: string; requireSignUpOnBack?: boolean };
  SignUp: AuthStackParamList['SignUp'];
  SignIn: AuthStackParamList['SignIn'];
  ForgotPassword: AuthStackParamList['ForgotPassword'];
  VerifyEmail: AuthStackParamList['VerifyEmail'];
};

const Stack = createNativeStackNavigator<GuestStackParamList>();

export function GuestStack() {
  const route = useRoute<RouteProp<RootStackParamList, 'GuestStack'>>();
  const propertyId = route.params?.propertyId ?? '';

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
      }}
      initialRouteName="PropertyGuestView"
    >
      <Stack.Screen
        name="PropertyGuestView"
        component={PropertyGuestViewScreen}
        initialParams={{ propertyId, requireSignUpOnBack: true }}
      />
      <Stack.Screen name="SignUp" component={SignUpScreen} />
      <Stack.Screen name="SignIn" component={SignInScreen} />
      <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <Stack.Screen name="VerifyEmail" component={VerifyEmailScreen} options={{ animation: 'fade' }} />
    </Stack.Navigator>
  );
}
