/**
 * Logout robusto condiviso (SPEC §10 n. 44): RootNavigator (errore profilo, accesso "solo link"),
 * menu di uscita dell'onboarding (OnboardingExitMenu) e Profilo.
 *
 * Prova il logout normale (AuthContext.signOut → supabase.auth.signOut, che prima cancella il
 * token push: vedi installSignOutHook in services/push.service.ts). Se fallisce (rete, token già
 * revocato) cancella comunque la sessione locale con scope 'local': onAuthStateChange emette
 * SIGNED_OUT e RootNavigator torna alle schermate di accesso. Non lancia mai.
 */

import { supabase } from '../services/supabase';

export async function safeSignOut(signOut?: () => Promise<void>): Promise<void> {
  try {
    if (signOut) {
      await signOut();
    } else {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
  } catch (_) {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch (__) {
      // ignore: la sessione locale viene comunque scartata al prossimo avvio se non valida
    }
  }
}

export default safeSignOut;
