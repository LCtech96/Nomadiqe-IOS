/**
 * Auth Stack Navigation
 * Stack per autenticazione, con gli stessi flussi del sito:
 *  - SignIn: email + password (supabase.auth.signInWithPassword)
 *  - SignUp: waitlist / register-approved (la password si crea sul sito dal link email)
 *  - VerifyEmail: istruzioni per creare la password sul sito, poi accesso nell'app
 *  - ForgotPassword: codice OTP a 6 cifre + nuova password (nessun deep link)
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AuthStackParamList } from '../types/navigation';

import SignInScreen from '../screens/auth/SignInScreen';
import SignUpScreen from '../screens/auth/SignUpScreen';
import ForgotPasswordScreen from '../screens/auth/ForgotPasswordScreen';
import VerifyEmailScreen from '../screens/auth/VerifyEmailScreen';

const Stack = createNativeStackNavigator<AuthStackParamList>();

export function AuthStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: 'transparent' },
      }}
    >
      <Stack.Screen name="SignIn" component={SignInScreen} />
      <Stack.Screen name="SignUp" component={SignUpScreen} />
      <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <Stack.Screen 
        name="VerifyEmail" 
        component={VerifyEmailScreen}
        options={{ animation: 'fade' }}
      />
    </Stack.Navigator>
  );
}
