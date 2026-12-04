/**
 * Dettaglio collaborazione (ProfileStack 'CollabDetail', params { collaborationId }).
 *
 * Porting nativo della pagina del sito app/collaborations/[id] (CollabWizard e JollyBookingDetail)
 * per tutte le parti (host, creator, jolly, viaggiatore):
 *  - controparte (profilo + "Scrivi" in chat), stato, date di invio / scadenza
 *  - wizard a step (1-5 per host ↔ creator, altrimenti 1, 2, 5):
 *      1 richiesta: accetta / rifiuta / controproposta gialla (destinatario), annulla (chi l'ha inviata)
 *      2 accordo: termini (modifica → CollabProposeTerms), firme, "Accetto e firmo"
 *      3 biglietti: il creator carica gli screenshot entro 48 ore
 *      4 calendario: l'host carica lo screenshot delle date chiuse
 *      5 soggiorno: "Segna come completata" e rating 1-5 con feedback
 *  - stati finali, gallerie degli screenshot (viewer a schermo intero), cronologia degli eventi
 *  - variante "prenotazione servizio jolly" (viaggiatore → jolly): conferma / rifiuta / servizio svolto
 *
 * Dati: GET /api/collaborations/[id]; azioni: POST /api/collaborations/[id]/action;
 * screenshot: POST /api/collaborations/[id]/guarantee (tutti con il Bearer dell'app).
 * Le regole restano sul server: dopo ogni azione si ricarica il dettaglio (anche al ritorno sulla
 * schermata, che rinnova i link firmati agli screenshot validi 1 ora).
 *
 * Esporta anche CollabDetailView, usata da HostCollaborationRequestDetailScreen.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { Avatar } from '../../components/ui';
import { useAuth } from '../../contexts/AuthContext';
import { theme } from '../../theme';
import { isApiError } from '../../services/api';
import {
  CollaborationService,
  collabCurrentTerms,
  collabTerm,
  collabTermsToText,
  isTerminalCollabStatus,
  parseCollabBookingAmount,
  type CollaborationAction,
  type CollaborationDetail,
  type CollaborationRow,
  type CollaborationUploadFile,
} from '../../services/collaboration.service';
import type { ProfileScreenProps, ProfileStackParamList } from '../../types/navigation';
import {
  EmptyState,
  InfoRow,
  Notice,
  ScreenHeader,
  StatusPill,
  bookingStyles,
  useBookingPalette,
} from '../bookings/bookingUi';
import {
  COUNTER_YELLOW,
  COUNTER_YELLOW_TEXT,
  CollabActionButton,
  CollabStepIndicator,
  CollabTimeline,
  DeadlineBadge,
  RatingStars,
  RoundActionButton,
  ScreenshotGallery,
  collabBookingStatusInfo,
  collabNightsBetween,
  collabStatusInfo,
  formatCollabDate,
  formatCollabDateTime,
} from './collabUi';
import { CT, collabRoleLabel } from './collabTexts';
import { CollabScreenshotPicker } from './CollabScreenshotPicker';
import { CollabImageViewerModal } from './CollabImageViewerModal';
// P5 quota di servizio + cauzione (SPEC §6)
import { useRevenueI18n, type RevenueT } from '../../i18n/revenue';
import {
  collabPaymentErrorMessage,
  collabSideOf,
  formatCollabPayDay,
  getCollabPayment,
  isCollabPaymentPaidLike,
  previewFromQuotedPayment,
} from '../../services/collabPayments.service';
import CollabPaymentCard from '../../components/collaborations/CollabPaymentCard';
import PaymentPreviewNotice from '../../components/collaborations/PaymentPreviewNotice';

type Nav = NativeStackNavigationProp<ProfileStackParamList>;

function errorText(err: unknown, fallback: string): string {
  if (isApiError(err) && err.message) return err.message;
  const message = (err as Error)?.message;
  return message || fallback;
}

/** Codici delle route con un testo dedicato (P5: date mancanti alla firma, pagamento dovuto, …). */
const PAYMENT_ERROR_CODES = new Set([
  'dates_required',
  'payment_required',
  'nothing_to_pay',
  'already_paid',
  'dispute_open',
  'admin_review_required',
]);

function actionErrorText(err: unknown, fallback: string, rt: RevenueT): string {
  if (isApiError(err) && err.code && PAYMENT_ERROR_CODES.has(err.code)) return collabPaymentErrorMessage(err, rt);
  return errorText(err, fallback);
}

/** Richiesta di cambio date in attesa (negotiated_terms.date_change_request, P5 SPEC §6.2). */
function dateChangeRequestOf(
  collab: CollaborationRow
): { start: string; end: string; proposedBy: string } | null {
  const raw = collab.negotiated_terms?.date_change_request;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const start = typeof o.start_date === 'string' ? o.start_date.slice(0, 10) : null;
  const end = typeof o.end_date === 'string' ? o.end_date.slice(0, 10) : null;
  const by = typeof o.proposed_by === 'string' ? o.proposed_by : null;
  return start && end && by ? { start, end, proposedBy: by } : null;
}

/** Importo leggibile (Intl di Hermes non sempre affidabile: ripiego "123,00 EUR"). */
function formatAmount(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: currency || 'EUR' }).format(amount);
  } catch {
    return `${amount.toFixed(2).replace('.', ',')} ${currency || 'EUR'}`;
  }
}

/** Righe della prenotazione servizio (buildBookingDetailRows del sito). */
function bookingRows(collab: CollaborationRow, serviceTitle: string | null): { label: string; value: string }[] {
  const terms = collab.terms ?? null;
  const rows: { label: string; value: string }[] = [];
  const pkgRaw = collabTerm(terms, 'exp_package_title');
  const pkg = pkgRaw != null ? String(pkgRaw) : null;
  const service =
    pkg && serviceTitle ? `${serviceTitle} — ${pkg}` : pkg || serviceTitle || collab.goal?.trim() || '—';
  rows.push({ label: CT.booking.service, value: service });
  if (collab.requested_start_date) {
    const end = collab.requested_end_date;
    rows.push({
      label: CT.booking.date,
      value:
        end && end !== collab.requested_start_date
          ? `${formatCollabDate(collab.requested_start_date)} — ${formatCollabDate(end)}`
          : formatCollabDate(collab.requested_start_date),
    });
  }
  const participants = collabTerm(terms, 'exp_participants');
  if (participants != null && String(participants).trim()) {
    rows.push({ label: CT.booking.participants, value: String(participants) });
  }
  const { amount, currency } = parseCollabBookingAmount(terms);
  if (amount != null) rows.push({ label: CT.booking.amount, value: formatAmount(amount, currency) });
  const slug = collabTerm(terms, 'jolly_link_slug');
  if (slug != null && String(slug).trim()) rows.push({ label: CT.booking.viaLink, value: String(slug) });
  return rows;
}

function Field({ label, value }: { label: string; value: string }) {
  const p = useBookingPalette();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: p.secondary }]}>{label}</Text>
      <Text style={[styles.fieldValue, { color: p.text }]} selectable>
        {value}
      </Text>
    </View>
  );
}

/** Riepilogo della richiesta (RequestSummary del wizard del sito + termini base). */
function RequestSummary({ collab, compact }: { collab: CollaborationRow; compact?: boolean }) {
  const p = useBookingPalette();
  const nights =
    collab.requested_nights || collabNightsBetween(collab.requested_start_date, collab.requested_end_date);
  const hasDates = !!(collab.requested_start_date || collab.requested_end_date || collab.requested_nights);
  const initialTerms = collabTermsToText(collab.terms);
  const d = collab.requested_deliverables && typeof collab.requested_deliverables === 'object'
    ? collab.requested_deliverables
    : null;
  const deliverableLines: string[] = [];
  if (d && !compact) {
    const collabType = d.collab_type;
    const spokenReels = d.spoken_reels;
    const rawMin = d.raw_media_min;
    const rawMax = d.raw_media_max;
    const side = d.compensation_side;
    const notes = d.notes;
    if (collabType === 'ugc' || collabType === 'collab') {
      deliverableLines.push(`${CT.collabType}: ${collabType === 'ugc' ? CT.collabTypeUgc : CT.collabTypeCollab}`);
    }
    if (typeof spokenReels === 'number' && spokenReels > 0) {
      deliverableLines.push(`${CT.spokenReels}: ${spokenReels}`);
    }
    if (typeof rawMin === 'number' && rawMin > 0) {
      const max = typeof rawMax === 'number' && rawMax > 0 ? `–${rawMax}` : '';
      deliverableLines.push(`${CT.rawMedia}: ${rawMin}${max}`);
    }
    if (side === 'host') deliverableLines.push(CT.compensationHost);
    else if (side === 'creator') deliverableLines.push(CT.compensationCreator);
    else if (side === 'none') deliverableLines.push(CT.compensationNone);
    if (typeof notes === 'string' && notes.trim()) deliverableLines.push(notes.trim());
  }
  const travelNotes = (collab.offer_travel_budget_notes || '').trim();

  const empty =
    !collab.goal &&
    !collab.message &&
    !hasDates &&
    !collab.offer_covers_travel_costs &&
    deliverableLines.length === 0 &&
    (compact || !initialTerms);
  if (empty) return null;

  return (
    <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
      {collab.goal ? <Field label={CT.goal} value={collab.goal} /> : null}
      {collab.message ? <Field label={CT.message} value={collab.message} /> : null}
      {hasDates ? (
        <Field
          label={CT.dates}
          value={`${formatCollabDate(collab.requested_start_date)} — ${formatCollabDate(collab.requested_end_date)}${
            nights ? ` (${nights} ${nights === 1 ? CT.night : CT.nights})` : ''
          }`}
        />
      ) : null}
      {collab.offer_covers_travel_costs ? (
        <Field
          label={CT.travelCovered}
          value={travelNotes ? `${CT.travelCoveredYes} · ${travelNotes}` : CT.travelCoveredYes}
        />
      ) : null}
      {deliverableLines.length > 0 ? <Field label={CT.deliverables} value={deliverableLines.join('\n')} /> : null}
      {!compact && initialTerms ? <Field label={CT.initialTerms} value={initialTerms} /> : null}
    </View>
  );
}

export function CollabDetailView({ collaborationId }: { collaborationId: string }) {
  const navigation = useNavigation<Nav>();
  const { refreshProfile } = useAuth();
  const p = useBookingPalette();
  const { t: rt, locale: rlocale } = useRevenueI18n();

  const [detail, setDetail] = useState<CollaborationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [viewerImages, setViewerImages] = useState<{ urls: string[]; index: number } | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    try {
      let d = await CollaborationService.getCollaborationById(collaborationId);
      // P5: se il dettaglio non manda ancora `payment`, lo si legge da …/payment (404 → nessuna riga)
      if (d && !d.paymentKnown && d.guarantee && !d.isServiceBooking) {
        const fallback = await getCollabPayment(collaborationId).catch(() => null);
        d = { ...d, payment: fallback };
      }
      if (!mounted.current) return;
      if (d) {
        setDetail(d);
        setLoadError(null);
      } else {
        setDetail(null);
        setLoadError(CT.notFound);
      }
    } catch (err) {
      if (!mounted.current) return;
      console.warn('[collab-detail] dettaglio non caricato:', (err as Error)?.message);
      setLoadError(errorText(err, CT.loadError));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [collaborationId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    setSuccess(null);
    await load();
    if (mounted.current) setRefreshing(false);
  };

  const busy = busyKey !== null;

  /** Esegue un'azione del funnel e ricarica il dettaglio (le regole le applica il server). */
  const runAction = async (
    action: CollaborationAction,
    successMessage: string,
    payload?: Record<string, unknown>
  ): Promise<boolean> => {
    if (busy) return false;
    setBusyKey(action);
    setSuccess(null);
    try {
      await CollaborationService.performAction(collaborationId, action, payload);
      // L'accettazione può assegnare punti lato server
      if (action === 'accept' || action === 'confirm_booking') void refreshProfile().catch(() => null);
      await load();
      if (mounted.current) {
        setSuccess(successMessage);
        setAgreed(false);
        setRating(0);
        setFeedback('');
      }
      return true;
    } catch (err) {
      Alert.alert(CT.error, actionErrorText(err, CT.actionError, rt));
      void load();
      return false;
    } finally {
      if (mounted.current) setBusyKey(null);
    }
  };

  const upload = async (files: CollaborationUploadFile[], step: number): Promise<boolean> => {
    if (busy) return false;
    setBusyKey('upload');
    setSuccess(null);
    try {
      await CollaborationService.uploadGuaranteeScreenshots(collaborationId, files);
      await load();
      if (mounted.current) setSuccess(step === 3 ? CT.ticketsSentOk : CT.calendarSentOk);
      return true;
    } catch (err) {
      Alert.alert(CT.uploadError, actionErrorText(err, CT.actionError, rt));
      void load();
      return false;
    } finally {
      if (mounted.current) setBusyKey(null);
    }
  };

  const confirmThen = (
    title: string,
    body: string,
    confirmLabel: string,
    onConfirm: () => void,
    cancelLabel: string = CT.back
  ) => {
    Alert.alert(title, body, [
      { text: cancelLabel, style: 'cancel' },
      { text: confirmLabel, style: 'destructive', onPress: onConfirm },
    ]);
  };

  const confirmCancel = () =>
    confirmThen(
      CT.confirmCancelTitle,
      CT.confirmCancelBody,
      CT.confirmCancelYes,
      () => void runAction('cancel', CT.cancelledOk),
      CT.no
    );

  const openImages = (urls: string[], index: number) => setViewerImages({ urls, index });

  const header = (title: string) => <ScreenHeader title={title} onBack={() => navigation.goBack()} />;

  // ── Caricamento / errore ────────────────────────────────────────────────
  if (loading && !detail) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        {header(CT.titleCollab)}
        <View style={bookingStyles.centered}>
          <ActivityIndicator size="large" color={theme.colors.primary.blue} />
        </View>
      </SafeAreaView>
    );
  }

  if (!detail) {
    return (
      <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
        {header(CT.titleCollab)}
        <ScrollView
          contentContainerStyle={[bookingStyles.scroll, styles.errorScroll]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          <EmptyState icon="alert-circle-outline" text={loadError || CT.loadError} />
          <View style={styles.retryWrap}>
            <CollabActionButton
              label={CT.retry}
              icon="refresh"
              variant="outline"
              onPress={() => {
                setLoading(true);
                void load();
              }}
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const { collab, viewer, isServiceBooking, guarantee } = detail;
  const status = collab.status || 'pending';
  const terminal = isTerminalCollabStatus(status);
  const step = collab.current_step ?? 1;
  const isTarget = viewer.role === 'target';
  const counterpart = viewer.role === 'initiator' ? detail.target : detail.initiator;
  const counterpartName = counterpart?.full_name || counterpart?.username || '—';
  const counterpartRole = (viewer.role === 'initiator' ? collab.target_role : collab.initiator_role) || counterpart?.role;
  const viewerRoleName = viewer.role === 'initiator' ? collab.initiator_role : collab.target_role;
  const statusInfo = isServiceBooking ? collabBookingStatusInfo(status) : collabStatusInfo(status);
  const preM4 = detail.source === 'pre_m4';

  // ── P5 quota di servizio + cauzione ─────────────────────────────────────
  const payment = isServiceBooking ? null : detail.payment;
  const paySide = collabSideOf(viewer.role, collab.initiator_role, collab.target_role);
  const paymentPreview = detail.paymentPreview ?? previewFromQuotedPayment(payment);
  /** Step 3 bloccato finché il creator non paga (il server risponde 402 payment_required) */
  const paymentGate = !terminal && step === 3 && !!payment?.payable;
  const showPaymentCard =
    !!payment &&
    !paymentGate &&
    (payment.payable ||
      isCollabPaymentPaidLike(payment) ||
      (payment.status === 'void' &&
        (payment.voidReason === 'collab_cancelled' ||
          payment.voidReason === 'payment_expired' ||
          payment.voidReason === 'admin_waived')));
  const dateChange = !terminal && !isServiceBooking ? dateChangeRequestOf(collab) : null;
  const dateChangeMine = !!dateChange && (dateChange.proposedBy === viewer.id || dateChange.proposedBy === viewer.role);
  const openPayment = () => navigation.navigate('CollabPayment', { collaborationId });
  const openDelivery = () => navigation.navigate('CollabDelivery', { collaborationId });
  const openReview = () => navigation.navigate('CollabDeliveryReview', { collaborationId });
  const paymentCard =
    payment && showPaymentCard ? (
      <CollabPaymentCard
        payment={payment}
        side={paySide}
        onPay={paySide === 'creator' && payment.payable ? openPayment : undefined}
        onOpenDelivery={openDelivery}
        onOpenReview={openReview}
      />
    ) : null;
  const previewNotice =
    paySide === 'creator' && paymentPreview ? <PaymentPreviewNotice preview={paymentPreview} /> : null;

  const openChat = () => {
    if (!counterpart?.id) return;
    navigation.navigate('Conversation', { recipientId: counterpart.id, recipientName: counterpartName });
  };
  const openProfile = () => {
    if (!counterpart?.id) return;
    navigation.navigate('ViewUserProfile', { userId: counterpart.id });
  };

  // ── Prenotazione servizio jolly ─────────────────────────────────────────
  const renderBooking = () => {
    const rows = bookingRows(collab, detail.serviceTitle);
    const confirmedNotActive =
      ['approved', 'negotiation', 'contract_pending'].includes(status) && !terminal;
    return (
      <>
        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          {rows.map((r) => (
            <InfoRow key={r.label} label={r.label} value={r.value} strong={r.label === CT.booking.amount} />
          ))}
        </View>
        {collab.message ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <Field label={CT.message} value={collab.message} />
          </View>
        ) : null}

        {status === 'pending' && isTarget ? (
          <View style={styles.actionsBlock}>
            <CollabActionButton
              label={CT.booking.confirm}
              icon="checkmark"
              variant="success"
              loading={busyKey === 'accept'}
              disabled={busy}
              onPress={() => void runAction('accept', CT.booking.confirmedOk)}
            />
            <CollabActionButton
              label={CT.booking.decline}
              icon="close"
              variant="outline"
              loading={busyKey === 'reject'}
              disabled={busy}
              onPress={() =>
                confirmThen(CT.booking.confirmDeclineTitle, CT.booking.confirmDeclineBody, CT.booking.decline, () =>
                  void runAction('reject', CT.booking.declinedOk)
                )
              }
            />
          </View>
        ) : null}

        {status === 'pending' && !isTarget ? <Notice icon="time-outline">{CT.booking.waitingJolly}</Notice> : null}

        {confirmedNotActive && isTarget ? (
          <View style={styles.actionsBlock}>
            <CollabActionButton
              label={CT.booking.confirm}
              icon="checkmark"
              variant="success"
              loading={busyKey === 'confirm_booking'}
              disabled={busy || preM4}
              onPress={() => void runAction('confirm_booking', CT.booking.confirmedOk)}
            />
          </View>
        ) : null}

        {status === 'active' && isTarget && !collab.execution_completed_at ? (
          <View style={styles.actionsBlock}>
            <Notice icon="calendar-outline" tone="success">
              {CT.booking.confirmedHint}
            </Notice>
            <CollabActionButton
              label={CT.booking.markDone}
              icon="checkmark"
              variant="outline"
              loading={busyKey === 'mark_executed'}
              disabled={busy}
              onPress={() =>
                confirmThen(CT.booking.confirmDoneTitle, CT.booking.confirmDoneBody, CT.booking.markDone, () =>
                  void runAction('mark_executed', CT.booking.doneOk)
                )
              }
            />
          </View>
        ) : null}
      </>
    );
  };

  // ── Step 1: richiesta ───────────────────────────────────────────────────
  const renderStep1 = () => (
    <>
      <RequestSummary collab={collab} />
      {previewNotice}
      {isTarget ? (
        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <Text style={[styles.cardHeading, { color: p.text }]}>{CT.respondTitle}</Text>
          <View style={styles.roundRow}>
            <RoundActionButton
              icon="close"
              color={theme.colors.error}
              label={CT.reject}
              disabled={busy}
              loading={busyKey === 'reject'}
              onPress={() =>
                confirmThen(CT.confirmRejectTitle, CT.confirmRejectBody, CT.reject, () =>
                  void runAction('reject', CT.rejectedOk)
                )
              }
            />
            {!preM4 ? (
              <RoundActionButton
                icon="swap-horizontal"
                color={COUNTER_YELLOW}
                iconColor={COUNTER_YELLOW_TEXT}
                label={CT.counter}
                disabled={busy}
                onPress={() => navigation.navigate('CollabProposeTerms', { collaborationId, mode: 'counter' })}
              />
            ) : null}
            <RoundActionButton
              icon="checkmark"
              color={theme.colors.success}
              label={CT.accept}
              disabled={busy}
              loading={busyKey === 'accept'}
              onPress={() => void runAction('accept', CT.acceptedOk)}
            />
          </View>
          {!preM4 ? <Text style={[styles.hintCenter, { color: p.secondary }]}>{CT.counterHint}</Text> : null}
        </View>
      ) : (
        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <Text style={[styles.body, { color: p.secondary }]}>{CT.onlyTargetCanAccept}</Text>
          <CollabActionButton
            label={CT.cancelRequest}
            icon="ban-outline"
            variant="ghost"
            compact
            loading={busyKey === 'cancel'}
            disabled={busy}
            onPress={confirmCancel}
          />
        </View>
      )}
    </>
  );

  // ── Step 2: accordo e firma ─────────────────────────────────────────────
  const renderStep2 = () => {
    const termsText = collabTermsToText(collabCurrentTerms(collab));
    const viewerSignedAt = viewer.role === 'initiator' ? collab.initiator_accepted_at : collab.target_accepted_at;
    const otherSignedAt = viewer.role === 'initiator' ? collab.target_accepted_at : collab.initiator_accepted_at;
    return (
      <>
        <RequestSummary collab={collab} compact />
        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <View style={styles.cardHeadingRow}>
            <Text style={[styles.cardHeading, styles.flex1, { color: p.text }]}>{CT.agreementTitle}</Text>
            {!preM4 ? (
              <TouchableOpacity
                style={styles.inlineLink}
                disabled={busy}
                onPress={() => navigation.navigate('CollabProposeTerms', { collaborationId, mode: 'edit' })}
                accessibilityRole="button"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="create-outline" size={16} color={theme.colors.primary.blue} />
                <Text style={styles.inlineLinkText}>{CT.editTerms}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {termsText ? (
            <View style={[styles.termsBox, { borderColor: p.border }]}>
              <Text style={[styles.body, { color: p.text }]} selectable>
                {termsText}
              </Text>
            </View>
          ) : (
            <Text style={[styles.body, { color: p.secondary }]}>{CT.noTerms}</Text>
          )}
        </View>

        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <Text style={[styles.cardHeading, { color: p.text }]}>{CT.signaturesTitle}</Text>
          <InfoRow label={CT.you} value={viewerSignedAt ? CT.signed(formatCollabDate(viewerSignedAt)) : CT.notSigned} />
          <InfoRow label={counterpartName} value={otherSignedAt ? CT.signed(formatCollabDate(otherSignedAt)) : CT.notSigned} />
        </View>

        {guarantee ? (
          <Notice icon="shield-checkmark-outline" tone="info">
            {CT.guaranteeInfo}
          </Notice>
        ) : null}
        {previewNotice}

        {!viewerSignedAt ? (
          <View style={styles.actionsBlock}>
            <TouchableOpacity
              style={styles.checkRow}
              onPress={() => setAgreed((v) => !v)}
              disabled={busy}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: agreed }}
            >
              <Ionicons
                name={agreed ? 'checkbox' : 'square-outline'}
                size={24}
                color={agreed ? theme.colors.primary.blue : p.secondary}
              />
              <Text style={[styles.checkText, { color: p.text }]}>{CT.acceptClauses}</Text>
            </TouchableOpacity>
            <CollabActionButton
              label={CT.sign}
              icon="checkmark"
              disabled={busy || !agreed || preM4}
              loading={busyKey === 'sign'}
              onPress={() => void runAction('sign', CT.signedOk)}
            />
            <CollabActionButton
              label={CT.cancelRequest}
              icon="ban-outline"
              variant="ghost"
              compact
              loading={busyKey === 'cancel'}
              disabled={busy}
              onPress={confirmCancel}
            />
          </View>
        ) : (
          <View style={styles.actionsBlock}>
            <Notice icon="checkmark-circle" tone="success">
              {CT.waitingOtherSign(counterpartName)}
            </Notice>
            <CollabActionButton
              label={CT.cancelRequest}
              icon="ban-outline"
              variant="ghost"
              compact
              loading={busyKey === 'cancel'}
              disabled={busy}
              onPress={confirmCancel}
            />
          </View>
        )}
      </>
    );
  };

  // ── Step 3 / 4: biglietti e calendario ──────────────────────────────────
  const renderGuarantee = () => {
    const viewerIsCreator = viewerRoleName === 'creator';
    if (step === 3 && paymentGate && payment) {
      // P5: prima dei biglietti il creator paga quota + cauzione (l'host attende)
      return (
        <>
          <RequestSummary collab={collab} compact />
          <CollabPaymentCard
            payment={payment}
            side={paySide}
            onPay={paySide === 'creator' ? openPayment : undefined}
          />
          <CollabActionButton
            label={CT.cancelRequest}
            icon="ban-outline"
            variant="ghost"
            compact
            loading={busyKey === 'cancel'}
            disabled={busy}
            onPress={confirmCancel}
          />
        </>
      );
    }
    if (step === 3) {
      return (
        <>
          <RequestSummary collab={collab} compact />
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            {viewerIsCreator ? (
              <>
                <Text style={[styles.cardHeading, { color: p.text }]}>{CT.ticketsTitleCreator}</Text>
                <Text style={[styles.body, styles.mb, { color: p.secondary }]}>{CT.ticketsHintCreator}</Text>
                <DeadlineBadge dueAt={collab.tickets_due_at} />
                <CollabScreenshotPicker onSubmit={(files) => upload(files, 3)} disabled={busy} />
              </>
            ) : (
              <>
                <DeadlineBadge dueAt={collab.tickets_due_at} />
                <Text style={[styles.body, { color: p.secondary }]}>
                  {CT.ticketsWaitingHost(counterpartName, formatCollabDateTime(collab.tickets_due_at))}
                </Text>
              </>
            )}
          </View>
          <CollabActionButton
            label={CT.cancelRequest}
            icon="ban-outline"
            variant="ghost"
            compact
            loading={busyKey === 'cancel'}
            disabled={busy}
            onPress={confirmCancel}
          />
        </>
      );
    }
    return (
      <>
        <RequestSummary collab={collab} compact />
        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          {viewerIsCreator ? (
            <Text style={[styles.body, { color: p.secondary }]}>{CT.calendarWaitingCreator(counterpartName)}</Text>
          ) : (
            <>
              <Text style={[styles.cardHeading, { color: p.text }]}>{CT.calendarTitleHost}</Text>
              <Text style={[styles.body, { color: p.secondary }]}>{CT.calendarHintHost(counterpartName)}</Text>
            </>
          )}
          <ScreenshotGallery title={CT.ticketsGallery} urls={detail.ticketScreenshotUrls} onOpen={openImages} />
          {!viewerIsCreator ? <CollabScreenshotPicker onSubmit={(files) => upload(files, 4)} disabled={busy} /> : null}
        </View>
        <Text style={[styles.footnote, { color: p.secondary }]}>{CT.cancelLocked}</Text>
      </>
    );
  };

  // ── Step 5: esecuzione e rating ─────────────────────────────────────────
  const renderStep5 = () => {
    const isInitiator = viewer.role === 'initiator';
    const viewerRating = isInitiator ? collab.rating_by_initiator : collab.rating_by_target;
    const viewerFeedback = isInitiator ? collab.feedback_by_initiator : collab.feedback_by_target;
    const otherRating = isInitiator ? collab.rating_by_target : collab.rating_by_initiator;
    const completed = !!collab.execution_completed_at;
    return (
      <>
        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <View style={styles.execRow}>
            <View
              style={[styles.execDot, { backgroundColor: completed ? theme.colors.success : theme.colors.warning }]}
            />
            <View style={styles.flex1}>
              <Text style={[styles.cardHeading, styles.noMb, { color: p.text }]}>
                {completed ? CT.execCompleted(formatCollabDate(collab.execution_completed_at)) : CT.execInProgress}
              </Text>
              {collab.execution_started_at ? (
                <Text style={[styles.caption, { color: p.secondary }]}>
                  {formatCollabDate(collab.execution_started_at)} → {completed ? formatCollabDate(collab.execution_completed_at) : '…'}
                </Text>
              ) : null}
            </View>
          </View>
          {!completed ? (
            <CollabActionButton
              label={CT.markExecuted}
              icon="checkmark"
              loading={busyKey === 'mark_executed'}
              disabled={busy || preM4}
              onPress={() =>
                confirmThen(CT.confirmMarkTitle, CT.confirmMarkBody, CT.confirmMarkYes, () =>
                  void runAction('mark_executed', CT.markedOk)
                )
              }
            />
          ) : null}
        </View>

        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <Text style={[styles.cardHeading, { color: p.text }]}>{CT.ratingPrompt}</Text>
          {viewerRating ? (
            <>
              <RatingStars value={viewerRating} size={24} />
              {viewerFeedback ? (
                <Text style={[styles.quote, { color: p.secondary }]}>“{viewerFeedback}”</Text>
              ) : null}
              <Text style={[styles.caption, { color: theme.colors.success }]}>{CT.alreadyRated}</Text>
              {!otherRating ? <Text style={[styles.caption, { color: p.secondary }]}>{CT.waitRatingOther}</Text> : null}
            </>
          ) : (
            <>
              <RatingStars value={rating} onChange={setRating} disabled={busy} />
              <TextInput
                style={[styles.input, { color: p.text, borderColor: p.border }]}
                placeholder={CT.ratingPlaceholder}
                placeholderTextColor={p.secondary}
                value={feedback}
                onChangeText={setFeedback}
                multiline
                maxLength={2000}
                editable={!busy}
              />
              <CollabActionButton
                label={CT.rate}
                icon="star"
                disabled={busy || rating < 1 || rating > 5 || preM4}
                loading={busyKey === 'rate'}
                onPress={() => {
                  if (rating < 1 || rating > 5) {
                    Alert.alert(CT.error, CT.ratingRequired);
                    return;
                  }
                  void runAction('rate', CT.ratedOk, {
                    rating: Math.round(rating),
                    ...(feedback.trim() ? { feedback: feedback.trim().slice(0, 2000) } : {}),
                  });
                }}
              />
            </>
          )}
        </View>

        {guarantee && (detail.ticketScreenshotUrls.length > 0 || detail.calendarScreenshotUrls.length > 0) ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <Notice icon="shield-checkmark-outline" tone="success">
              {CT.confirmed}
            </Notice>
            <ScreenshotGallery title={CT.ticketsGallery} urls={detail.ticketScreenshotUrls} onOpen={openImages} />
            <ScreenshotGallery title={CT.calendarGallery} urls={detail.calendarScreenshotUrls} onOpen={openImages} />
          </View>
        ) : null}
      </>
    );
  };

  // ── Stati finali ────────────────────────────────────────────────────────
  const renderTerminal = () => {
    const negotiated = collab.negotiated_terms && Object.keys(collab.negotiated_terms).length > 0
      ? collabTermsToText(collab.negotiated_terms)
      : '';
    const isInitiator = viewer.role === 'initiator';
    const viewerRating = isInitiator ? collab.rating_by_initiator : collab.rating_by_target;
    const otherRating = isInitiator ? collab.rating_by_target : collab.rating_by_initiator;
    return (
      <>
        <RequestSummary collab={collab} />
        {negotiated ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <Field label={CT.agreementTitle} value={negotiated} />
          </View>
        ) : null}
        {status === 'completed' && (viewerRating || otherRating) ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            {viewerRating ? (
              <View style={styles.ratingLine}>
                <Text style={[styles.caption, { color: p.secondary }]}>{CT.yourRating}</Text>
                <RatingStars value={viewerRating} size={20} />
              </View>
            ) : null}
            {otherRating ? (
              <View style={styles.ratingLine}>
                <Text style={[styles.caption, { color: p.secondary }]}>{CT.otherRating(counterpartName)}</Text>
                <RatingStars value={otherRating} size={20} />
              </View>
            ) : null}
          </View>
        ) : null}
        {detail.ticketScreenshotUrls.length > 0 || detail.calendarScreenshotUrls.length > 0 ? (
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <ScreenshotGallery title={CT.ticketsGallery} urls={detail.ticketScreenshotUrls} onOpen={openImages} />
            <ScreenshotGallery title={CT.calendarGallery} urls={detail.calendarScreenshotUrls} onOpen={openImages} />
          </View>
        ) : null}
      </>
    );
  };

  const renderWizard = () => {
    if (terminal) return renderTerminal();
    if (step === 1) return renderStep1();
    if (step === 2) return renderStep2();
    if (step === 3 || step === 4) return renderGuarantee();
    return renderStep5();
  };

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      {header(isServiceBooking ? CT.titleBooking : CT.titleCollab)}
      <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={bookingStyles.scroll}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          {success ? (
            <Notice icon="checkmark-circle" tone="success">
              {success}
            </Notice>
          ) : null}
          {loadError ? (
            <Notice icon="alert-circle-outline" tone="warning">
              {`${CT.refreshFailed} (${loadError})`}
            </Notice>
          ) : null}

          {/* Controparte */}
          <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
            <TouchableOpacity
              style={bookingStyles.cardRow}
              onPress={openProfile}
              disabled={!counterpart?.id}
              accessibilityRole="button"
              accessibilityLabel={`${CT.openProfile}: ${counterpartName}`}
            >
              <Avatar uri={counterpart?.avatar_url} size={52} />
              <View style={bookingStyles.cardBody}>
                <Text style={[bookingStyles.cardTitle, { color: p.text }]} numberOfLines={1}>
                  {counterpartName}
                </Text>
                <Text style={[bookingStyles.cardSubtitle, { color: p.secondary }]} numberOfLines={1}>
                  {collabRoleLabel(counterpartRole)}
                </Text>
                <View style={styles.pillWrap}>
                  <StatusPill label={statusInfo.label} tone={statusInfo.tone} />
                </View>
              </View>
              {counterpart?.id ? <Ionicons name="chevron-forward" size={18} color={p.secondary} /> : null}
            </TouchableOpacity>
            <View style={[styles.metaBlock, { borderTopColor: p.border }]}>
              <Text style={[styles.caption, { color: p.secondary }]}>
                {CT.sentOn} {formatCollabDate(collab.created_at)}
              </Text>
              {status === 'pending' && collab.expires_at ? (
                <Text style={[styles.caption, { color: theme.colors.warning }]}>
                  {CT.expiresOn} {formatCollabDate(collab.expires_at)}
                </Text>
              ) : null}
            </View>
            {counterpart?.id ? (
              <CollabActionButton
                label={CT.chat}
                icon="chatbubble-ellipses-outline"
                variant="outline"
                compact
                onPress={openChat}
              />
            ) : null}
          </View>

          {preM4 ? <Notice icon="alert-circle-outline" tone="warning">{CT.preM4}</Notice> : null}

          {isServiceBooking ? (
            renderBooking()
          ) : (
            <>
              <CollabStepIndicator guarantee={guarantee} currentStep={step} status={status} />
              {dateChange ? (
                <View style={styles.actionsBlock}>
                  <Notice icon="calendar-outline" tone={dateChangeMine ? 'info' : 'warning'}>
                    {dateChangeMine
                      ? rt('collab.datesChangePending', {
                          start: formatCollabPayDay(dateChange.start, rlocale),
                          end: formatCollabPayDay(dateChange.end, rlocale),
                        })
                      : `${rt('collab.datesChangeIncoming', {
                          start: formatCollabPayDay(dateChange.start, rlocale),
                          end: formatCollabPayDay(dateChange.end, rlocale),
                        })}\n${rt('collab.datesChangeHint')}`}
                  </Notice>
                  {!dateChangeMine ? (
                    <View style={styles.dateChangeRow}>
                      <View style={styles.flex1}>
                        <CollabActionButton
                          label={rt('collab.datesChangeAccept')}
                          icon="checkmark"
                          variant="success"
                          loading={busyKey === 'accept_dates'}
                          disabled={busy || preM4}
                          onPress={() => void runAction('accept_dates', rt('collab.datesChangeAcceptedOk'))}
                        />
                      </View>
                      <View style={styles.dateChangeGap} />
                      <View style={styles.flex1}>
                        <CollabActionButton
                          label={rt('collab.datesChangeReject')}
                          icon="close"
                          variant="outline"
                          loading={busyKey === 'reject_dates'}
                          disabled={busy || preM4}
                          onPress={() => void runAction('reject_dates', rt('collab.datesChangeRejectedOk'))}
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : null}
              {payment?.payable ? paymentCard : null}
              {renderWizard()}
              {payment && !payment.payable ? paymentCard : null}
            </>
          )}

          <CollabTimeline events={detail.eventLog} viewerRole={viewer.role} counterpartName={counterpartName} />
        </ScrollView>
      </KeyboardAvoidingView>

      <CollabImageViewerModal
        visible={!!viewerImages}
        urls={viewerImages?.urls ?? []}
        initialIndex={viewerImages?.index ?? 0}
        onClose={() => setViewerImages(null)}
      />
    </SafeAreaView>
  );
}

export default function CollabDetailScreen({ route }: ProfileScreenProps<'CollabDetail'>) {
  // key = id: aprendo un'altra collaborazione sulla stessa schermata (tocco su una push, i
  // parametri cambiano sul posto) lo stato riparte da zero, mai dati o spunte della precedente
  return <CollabDetailView key={route.params.collaborationId} collaborationId={route.params.collaborationId} />;
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  errorScroll: { flexGrow: 1, justifyContent: 'center' },
  retryWrap: { alignItems: 'center' },
  field: { marginBottom: theme.spacing.md },
  fieldLabel: {
    ...theme.typography.caption1,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  fieldValue: { ...theme.typography.subheadline },
  cardHeading: { ...theme.typography.headline, marginBottom: theme.spacing.sm },
  cardHeadingRow: { flexDirection: 'row', alignItems: 'center', marginBottom: theme.spacing.xs },
  noMb: { marginBottom: 0 },
  mb: { marginBottom: theme.spacing.md },
  body: { ...theme.typography.subheadline },
  caption: { ...theme.typography.footnote, marginTop: 2 },
  footnote: { ...theme.typography.footnote, marginTop: theme.spacing.sm, marginBottom: theme.spacing.sm },
  hintCenter: { ...theme.typography.caption1, textAlign: 'center', marginTop: theme.spacing.md },
  quote: { ...theme.typography.subheadline, fontStyle: 'italic', marginTop: theme.spacing.sm },
  pillWrap: { marginTop: 6 },
  metaBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: theme.spacing.md,
    paddingTop: theme.spacing.sm,
  },
  actionsBlock: { marginBottom: theme.spacing.md },
  dateChangeRow: { flexDirection: 'row', alignItems: 'center' },
  dateChangeGap: { width: theme.spacing.sm },
  roundRow: { flexDirection: 'row', justifyContent: 'center', marginTop: theme.spacing.sm },
  inlineLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  inlineLinkText: { ...theme.typography.subheadline, fontWeight: '600', color: theme.colors.primary.blue },
  termsBox: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginTop: theme.spacing.xs,
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: theme.spacing.sm },
  checkText: { ...theme.typography.subheadline, marginLeft: theme.spacing.sm, flex: 1 },
  execRow: { flexDirection: 'row', alignItems: 'flex-start' },
  execDot: { width: 12, height: 12, borderRadius: 6, marginTop: 5, marginRight: theme.spacing.md },
  input: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    minHeight: 90,
    padding: theme.spacing.md,
    marginTop: theme.spacing.md,
    textAlignVertical: 'top',
    ...theme.typography.subheadline,
  },
  ratingLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
});
