/**
 * Follower e lingue del creator (ProfileStack 'AccountCreatorSocialEdit').
 * Versione nativa di /onboarding?edit_step=social del sito (card "Aggiorna follower e lingue").
 *
 * Regole uguali al passo 3 di CreatorOnboardingScreen (e al sito, handleSocialSubmit):
 *  - serve almeno Instagram o TikTok;
 *  - per ogni social compilato il numero di follower è obbligatorio (intero 0..2.000.000.000);
 *  - lingue parlate: almeno 1, massimo 8, in ordine di tocco (la prima è la madrelingua).
 *
 * Caricamento e salvataggio: AccountService.getCreatorSocialProfile / saveCreatorSocialProfile
 * (GET/POST /api/onboarding/creator/state, Bearer accettato dal sito). Il server SOSTITUISCE gli
 * account social: le piattaforme salvate dal sito che l'app non mostra (es. Reddit) vengono
 * rimandate invariate (senza follower_count il server conserva quelli salvati).
 * Follower a 0 = valore di default delle righe storiche: il campo resta vuoto da compilare (come il sito).
 * Gli screenshot delle analitiche e il portfolio non vengono toccati (il server aggiorna solo i campi inviati).
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePreventRemove } from '@react-navigation/native';

import { Button, Input } from '../../../components/ui';
import { useI18n } from '../../../contexts/I18nContext';
import { theme } from '../../../theme';
import { isApiError } from '../../../services/api';
import {
  AccountService,
  type CreatorSocialAccount,
  type CreatorSocialAccountInput,
} from '../../../services/account.service';
import { SOCIAL_PLATFORMS, type SocialPlatform } from '../../../constants/creator';
import {
  MAX_SPOKEN_LANGUAGES,
  SPOKEN_LANGUAGE_CODES,
  getSpokenLanguageFlag,
  getSpokenLanguageName,
} from '../../../constants/spokenLanguages';
import { formatGroupedInteger } from '../../../utils/formatters';
import type { ProfileScreenProps } from '../../../types/navigation';
import { EmptyState, Notice, ScreenHeader, bookingStyles, useBookingPalette } from '../../bookings/bookingUi';

const TEXTS = {
  title: 'Follower e lingue',
  intro:
    'Tieni aggiornati i follower dei tuoi social e le lingue che parli: gli host li vedono nella tua card KOL&BED.',
  loading: 'Caricamento…',
  loadError: 'Impossibile caricare i tuoi dati.',
  retry: 'Riprova',
  socialSection: 'Social',
  socialRequired: 'Inserisci almeno Instagram o TikTok.',
  followersLabel: 'Numero di follower',
  followersRequired: 'Indica il numero di follower.',
  followersInvalid: 'Numero non valido (massimo 2.000.000.000).',
  extraAccountsTitle: 'Altri profili salvati',
  extraAccountsHint: 'Restano invariati.',
  languagesSection: 'Lingue che parli *',
  languagesHint: `Tocca le lingue in ordine: la prima è la tua madrelingua (max ${MAX_SPOKEN_LANGUAGES}).`,
  languagesMax: `Hai scelto il massimo di ${MAX_SPOKEN_LANGUAGES} lingue: togline una per sceglierne un'altra.`,
  motherTongue: ' (madrelingua)',
  missingPrefix: 'Per salvare:',
  missingSocial: 'aggiungi Instagram o TikTok',
  missingFollowers: (names: string) => `indica i follower di ${names}`,
  missingLanguages: 'scegli almeno una lingua',
  save: 'Salva',
  savedTitle: 'Salvato',
  savedMessage: 'Follower e lingue aggiornati: la tua card KOL&BED mostra i nuovi dati.',
  languagesNotSavedTitle: 'Follower salvati',
  languagesNotSavedMessage: 'Le lingue non sono state salvate: riprova più tardi.',
  saveErrorTitle: 'Salvataggio non riuscito',
  saveErrorFallback: 'Controlla la connessione e riprova.',
  discardTitle: 'Annullare le modifiche?',
  discardMessage: 'Le modifiche non salvate andranno perse.',
  keepEditing: 'Continua a modificare',
  discard: 'Annulla modifiche',
  reloadTitle: 'Ricaricare i dati?',
  reloadMessage: 'Le modifiche non salvate andranno perse.',
  reload: 'Ricarica',
  cancel: 'Annulla',
  ok: 'OK',
} as const;

const MAX_FOLLOWERS = 2_000_000_000;

/** Follower digitati → intero valido (0..2 miliardi) oppure null (come CreatorOnboardingScreen). */
function parseFollowers(value: string | undefined): number | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n >= 0 && n <= MAX_FOLLOWERS ? n : null;
}

const KNOWN_PLATFORMS = new Set<string>(SOCIAL_PLATFORMS.map((p) => p.key));

type UsernameMap = Record<SocialPlatform, string>;

function emptyUsernames(): UsernameMap {
  const out = {} as UsernameMap;
  for (const { key } of SOCIAL_PLATFORMS) out[key] = '';
  return out;
}

/** Fotografia del form per capire se ci sono modifiche non salvate. */
function snapshotOf(usernames: UsernameMap, followers: Record<string, string>, languages: string[]): string {
  const social = SOCIAL_PLATFORMS.map(({ key }) => {
    const username = usernames[key].trim();
    return [key, username, username ? String(followers[key] ?? '').replace(/\D/g, '') : ''];
  });
  return JSON.stringify({ social, languages });
}

function platformLabel(platform: string): string {
  if (!platform) return '';
  return platform.charAt(0).toUpperCase() + platform.slice(1);
}

export default function CreatorSocialEditScreen({ navigation }: ProfileScreenProps<'AccountCreatorSocialEdit'>) {
  const { t, locale } = useI18n();
  const p = useBookingPalette();

  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [usernames, setUsernames] = useState<UsernameMap>(emptyUsernames);
  /** Follower per social (solo cifre, come digitate) */
  const [followers, setFollowers] = useState<Record<string, string>>({});
  /** Lingue in ordine di scelta: la prima è la madrelingua */
  const [languages, setLanguages] = useState<string[]>([]);
  /** Account salvati su piattaforme che l'app non mostra: si rimandano invariati */
  const [extraAccounts, setExtraAccounts] = useState<CreatorSocialAccount[]>([]);
  /** Fotografia dell'ultimo stato caricato/salvato */
  const [initialSnapshot, setInitialSnapshot] = useState<string>('');

  const load = useCallback(async (mode: 'initial' | 'refresh') => {
    if (mode === 'initial') setStatus('loading');
    else setRefreshing(true);
    try {
      const data = await AccountService.getCreatorSocialProfile();
      const nextUsernames = emptyUsernames();
      const nextFollowers: Record<string, string> = {};
      const extras: CreatorSocialAccount[] = [];
      for (const account of data.accounts) {
        if (KNOWN_PLATFORMS.has(account.platform)) {
          const key = account.platform as SocialPlatform;
          nextUsernames[key] = account.username;
          // 0 = default delle righe storiche (mai inserito): campo vuoto da compilare, come il sito
          if (account.follower_count != null && account.follower_count > 0) {
            nextFollowers[key] = String(Math.min(account.follower_count, MAX_FOLLOWERS));
          }
        } else {
          extras.push(account);
        }
      }
      setUsernames(nextUsernames);
      setFollowers(nextFollowers);
      setLanguages(data.languages);
      setExtraAccounts(extras);
      setInitialSnapshot(snapshotOf(nextUsernames, nextFollowers, data.languages));
      setLoadError(null);
      setStatus('ready');
    } catch (err) {
      const message = isApiError(err) || err instanceof Error ? err.message : null;
      if (mode === 'initial') {
        setLoadError(message);
        setStatus('error');
      } else {
        Alert.alert(TEXTS.loadError, message || TEXTS.saveErrorFallback);
      }
    } finally {
      if (mode === 'refresh') setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load('initial');
  }, [load]);

  // ── Validazione (passo 3 dell'onboarding creator) ─────────────────────────
  const filledPlatforms = useMemo(
    () => SOCIAL_PLATFORMS.filter(({ key }) => usernames[key].trim().length > 0),
    [usernames]
  );
  const hasRequiredSocial = usernames.instagram.trim().length > 0 || usernames.tiktok.trim().length > 0;
  const platformsMissingFollowers = filledPlatforms.filter(({ key }) => parseFollowers(followers[key]) == null);
  const languagesOk = languages.length > 0 && languages.length <= MAX_SPOKEN_LANGUAGES;
  const isValid = hasRequiredSocial && platformsMissingFollowers.length === 0 && languagesOk;

  const currentSnapshot = snapshotOf(usernames, followers, languages);
  const dirty = status === 'ready' && currentSnapshot !== initialSnapshot;

  const missingParts: string[] = [];
  if (!hasRequiredSocial) missingParts.push(TEXTS.missingSocial);
  if (platformsMissingFollowers.length > 0) {
    missingParts.push(TEXTS.missingFollowers(platformsMissingFollowers.map(({ labelKey }) => t(labelKey)).join(', ')));
  }
  if (!languagesOk) missingParts.push(TEXTS.missingLanguages);

  // Modifiche non salvate: conferma prima di uscire (freccia, gesto indietro)
  usePreventRemove(dirty && !saving, ({ data }) => {
    Alert.alert(TEXTS.discardTitle, TEXTS.discardMessage, [
      { text: TEXTS.keepEditing, style: 'cancel' },
      { text: TEXTS.discard, style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  const onRefresh = () => {
    if (saving) return;
    if (!dirty) {
      load('refresh');
      return;
    }
    Alert.alert(TEXTS.reloadTitle, TEXTS.reloadMessage, [
      { text: TEXTS.cancel, style: 'cancel' },
      { text: TEXTS.reload, style: 'destructive', onPress: () => load('refresh') },
    ]);
  };

  const setUsername = (key: SocialPlatform, value: string) => {
    setUsernames((prev) => ({ ...prev, [key]: value }));
  };

  const toggleLanguage = (code: string) => {
    setLanguages((prev) =>
      prev.includes(code)
        ? prev.filter((c) => c !== code)
        : prev.length >= MAX_SPOKEN_LANGUAGES
          ? prev
          : [...prev, code]
    );
  };

  const handleSave = async () => {
    if (!isValid || saving) return;
    const accounts: CreatorSocialAccountInput[] = [
      ...filledPlatforms.map(({ key }) => {
        const count = parseFollowers(followers[key]);
        return {
          platform: key,
          username: usernames[key].trim(),
          ...(count != null ? { follower_count: count } : {}),
        };
      }),
      // Piattaforme non gestite dall'app: invariate (senza follower_count il server conserva il valore)
      ...extraAccounts.map((a) => ({ platform: a.platform, username: a.username })),
    ];
    setSaving(true);
    try {
      const result = await AccountService.saveCreatorSocialProfile({ accounts, languages });
      // Stato salvato: niente conferma di uscita
      setInitialSnapshot(snapshotOf(usernames, followers, languages));
      setSaving(false);
      if (result.contentLanguagesSaved === false) {
        Alert.alert(TEXTS.languagesNotSavedTitle, TEXTS.languagesNotSavedMessage, [
          { text: TEXTS.ok, onPress: () => navigation.goBack() },
        ]);
      } else {
        Alert.alert(TEXTS.savedTitle, TEXTS.savedMessage, [{ text: TEXTS.ok, onPress: () => navigation.goBack() }]);
      }
    } catch (err) {
      setSaving(false);
      const message = isApiError(err) || err instanceof Error ? err.message : '';
      Alert.alert(TEXTS.saveErrorTitle, message || TEXTS.saveErrorFallback);
    }
  };

  // Lingue da mostrare: elenco del sito + eventuali codici salvati fuori elenco (per poterli togliere)
  const languageChoices = useMemo(() => {
    const base: string[] = [...SPOKEN_LANGUAGE_CODES];
    for (const code of languages) if (!base.includes(code)) base.push(code);
    return base;
  }, [languages]);

  const cardBg = p.card;

  if (status === 'loading') {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} />
        <View style={bookingStyles.centered}>
          <ActivityIndicator color={theme.colors.primary.blue} />
          <Text style={[styles.loadingText, { color: p.secondary }]}>{TEXTS.loading}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (status === 'error') {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} />
        <View style={bookingStyles.centered}>
          <EmptyState icon="cloud-offline-outline" text={TEXTS.loadError} hint={loadError ?? undefined} />
          <Button onPress={() => load('initial')} style={styles.retryButton}>
            {TEXTS.retry}
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={TEXTS.title} onBack={() => navigation.goBack()} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 60 : 0}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.primary.blue} />
          }
        >
          <Text style={[styles.intro, { color: p.secondary }]}>{TEXTS.intro}</Text>

          {/* Social + follower */}
          <Text style={[styles.sectionTitle, { color: p.text }]}>{TEXTS.socialSection}</Text>
          <Text style={[styles.hint, { color: hasRequiredSocial ? p.secondary : theme.colors.error }]}>
            {TEXTS.socialRequired}
          </Text>
          {SOCIAL_PLATFORMS.map(({ key, labelKey, placeholder }) => {
            const label = t(labelKey);
            const filled = usernames[key].trim().length > 0;
            const raw = followers[key] ?? '';
            const count = parseFollowers(raw);
            const followersError = filled
              ? !raw
                ? TEXTS.followersRequired
                : count == null
                  ? TEXTS.followersInvalid
                  : undefined
              : undefined;
            return (
              <View key={key}>
                <Input
                  label={label}
                  placeholder={placeholder}
                  value={usernames[key]}
                  onChangeText={(v) => setUsername(key, v)}
                  containerStyle={styles.inputRow}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  editable={!saving}
                />
                {filled ? (
                  <Input
                    label={`${TEXTS.followersLabel} · ${label} *`}
                    placeholder="12.500"
                    value={count != null ? formatGroupedInteger(count, locale) : raw}
                    onChangeText={(v) => setFollowers((prev) => ({ ...prev, [key]: v.replace(/\D/g, '') }))}
                    containerStyle={styles.inputRow}
                    keyboardType="number-pad"
                    maxLength={13}
                    editable={!saving}
                    error={followersError}
                  />
                ) : null}
              </View>
            );
          })}

          {extraAccounts.length > 0 ? (
            <View style={[styles.extraBox, { backgroundColor: cardBg }]}>
              <Text style={[styles.extraTitle, { color: p.text }]}>{TEXTS.extraAccountsTitle}</Text>
              {extraAccounts.map((a) => (
                <Text key={a.platform} style={[styles.extraLine, { color: p.secondary }]} numberOfLines={1}>
                  {platformLabel(a.platform)}: {a.username}
                </Text>
              ))}
              <Text style={[styles.extraLine, { color: p.secondary }]}>{TEXTS.extraAccountsHint}</Text>
            </View>
          ) : null}

          {/* Lingue parlate: la prima è la madrelingua */}
          <Text style={[styles.sectionTitle, styles.languagesTitle, { color: p.text }]}>{TEXTS.languagesSection}</Text>
          <Text style={[styles.hint, { color: languagesOk ? p.secondary : theme.colors.error }]}>
            {TEXTS.languagesHint}
          </Text>
          {languages.length > 0 ? (
            <Text style={[styles.hint, { color: p.text }]}>
              {languages
                .map(
                  (c, i) =>
                    `${getSpokenLanguageFlag(c)} ${getSpokenLanguageName(c, locale)}${i === 0 ? TEXTS.motherTongue : ''}`
                )
                .join(' · ')}
            </Text>
          ) : null}
          {languages.length >= MAX_SPOKEN_LANGUAGES ? (
            <Text style={[styles.hint, { color: p.secondary }]}>{TEXTS.languagesMax}</Text>
          ) : null}
          <View style={styles.languageChips}>
            {languageChoices.map((code) => {
              const index = languages.indexOf(code);
              const selected = index >= 0;
              const disabled = saving || (!selected && languages.length >= MAX_SPOKEN_LANGUAGES);
              return (
                <TouchableOpacity
                  key={code}
                  onPress={() => toggleLanguage(code)}
                  activeOpacity={0.8}
                  disabled={disabled}
                  style={[
                    styles.languageChip,
                    { backgroundColor: selected ? theme.colors.primary.blue : cardBg },
                    disabled && !selected ? styles.languageChipDisabled : undefined,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled }}
                >
                  <Text style={[styles.languageChipText, { color: selected ? '#fff' : p.text }]}>
                    {selected ? `${index + 1}. ` : ''}
                    {getSpokenLanguageFlag(code)} {getSpokenLanguageName(code, locale)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: p.border }]}>
          {!isValid ? (
            <Notice icon="alert-circle-outline" tone="warning">
              {`${TEXTS.missingPrefix} ${missingParts.join('; ')}.`}
            </Notice>
          ) : null}
          <Button
            onPress={handleSave}
            loading={saving}
            disabled={!isValid || saving || !dirty}
            size="lg"
            style={styles.button}
          >
            {TEXTS.save}
          </Button>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: theme.spacing['3xl'],
  },
  loadingText: { ...theme.typography.footnote, marginTop: theme.spacing.md },
  retryButton: { marginTop: theme.spacing.md, alignSelf: 'stretch' },
  intro: { ...theme.typography.subheadline, marginBottom: theme.spacing.lg },
  sectionTitle: { ...theme.typography.title3, fontWeight: '700', marginBottom: theme.spacing.xs },
  languagesTitle: { marginTop: theme.spacing.lg },
  hint: { ...theme.typography.footnote, marginBottom: theme.spacing.sm },
  inputRow: { marginBottom: theme.spacing.md },
  extraBox: {
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
    gap: 2,
  },
  extraTitle: { ...theme.typography.subheadline, fontWeight: '600', marginBottom: theme.spacing.xs },
  extraLine: { ...theme.typography.footnote },
  languageChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
    marginBottom: 16,
  },
  languageChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
  },
  languageChipDisabled: { opacity: 0.45 },
  languageChipText: {
    fontSize: 14,
    fontWeight: '500',
  },
  footer: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  button: { width: '100%' },
});
