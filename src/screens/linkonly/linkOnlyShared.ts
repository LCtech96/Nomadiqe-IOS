/**
 * Stack degli utenti "solo link" (P11 PR-2, SPEC §10 #5 e #46): tipi delle rotte e dati condivisi.
 *
 * LinkOnlyStackParamList (types/navigation.ts) dichiara la base e le schermate del link; qui si
 * aggiungono le rotte che servono al flusso di prenotazione di un ospite arrivato da un link:
 *  - MyBookings / BookingDetail (pagamento, recensione, verifica soggiorno dai link delle notifiche)
 *  - Conversation, solo con i propri host (LinkOnlyConversationScreen)
 *  - ProfilePropertyDetail (alias di PropertyDetail: BookingDetailScreen apre la struttura con
 *    questo nome, come nello stack del Profilo)
 *  - LinkOnlyAccount (Esci, Elimina account, documenti legali)
 * I nomi coincidono con quelli dello stack del Profilo: le schermate condivise (MyBookingsScreen,
 * BookingDetailScreen, ConversationScreen) navigano con gli stessi nomi anche qui.
 *
 * loadLinkOnlyHostIds: con chi può scrivere un utente "solo link" (l'host del link, gli host delle
 * sue prenotazioni e delle richieste inviate). rememberLinkOnlyTarget: LinkOnlyHome salva la
 * destinazione già risolta di un link breve (/r, /j, /c) così non si richiede di nuovo al sito
 * (ogni richiesta conterebbe un altro clic sul link).
 */

import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { LinkOnlyStackParamList } from '../../types/navigation';
import { parseLinkOnlyPath, type LinkOnlyTarget } from '../../services/account.service';
import { BookingsService } from '../../services/bookings.service';
import { ExploreService } from '../../services/explore.service';

/** Azione aperta subito dal dettaglio prenotazione (stessi valori di BookingDetailScreen). */
export type LinkOnlyBookingOpenAction = 'pay' | 'review' | 'stayCheck';

export type LinkOnlyAppStackParamList = LinkOnlyStackParamList & {
  /** Prenotazioni e richieste inviate dall'ospite */
  MyBookings: undefined;
  /** Dettaglio prenotazione; `open` dai link delle notifiche (/bookings/<id>/pay, ?review=1, ?stayCheck=1) */
  BookingDetail: { bookingId: string; open?: LinkOnlyBookingOpenAction };
  /** Chat con un host dell'utente (altrimenti avviso) */
  Conversation: { recipientId: string; recipientName: string };
  /** Alias di PropertyDetail (nome usato da BookingDetailScreen) */
  ProfilePropertyDetail: { propertyId: string };
  /** Account: dati, documenti legali, Esci, Elimina account */
  LinkOnlyAccount: undefined;
};

export type LinkOnlyAppScreenProps<T extends keyof LinkOnlyAppStackParamList> = NativeStackScreenProps<
  LinkOnlyAppStackParamList,
  T
>;

/** Validità della lista degli host in memoria (evita tre richieste a ogni apertura di una chat). */
const HOST_IDS_TTL_MS = 2 * 60 * 1000;

let hostIdsCache: { key: string; at: number; ids: Set<string> } | null = null;

/** Destinazioni dei link brevi già risolte da LinkOnlyHome (per percorso). */
const resolvedTargets = new Map<string, LinkOnlyTarget>();

/** Salva la destinazione risolta di un link "solo link" (chiamata da LinkOnlyHome). */
export function rememberLinkOnlyTarget(path: string, target: LinkOnlyTarget): void {
  resolvedTargets.set(path, target);
  hostIdsCache = null;
}

/** Destinazione già risolta di un link breve (null se non ancora risolta in questo avvio). */
export function getRememberedLinkOnlyTarget(path: string): LinkOnlyTarget | null {
  return resolvedTargets.get(path) ?? null;
}

/** Host collegato al link con cui l'utente si è registrato (struttura → proprietario). */
async function linkHostId(linkPath: string): Promise<string | null> {
  let target: LinkOnlyTarget = parseLinkOnlyPath(linkPath);
  if (target.kind === 'shareLink') target = resolvedTargets.get(linkPath) ?? target;
  switch (target.kind) {
    case 'hostProperties':
      return target.hostId;
    case 'profile':
      return target.userId;
    case 'property': {
      const property = await ExploreService.getPropertyDetail(target.propertyId, null);
      return property?.owner_id ?? null;
    }
    default:
      return null;
  }
}

/**
 * Id degli host con cui l'utente "solo link" può scrivere: host del link, proprietari delle
 * strutture prenotate e destinatari delle richieste di prenotazione inviate.
 * Lancia solo se tutte e tre le letture falliscono (rete assente): la schermata mostra "Riprova".
 */
export async function loadLinkOnlyHostIds(
  userId: string,
  linkPath: string | null,
  options: { force?: boolean } = {}
): Promise<Set<string>> {
  const key = `${userId}|${linkPath ?? ''}`;
  const now = Date.now();
  if (!options.force && hostIdsCache && hostIdsCache.key === key && now - hostIdsCache.at < HOST_IDS_TTL_MS) {
    return new Set(hostIdsCache.ids);
  }

  const [link, bookings, requests] = await Promise.allSettled([
    linkPath ? linkHostId(linkPath) : Promise.resolve(null),
    BookingsService.getMyBookings(userId),
    BookingsService.getMySentRequests(userId),
  ]);

  if (link.status === 'rejected' && bookings.status === 'rejected' && requests.status === 'rejected') {
    throw bookings.reason instanceof Error ? bookings.reason : new Error('host_ids_unavailable');
  }

  const ids = new Set<string>();
  if (link.status === 'fulfilled' && link.value) ids.add(link.value);
  if (bookings.status === 'fulfilled') {
    for (const booking of bookings.value) {
      const ownerId = booking.property?.owner_id;
      if (ownerId) ids.add(ownerId);
    }
  }
  if (requests.status === 'fulfilled') {
    for (const request of requests.value) {
      if (request.receiver_id) ids.add(request.receiver_id);
    }
  }
  ids.delete(userId);

  hostIdsCache = { key, at: now, ids };
  return new Set(ids);
}

/** Dimentica la lista degli host (es. dopo una nuova richiesta di prenotazione o all'uscita). */
export function clearLinkOnlyHostIds(): void {
  hostIdsCache = null;
}
