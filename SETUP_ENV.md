# Setup variabili ambiente – backend dell'app

L'app usa **lo stesso backend del sito**:

- progetto Supabase di produzione `umodgqcplvwmhfagihhu` (login, letture consentite dalle regole RLS);
- API del sito su `https://www.nomadiqe.com/api/...` (profilo, onboarding, follow, upload, ecc.),
  chiamate con `Authorization: Bearer <access_token Supabase>` (vedi `src/services/api.ts`).

## Default: produzione, nessun `.env` necessario

Senza file `.env` l'app usa già questi valori **pubblici** (definiti in `src/constants/config.ts`
e nei profili di build di `eas.json`):

```
EXPO_PUBLIC_SUPABASE_URL=https://umodgqcplvwmhfagihhu.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_0q5HOrw3IY5tFxulm9n_PA_ZWhflwm1
EXPO_PUBLIC_API_BASE_URL=https://www.nomadiqe.com
```

- La chiave `sb_publishable_...` è pubblica per design (le protezioni sono RLS e grant sul database).
- Non c'è più il ripiego silenzioso su `placeholder.supabase.co`: se le variabili mancano si usa la produzione.

## Puntare a staging o a un ambiente locale

1. Copia `.env.example` in `.env` nella root di `nomadiqe-ios` (`.env` è in `.gitignore`).
2. Decommenta e imposta **tutte e tre** le variabili `EXPO_PUBLIC_*` dello stesso ambiente:
   il token emesso dal progetto Supabase deve essere riconosciuto dalle API indicate in
   `EXPO_PUBLIC_API_BASE_URL`, altrimenti le API rispondono 401 e l'app mostra
   "Impossibile caricare il profilo".
3. Riavvia Metro pulendo la cache (le variabili `EXPO_PUBLIC_*` vengono incorporate nel bundle):

```powershell
pnpm start --clear
```

Note:
- Le anteprime Vercel protette (Vercel Authentication) non sono raggiungibili dall'app: usa un
  ambiente senza protezione o il sito di produzione.
- Per le build EAS i valori arrivano dal blocco `env` del profilo in `eas.json`
  (development, preview, production). Per una build di staging aggiungi un profilo con i suoi valori.

## Cosa tenere segreto (mai nel repo / nell'app)

- `postgresql://postgres....` (connection string)
- `sb_secret_*` e la service role key
- Qualsiasi chiave lunga (es. encryption key)
- Password del database

Usali solo nel backend (Vercel), in EAS Secrets o nella dashboard Supabase, mai nel codice o in un file committato.

## Dopo aver cambiato `.env`

Riavvia il server con `pnpm start --clear`, poi connetti da iPhone con Expo Go (Scan QR code dall'app Expo Go).
