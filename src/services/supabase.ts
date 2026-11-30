/**
 * Supabase Client
 * Configurato con AsyncStorage per la persistenza della sessione.
 * Usa fetch con retry per resilienza a errori di rete transienti su mobile.
 *
 * Punta allo stesso progetto Supabase del sito (produzione di default, vedi
 * constants/config.ts). Usare il client SOLO per letture/scritture consentite
 * dai grant/RLS di produzione; dati sensibili e scritture privilegiate passano
 * dalle API del sito (services/api.ts).
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { config } from '../constants/config';

const supabaseUrl = config.supabase.url;
const supabaseAnonKey = config.supabase.anonKey;

/** Sempre true: in assenza di env si usano i valori pubblici di produzione (niente placeholder). */
export const isSupabaseConfigured = !!(supabaseUrl && supabaseAnonKey);

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1000;

const fetchWithRetry: typeof fetch = async (input, init) => {
  // Ritenta solo letture (GET/HEAD) e rinnovo del token: un POST/PATCH/DELETE arrivato al
  // server ma con risposta persa creerebbe duplicati (post, commenti).
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const retryable = method === 'GET' || method === 'HEAD' || url.includes('/auth/v1/token');
  const maxAttempts = retryable ? MAX_RETRIES : 1;
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await fetch(input, init);
      return res;
    } catch (err) {
      lastError = err;
      // Richiesta annullata dal chiamante: non ritentare
      if (init?.signal?.aborted) break;
      if (attempt < maxAttempts - 1) {
        await new Promise<void>((resolve) => setTimeout(() => resolve(), RETRY_DELAY_MS * (attempt + 1)));
      }
    }
  }
  throw lastError;
};

export const supabase: SupabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
  global: {
    fetch: fetchWithRetry,
  },
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export default supabase;
