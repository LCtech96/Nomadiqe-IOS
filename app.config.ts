/**
 * Configurazione dinamica di Expo: avvolge app.json (che resta la fonte e non va modificato)
 * e cambia SOLO il runtimeVersion in base al profilo di build EAS (SPEC §8.3, §11 P0).
 *
 *  - Nessun profilo (expo start, Expo Go, `eas update` di oggi): runtimeVersion invariato rispetto
 *    ad app.json ({ policy: 'sdkVersion' } → "exposdk:58.0.0"), quindi gli aggiornamenti OTA già
 *    pubblicati e quelli futuri per Expo Go continuano a funzionare.
 *  - Profilo `development`: come sopra (versione dell'SDK).
 *  - Profili `preview` e `production`: { policy: 'fingerprint' }. Un modulo nativo nuovo (es.
 *    expo-iap) cambia l'impronta, così un aggiornamento OTA non raggiunge mai un binario che non
 *    contiene quel modulo.
 *
 * Il profilo arriva da EAS_BUILD_PROFILE (impostata da EAS Build). Per pubblicare un aggiornamento
 * OTA destinato alle build preview/production, il profilo va indicato esplicitamente, ad esempio:
 *   EAS_BUILD_PROFILE=production eas update --channel production
 * (oppure NOMADIQE_RUNTIME_PROFILE=production, equivalente).
 */

import type { ConfigContext, ExpoConfig } from 'expo/config';

/** Profili EAS che usano il runtime basato sull'impronta del codice nativo. */
const FINGERPRINT_PROFILES: readonly string[] = ['preview', 'production'];

function buildProfile(): string | undefined {
  const raw = (process.env.EAS_BUILD_PROFILE || process.env.NOMADIQE_RUNTIME_PROFILE || '').trim();
  return raw || undefined;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const profile = buildProfile();
  const useFingerprint = profile !== undefined && FINGERPRINT_PROFILES.includes(profile);

  return {
    ...config,
    // name e slug arrivano da app.json; i fallback servono solo al tipo ExpoConfig
    name: config.name ?? 'Nomadiqe',
    slug: config.slug ?? 'nomadiqe-ios',
    ...(useFingerprint ? { runtimeVersion: { policy: 'fingerprint' as const } } : {}),
  };
};
