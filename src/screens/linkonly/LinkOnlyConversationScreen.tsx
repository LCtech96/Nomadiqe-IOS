/**
 * Chat degli utenti "solo link" (P11 PR-2, SPEC §10 n. 5): ConversationScreen dentro LinkOnlyStack,
 * solo con i propri host (host del link con cui si è registrato, proprietari delle strutture
 * prenotate, destinatari delle richieste di prenotazione inviate: linkOnlyShared →
 * loadLinkOnlyHostIds). Con chiunque altro (es. "Scrivi" dal profilo di un altro utente) mostra un
 * avviso con "Indietro": come sul sito, dove LinkOnlyGate tiene questi utenti lontani dai messaggi
 * fuori dalle loro prenotazioni.
 *
 * Se la lista in memoria non contiene il destinatario (es. richiesta appena inviata) si rilegge
 * una volta dal server prima di negare. Senza rete: avviso con "Riprova".
 */

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import ConversationScreen from '../messages/ConversationScreen';
import { useAuth } from '../../contexts/AuthContext';
import { getLinkOnlyPath } from '../../constants/permissions';
import { useRevenueT } from '../../i18n/revenue';
import { theme } from '../../theme';
import { Button } from '../../components/ui';
import type { ProfileScreenProps } from '../../types/navigation';
import { Notice, ScreenHeader, bookingStyles, useBookingPalette } from '../bookings/bookingUi';
import { loadLinkOnlyHostIds, type LinkOnlyAppScreenProps } from './linkOnlyShared';

type AccessState = 'checking' | 'allowed' | 'denied' | 'error';

export function LinkOnlyConversationScreen(props: LinkOnlyAppScreenProps<'Conversation'>) {
  const { navigation, route } = props;
  const { user, profile } = useAuth();
  const t = useRevenueT();
  const p = useBookingPalette();
  const userId = user?.id ?? null;
  const recipientId = route.params.recipientId;
  const linkPath = getLinkOnlyPath(profile);
  const [access, setAccess] = useState<AccessState>('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId || !recipientId || recipientId === userId) {
      setAccess('denied');
      return undefined;
    }
    let cancelled = false;
    setAccess('checking');
    (async () => {
      try {
        let hostIds = await loadLinkOnlyHostIds(userId, linkPath, { force: attempt > 0 });
        if (!hostIds.has(recipientId) && attempt === 0) {
          // Lista in memoria forse vecchia (richiesta appena inviata): una lettura nuova dal server
          hostIds = await loadLinkOnlyHostIds(userId, linkPath, { force: true });
        }
        if (!cancelled) setAccess(hostIds.has(recipientId) ? 'allowed' : 'denied');
      } catch {
        if (!cancelled) setAccess('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, linkPath, recipientId, attempt]);

  if (access === 'allowed') {
    return <ConversationScreen {...(props as unknown as ProfileScreenProps<'Conversation'>)} />;
  }

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('MyBookings');
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={route.params.recipientName || t('onboarding.linkOnlyChatTitle')} onBack={goBack} />
      {access === 'checking' ? (
        <View style={bookingStyles.centered}>
          <ActivityIndicator color={theme.colors.primary.blue} />
          <Text style={[bookingStyles.errorText, { color: p.secondary }]}>{t('onboarding.linkOnlyChatChecking')}</Text>
        </View>
      ) : (
        <View style={bookingStyles.scroll}>
          {access === 'denied' ? (
            <>
              <Text style={[bookingStyles.cardTitle, { color: p.text, marginBottom: theme.spacing.sm }]}>
                {t('onboarding.linkOnlyChatDeniedTitle')}
              </Text>
              <Notice icon="lock-closed-outline" tone="neutral">
                {t('onboarding.linkOnlyChatDeniedBody')}
              </Notice>
              <Button variant="secondary" onPress={() => navigation.navigate('MyBookings')}>
                {t('onboarding.linkOnlyMyBookings')}
              </Button>
              <Button variant="ghost" onPress={goBack} style={{ marginTop: theme.spacing.sm }}>
                {t('onboarding.linkOnlyBack')}
              </Button>
            </>
          ) : (
            <>
              <Notice icon="cloud-offline-outline" tone="error">
                {t('onboarding.linkOnlyChatError')}
              </Notice>
              <Button onPress={() => setAttempt((n) => n + 1)}>{t('onboarding.linkOnlyRetry')}</Button>
              <Button variant="ghost" onPress={goBack} style={{ marginTop: theme.spacing.sm }}>
                {t('onboarding.linkOnlyBack')}
              </Button>
            </>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

export default LinkOnlyConversationScreen;
