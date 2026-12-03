/**
 * Flag pubblici di runtime (GET /api/app-config) per i componenti.
 *
 *   const { config, loading } = useAppConfig();
 *   if (config.iapEnabled) { ... }
 *
 * Mostra subito il valore in cache (o i default sicuri di services/appConfig.service.ts),
 * poi si aggiorna quando arriva la risposta del sito. Non lancia mai.
 */

import { useCallback, useEffect, useState } from 'react';

import {
  getAppConfig,
  getCachedAppConfig,
  hasServerAppConfig,
  subscribeAppConfig,
  type AppConfig,
} from '../services/appConfig.service';

export interface UseAppConfigResult {
  config: AppConfig;
  /** true finché non c'è ancora un valore dal sito e la prima richiesta è in corso. */
  loading: boolean;
  /** true se config viene dal sito (false = default di sicurezza). */
  fromServer: boolean;
  /** Rilegge la configurazione ignorando la cache. */
  refresh: () => Promise<void>;
}

export function useAppConfig(): UseAppConfigResult {
  const [config, setConfig] = useState<AppConfig>(() => getCachedAppConfig());
  const [fromServer, setFromServer] = useState<boolean>(() => hasServerAppConfig());
  const [loading, setLoading] = useState<boolean>(() => !hasServerAppConfig());

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeAppConfig((next) => {
      if (!active) return;
      setConfig(next);
      setFromServer(true);
    });
    getAppConfig()
      .then((next) => {
        if (!active) return;
        setConfig(next);
        setFromServer(hasServerAppConfig());
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const refresh = useCallback(async () => {
    const next = await getAppConfig({ force: true });
    setConfig(next);
    setFromServer(hasServerAppConfig());
  }, []);

  return { config, loading, fromServer, refresh };
}

export default useAppConfig;
