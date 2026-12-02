/**
 * Testi (italiano) delle schermate native delle collaborazioni.
 * Copiati dalla lingua "it" del sito (lib/i18n/translations.ts: collab.step.*, collab.status.*,
 * collab.action.*, collab.wizard.*, collab.g.* e jolly.bookingDetail.*), più quelli nuovi
 * dell'app (controproposta, cronologia). Oggetto locale: niente modifiche a constants/translations.ts.
 */

import type { CollabEvent } from '../../services/collaboration.service';

export const COLLAB_STEP_LABELS: Record<number, string> = {
  1: 'Richiesta inviata',
  2: 'Accordo e firma',
  3: 'Biglietti',
  4: 'Calendario',
  5: 'Soggiorno e recensione',
};

export const COLLAB_STEP_DESCRIPTIONS: Record<number, string> = {
  1: 'In attesa che il destinatario accetti o rifiuti.',
  2: 'Controllate i termini, modificateli se serve e firmate entrambi.',
  3: 'Il creator carica entro 48 ore lo screenshot dei biglietti con le date del viaggio.',
  4: "L'host chiude le date e carica lo screenshot del calendario.",
  5: 'Collaborazione confermata: a soggiorno concluso segnala come completata e lascia una recensione.',
};

export const COLLAB_STATUS_LABELS: Record<string, string> = {
  pending: 'In attesa',
  approved: 'In negoziazione',
  negotiation: 'In negoziazione',
  contract_pending: 'Contratto',
  active: 'Attiva',
  completed: 'Completata',
  cancelled: 'Annullata',
  rejected: 'Rifiutata',
  expired: 'Scaduta',
};

/** Programma KOL&BED della controproposta (vecchia app: collabRequestDetail.kolbed*). */
export const KOLBED_PROGRAMS: { value: string; label: string }[] = [
  { value: 'full', label: 'Completo' },
  { value: 'cleaning_only', label: 'Solo spese di pulizia' },
  { value: 'discount_50', label: 'Sconto 50%' },
  { value: 'half_coverage', label: 'Copertura metà costi' },
];

/** Servizi ed esperienze extra (vecchia app: collabRequestDetail.accessoryServices). */
export const COLLAB_EXTRAS: { value: string; label: string }[] = [
  { value: 'transfer', label: 'Transfer aeroportuale' },
  { value: 'boat_tour', label: 'Giro in barca' },
  { value: 'horse_ride', label: 'Giro a cavallo' },
  { value: 'other', label: 'Altro' },
];

export const CT = {
  // Generali
  titleCollab: 'Collaborazione',
  titleBooking: 'Prenotazione',
  error: 'Errore',
  loadError: 'Impossibile caricare la collaborazione.',
  notFound: 'Collaborazione non trovata.',
  retry: 'Riprova',
  back: 'Indietro',
  actionError: 'Operazione non riuscita. Riprova.',
  refreshFailed: 'Aggiornamento non riuscito: i dati potrebbero non essere aggiornati.',
  sentOn: 'Inviata il',
  expiresOn: 'Scade il',
  chat: 'Scrivi',
  openProfile: 'Apri il profilo',
  preM4:
    "Il database del sito non ha ancora il funnel completo: per ora sono disponibili solo accetta, rifiuta e annulla.",
  stepOf: (current: number, total: number) => `Step ${current} di ${total}`,

  // Riepilogo richiesta
  goal: 'Obiettivo',
  message: 'Messaggio',
  dates: 'Date richieste',
  nights: 'notti',
  night: 'notte',
  travelCovered: 'Copertura spese di viaggio',
  travelCoveredYes: 'Offerta',
  travelNotes: 'Note sul viaggio',
  initialTerms: 'Termini iniziali',
  deliverables: 'Contenuti base',
  collabType: 'Tipo',
  collabTypeUgc: 'UGC',
  collabTypeCollab: 'Collaborazione',
  spokenReels: 'Reel parlati',
  rawMedia: 'Foto/video grezzi',
  compensationHost: "Compenso extra a carico dell'host",
  compensationCreator: 'Compenso extra a carico del creator',
  compensationNone: 'Nessun compenso extra: livelli equivalenti',

  // Step 1
  respondTitle: 'Rispondi alla richiesta',
  accept: 'Accetta',
  reject: 'Rifiuta',
  counter: 'Controproposta',
  counterHint: 'Giallo: controproposta (es. metà costi o sconto 50%)',
  onlyTargetCanAccept: 'Solo il destinatario può accettare o rifiutare.',
  cancelRequest: 'Annulla richiesta',
  acceptedOk: 'Richiesta accettata: ora concordate i termini e firmate.',
  rejectedOk: 'Richiesta rifiutata.',
  cancelledOk: 'Richiesta annullata.',
  confirmRejectTitle: 'Rifiutare la richiesta?',
  confirmRejectBody: 'La controparte verrà avvisata. Non potrai più accettarla.',
  confirmCancelTitle: 'Annullare la richiesta?',
  confirmCancelBody: 'La collaborazione verrà chiusa e la controparte avvisata.',
  confirmCancelYes: 'Sì, annulla',
  no: 'No',

  // Step 2
  agreementTitle: 'Termini della collaborazione',
  editTerms: 'Modifica termini',
  noTerms: 'Nessun termine scritto: usa "Modifica termini" per proporre contenuti, date e condizioni.',
  you: 'Tu',
  signed: (date: string) => `firmato il ${date}`,
  notSigned: 'non ancora firmato',
  signaturesTitle: 'Firme',
  guaranteeInfo:
    "Dopo la firma il creator ha 48 ore per caricare lo screenshot dei biglietti con le date; poi l'host chiude le date e carica lo screenshot del calendario. Senza biglietti la collaborazione viene annullata.",
  acceptClauses: 'Accetto le clausole qui sopra',
  sign: 'Accetto e firmo',
  signedOk: 'Firma registrata.',
  waitingOtherSign: (name: string) => `Hai firmato. Aspettiamo la firma di ${name}: ti avvisiamo via email e notifica.`,

  // Step 3 / 4
  ticketsTitleCreator: 'Carica lo screenshot dei biglietti',
  ticketsHintCreator:
    "Carica lo screenshot dei biglietti acquistati (aereo, treno, bus…) in cui si vedono le date del viaggio. Così l'host può chiudere le date per te in tutta sicurezza.",
  deadline: (date: string, hours: number) => `Scadenza: ${date} (mancano ${hours} ore)`,
  deadlinePassed: 'Il tempo è scaduto: la collaborazione sta per essere annullata.',
  ticketsWaitingHost: (name: string, date: string) =>
    `${name} deve caricare lo screenshot dei biglietti entro il ${date}. Non chiudere ancora le date: ti avvisiamo appena arrivano.`,
  calendarTitleHost: 'Chiudi le date e carica lo screenshot del calendario',
  calendarHintHost: (name: string) =>
    `${name} ha caricato i biglietti. Chiudi le date nella tua struttura (Booking, Airbnb, gestionale…) e carica lo screenshot del calendario con le date bloccate.`,
  calendarWaitingCreator: (name: string) =>
    `Biglietti inviati. Ora ${name} deve chiudere le date e caricare lo screenshot del calendario: ti avvisiamo appena lo fa.`,
  chooseFiles: 'Scegli screenshot',
  addMore: 'Aggiungi',
  send: 'Invia',
  uploading: 'Caricamento…',
  preparing: 'Preparazione immagini…',
  ticketsGallery: 'Biglietti del creator',
  calendarGallery: "Calendario dell'host",
  tooLarge: 'Immagini troppo pesanti: caricane meno alla volta.',
  maxFiles: 'Massimo 6 screenshot',
  pickerError: 'Impossibile aprire la galleria. Controlla i permessi delle foto.',
  removeImage: 'Rimuovi immagine',
  confirmUploadTitle: 'Inviare gli screenshot?',
  confirmUploadBody: (n: number) =>
    `Invierai ${n} ${n === 1 ? 'immagine' : 'immagini'} in un unico invio: dopo non potrai aggiungerne altre.`,
  uploadError: 'Caricamento non riuscito',
  ticketsSentOk: "Biglietti inviati: abbiamo avvisato l'host.",
  calendarSentOk: 'Calendario inviato: la collaborazione è confermata!',
  confirmed: 'Collaborazione confermata: biglietti e date sono garantiti.',
  cancelLocked: "I biglietti sono già stati caricati: per annullare contatta l'assistenza Nomadiqe.",

  // Step 5
  execInProgress: 'Esecuzione in corso',
  execCompleted: (date: string) => `Esecuzione completata il ${date}`,
  markExecuted: 'Segna come completata',
  confirmMarkTitle: 'Segnare come completata?',
  confirmMarkBody: 'Conferma solo a soggiorno/servizio concluso: non si può annullare.',
  confirmMarkYes: 'Segna completata',
  markedOk: 'Collaborazione segnata come completata.',
  ratingPrompt: 'Valuta la tua controparte',
  ratingPlaceholder: 'Scrivi un feedback breve (facoltativo)',
  rate: 'Invia rating',
  ratingRequired: 'Scegli da 1 a 5 stelle.',
  ratedOk: 'Rating inviato. Grazie!',
  alreadyRated: 'Hai già inviato il tuo rating.',
  waitRatingOther: 'Attendiamo il rating della controparte.',
  yourRating: 'Il tuo rating',
  otherRating: (name: string) => `Rating di ${name}`,

  // Stati finali
  terminal: {
    completed: 'Collaborazione completata',
    rejected: 'Richiesta rifiutata',
    expired: 'Richiesta scaduta',
    cancelled: 'Collaborazione annullata',
  } as Record<string, string>,

  // Prenotazione servizio jolly (jolly-booking-detail del sito)
  booking: {
    service: 'Servizio',
    date: 'Data',
    participants: 'Partecipanti',
    amount: 'Importo',
    viaLink: 'Link',
    statusPending: 'In attesa',
    statusConfirmed: 'Confermata',
    statusDone: 'Completata',
    confirm: 'Conferma prenotazione',
    decline: 'Rifiuta',
    confirmedHint: 'Prenotazione confermata. Segna come completata dopo il servizio.',
    markDone: 'Servizio svolto',
    confirmedOk: 'Prenotazione confermata.',
    declinedOk: 'Prenotazione rifiutata.',
    doneOk: 'Servizio segnato come svolto.',
    confirmDeclineTitle: 'Rifiutare la prenotazione?',
    confirmDeclineBody: 'Il cliente verrà avvisato.',
    confirmDoneTitle: 'Servizio svolto?',
    confirmDoneBody: 'Conferma solo dopo aver svolto il servizio.',
    customer: 'Cliente',
    provider: 'Jolly',
    waitingJolly: 'Il jolly deve confermare la prenotazione: ti avvisiamo appena risponde.',
  },

  // Cronologia
  timelineTitle: 'Cronologia',
  nomadiqe: 'Nomadiqe',

  // Editor termini (controproposta / modifica termini)
  editor: {
    titleCounter: 'Controproposta',
    titleEdit: 'Modifica termini',
    introCounter:
      'Accetti la richiesta e proponi condizioni diverse: la controparte le vede nello step "Accordo e firma" e può rispondere o firmare.',
    introEdit: 'Aggiorna i termini della collaborazione. La controparte riceve una notifica.',
    editWarning: 'Se modifichi i termini, le firme già date vengono annullate e dovete firmare di nuovo.',
    kolbedProgram: 'Programma KOL&BED',
    kolbedHint: 'Facoltativo: scegli una formula parziale (es. metà costi o sconto 50%).',
    proposedDates: 'Date proposte',
    proposedDatesHint: 'Facoltative: tocca il giorno di arrivo e poi quello di partenza.',
    from: 'Dal',
    to: 'Al',
    clearDates: 'Cancella date',
    extras: 'Servizi ed esperienze extra',
    extrasOtherPlaceholder: 'Descrivi il servizio extra',
    paid: 'Collaborazione a pagamento',
    paidHint: 'Compenso in denaro oltre al soggiorno',
    paidNotesPlaceholder: 'Importo e modalità (es. 300 € a contenuti pubblicati)',
    travel: 'Copertura spese di viaggio',
    travelNotesPlaceholder: 'Cosa copri (es. volo A/R fino a 200 €)',
    contents: 'Contenuti desiderati',
    contentsPlaceholder: 'Es. 2 reel, 1 story, 1 post',
    proposal: 'Proposta e condizioni',
    proposalHint:
      'Scrivi la tua proposta: contenuti, date, compenso o servizi extra, condizioni. La controparte la vede e può rispondere con la sua.',
    proposalPlaceholder:
      "Es. Per l'intera collaborazione: 2 reel parlati, 5 foto estetiche e 10 video grezzi…",
    preview: 'Anteprima della proposta',
    submitCounter: 'Accetta con controproposta',
    submitEdit: 'Salva proposta',
    empty: 'Compila almeno un campo della proposta.',
    confirmCounterTitle: 'Inviare la controproposta?',
    confirmCounterBody: 'Accetterai la richiesta e la controparte riceverà le tue condizioni.',
    confirmEditTitle: 'Annullare le firme?',
    confirmEditBody: 'Salvando i nuovi termini, le firme già date vengono annullate e dovete firmare di nuovo.',
    confirmSend: 'Invia',
    sentTitle: 'Proposta inviata',
    sentBody: 'La controparte riceverà una notifica con i nuovi termini.',
    partialFail:
      'Richiesta accettata, ma la controproposta non è stata salvata: riprova da "Modifica termini".',
    notAvailableCounter: 'La controproposta non è più disponibile: la richiesta è già stata gestita.',
    notAvailableEdit: 'I termini si possono modificare solo nello step "Accordo e firma".',
    proposalLabels: {
      kolbed: 'Programma KOL&BED',
      dates: 'Date proposte',
      extras: 'Servizi ed esperienze extra',
      paid: 'Collaborazione a pagamento',
      travel: 'Copertura spese di viaggio',
      contents: 'Contenuti desiderati',
      yes: 'sì',
    },
  },
};

/** Ruolo leggibile (host / creator / jolly / viaggiatore). */
export function collabRoleLabel(role: string | null | undefined): string {
  switch ((role || '').toLowerCase()) {
    case 'host':
      return 'Host';
    case 'creator':
      return 'Creator';
    case 'jolly':
      return 'Jolly';
    case 'traveler':
      return 'Viaggiatore';
    default:
      return role || '—';
  }
}

/** Testi degli eventi: [seconda persona (Tu), terza persona (controparte)]. */
const EVENT_TEXTS: Record<string, [string, string]> = {
  accept: ['Hai accettato la richiesta', 'ha accettato la richiesta'],
  reject: ['Hai rifiutato la richiesta', 'ha rifiutato la richiesta'],
  cancel: ['Hai annullato la richiesta', 'ha annullato la richiesta'],
  propose: ['Hai proposto nuovi termini', 'ha proposto nuovi termini'],
  advance_to_contract: ['Hai avviato il contratto', 'ha avviato il contratto'],
  sign: ["Hai firmato l'accordo", "ha firmato l'accordo"],
  upload_tickets: ['Hai caricato i biglietti', 'ha caricato i biglietti'],
  upload_calendar: ['Hai caricato il calendario', 'ha caricato il calendario'],
  mark_executed: ['Hai segnato la collaborazione come completata', 'ha segnato la collaborazione come completata'],
  rate: ['Hai lasciato una recensione', 'ha lasciato una recensione'],
  confirm_booking: ['Hai confermato la prenotazione', 'ha confermato la prenotazione'],
};

/** Eventi tecnici non mostrati nella cronologia. */
export const HIDDEN_EVENT_ACTIONS = new Set(['reminder_sent']);

/**
 * Testo di un evento della cronologia. `actor` = 'viewer' | 'counterpart' | 'system'.
 */
export function collabEventText(
  ev: CollabEvent,
  actor: 'viewer' | 'counterpart' | 'system',
  counterpartName: string
): string {
  if (ev.action === 'expire') {
    const reason = ev.payload && typeof ev.payload.reason === 'string' ? ev.payload.reason : null;
    return reason === 'tickets_not_uploaded'
      ? 'Collaborazione annullata: biglietti non caricati in tempo'
      : 'Richiesta scaduta';
  }
  if (ev.action === 'admin_override') {
    const status = ev.payload && typeof ev.payload.status === 'string' ? ev.payload.status : null;
    const label = status ? COLLAB_STATUS_LABELS[status] : null;
    return label
      ? `Stato aggiornato dall'assistenza Nomadiqe: ${label.toLowerCase()}`
      : "Stato aggiornato dall'assistenza Nomadiqe";
  }
  const pair = EVENT_TEXTS[ev.action];
  if (!pair) {
    const fallback = ev.to_status ? COLLAB_STATUS_LABELS[ev.to_status] : null;
    return fallback ? `Stato: ${fallback.toLowerCase()}` : 'Aggiornamento della collaborazione';
  }
  if (actor === 'viewer') return pair[0];
  if (actor === 'system') return `Nomadiqe ${pair[1]}`;
  return `${counterpartName} ${pair[1]}`;
}
