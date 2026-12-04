/**
 * Consegna dei contenuti da parte del creator (P5, SPEC §6.3 / §6.7 / §6.8).
 * Rotta 'CollabDelivery' (stack Profilo) registrata in navigation/revenueRoutes.tsx; aperta dal
 * dettaglio della collaborazione e dal link delle notifiche (/collaborations/<id>/delivery).
 *
 * Il creator aggiunge link (https) e screenshot (caricati su /api/upload/cloudinary) e li invia con
 * POST /api/collaborations/[id]/delivery { items } (1–20 in totale, nota ≤ 1000 caratteri): il server
 * li aggiunge a quelli già consegnati. Dopo l'invio l'host ha N giorni per confermare, poi la
 * cauzione viene rimborsata (conferma automatica).
 */

import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

import { theme } from '../../../theme';
import { useRevenueI18n, type RevenueT } from '../../../i18n/revenue';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import {
  DELIVERY_MAX_ITEMS,
  DELIVERY_MAX_NOTE,
  canSubmitCollabDelivery,
  collabPaymentErrorMessage,
  formatCollabPayDate,
  isCollabPaymentPaidLike,
  isHttpsDeliveryUrl,
  submitCollabDelivery,
  uploadCollabDeliveryScreenshot,
  type CollabDeliveryItem,
  type DeliveryItemInput,
} from '../../../services/collabPayments.service';
import CollabPaymentCard from '../../../components/collaborations/CollabPaymentCard';
import {
  EmptyState,
  Notice,
  ScreenHeader,
  SectionTitle,
  bookingStyles,
  useBookingPalette,
} from '../../bookings/bookingUi';
import { CollabActionButton } from '../collabUi';
import { useCollabPaymentData } from './useCollabPaymentData';

interface DraftItem {
  key: string;
  kind: 'link' | 'screenshot';
  url: string;
  platform: string;
  note: string;
  /** anteprima locale dello screenshot durante il caricamento */
  localUri: string | null;
  uploading: boolean;
}

let draftSeq = 0;
function nextKey(prefix: string): string {
  draftSeq += 1;
  return `${prefix}-${Date.now()}-${draftSeq}`;
}

/** JPEG ridotto (lato lungo 1600 px) per stare ben sotto il limite di upload. */
async function toJpeg(asset: ImagePicker.ImagePickerAsset): Promise<string> {
  const width = asset.width || 0;
  const height = asset.height || 0;
  const actions: ImageManipulator.Action[] = [];
  if (width > 1600 || height > 1600) {
    actions.push({ resize: width >= height ? { width: 1600 } : { height: 1600 } });
  }
  try {
    const result = await ImageManipulator.manipulateAsync(asset.uri, actions, {
      compress: 0.8,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return result.uri;
  } catch {
    return asset.uri;
  }
}

function openUrl(url: string) {
  Linking.openURL(url).catch(() => undefined);
}

export function DeliveredItems({ title, items, t }: { title: string; items: CollabDeliveryItem[]; t: RevenueT }) {
  const p = useBookingPalette();
  if (items.length === 0) return null;
  return (
    <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
      <Text style={[styles.cardTitle, { color: p.text }]}>
        {title} ({items.length})
      </Text>
      {items.map((it, i) => (
        <TouchableOpacity
          key={`${it.id}-${i}`}
          style={[styles.itemRow, i > 0 ? { borderTopColor: p.border, borderTopWidth: StyleSheet.hairlineWidth } : null]}
          onPress={() => openUrl(it.url)}
          accessibilityRole="link"
          accessibilityLabel={`${it.kind === 'screenshot' ? t('collab.screenshot') : t('collab.link')} ${i + 1}`}
        >
          {it.kind === 'screenshot' ? (
            <Image source={{ uri: it.url }} style={[styles.itemThumb, { borderColor: p.border }]} contentFit="cover" />
          ) : (
            <View style={[styles.itemIcon, { borderColor: p.border }]}>
              <Ionicons name="link-outline" size={20} color={theme.colors.primary.blue} />
            </View>
          )}
          <View style={styles.flex1}>
            <Text style={[styles.itemKind, { color: p.secondary }]}>
              {it.kind === 'screenshot' ? t('collab.screenshot') : t('collab.link')}
              {it.platform ? ` · ${it.platform}` : ''}
            </Text>
            {it.kind === 'link' ? (
              <Text style={[styles.itemUrl, { color: theme.colors.primary.blue }]} numberOfLines={2}>
                {it.url}
              </Text>
            ) : null}
            {it.note ? (
              <Text style={[styles.itemNote, { color: p.text }]} numberOfLines={4}>
                {it.note}
              </Text>
            ) : null}
          </View>
          <Ionicons name="open-outline" size={16} color={p.secondary} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

export default function CollabDeliveryScreen({ navigation, route }: RevenueScreenProps<'CollabDelivery'>) {
  const { t, locale } = useRevenueI18n();
  const p = useBookingPalette();
  const collabId = route.params.collaborationId;
  const { data, loading, refreshing, error, reload } = useCollabPaymentData(collabId, true);
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [picking, setPicking] = useState(false);

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  const payment = data?.payment ?? null;
  const side = data?.side ?? null;
  const existing = data?.items ?? [];
  const remaining = Math.max(0, DELIVERY_MAX_ITEMS - existing.length - drafts.length);
  const anyUploading = drafts.some((d) => d.uploading);

  const updateDraft = (key: string, patch: Partial<DraftItem>) => {
    setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  };
  const removeDraft = (key: string) => {
    setDrafts((prev) => prev.filter((d) => d.key !== key));
  };

  const addLink = () => {
    setFormError(null);
    setSent(false);
    if (remaining <= 0) {
      setFormError(t('collab.errTooMany', { max: DELIVERY_MAX_ITEMS }));
      return;
    }
    setDrafts((prev) => [
      ...prev,
      { key: nextKey('link'), kind: 'link', url: '', platform: '', note: '', localUri: null, uploading: false },
    ]);
  };

  const addScreenshots = async () => {
    if (picking || sending) return;
    setFormError(null);
    setSent(false);
    if (remaining <= 0) {
      setFormError(t('collab.errTooMany', { max: DELIVERY_MAX_ITEMS }));
      return;
    }
    let assets: ImagePicker.ImagePickerAsset[] = [];
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        quality: 0.9,
        // iOS: formato compatibile (JPEG) invece dell'HEIC originale
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      assets = result.canceled ? [] : result.assets.slice(0, remaining);
    } catch {
      Alert.alert(t('collab.deliveryScreenTitle'), t('collab.pickerError'));
      return;
    } finally {
      setPicking(false);
    }
    if (assets.length === 0) return;

    const added: DraftItem[] = assets.map((a): DraftItem => ({
      key: nextKey('shot'),
      kind: 'screenshot',
      url: '',
      platform: '',
      note: '',
      localUri: a.uri,
      uploading: true,
    }));
    setDrafts((prev) => [...prev, ...added]);

    for (let i = 0; i < assets.length; i += 1) {
      const draft = added[i];
      try {
        const jpeg = await toJpeg(assets[i]);
        const url = await uploadCollabDeliveryScreenshot(jpeg, {
          mimeType: 'image/jpeg',
          fileName: `delivery-${Date.now()}-${i + 1}.jpg`,
        });
        updateDraft(draft.key, { url, uploading: false });
      } catch {
        removeDraft(draft.key);
        setFormError(t('collab.errUpload'));
      }
    }
  };

  const submit = async () => {
    if (sending || anyUploading) return;
    setFormError(null);
    setSent(false);
    if (drafts.length === 0) {
      setFormError(t('collab.errEmpty'));
      return;
    }
    if (existing.length + drafts.length > DELIVERY_MAX_ITEMS) {
      setFormError(t('collab.errTooMany', { max: DELIVERY_MAX_ITEMS }));
      return;
    }
    const items: DeliveryItemInput[] = [];
    for (const d of drafts) {
      const url = d.url.trim();
      if (!isHttpsDeliveryUrl(url)) {
        setFormError(d.kind === 'link' ? t('collab.errLinkHttps') : t('collab.errUpload'));
        return;
      }
      const note = d.note.trim();
      if (note.length > DELIVERY_MAX_NOTE) {
        setFormError(t('collab.errNoteTooLong', { max: DELIVERY_MAX_NOTE }));
        return;
      }
      const platform = d.platform.trim().slice(0, 40);
      items.push({
        kind: d.kind,
        url,
        ...(d.kind === 'link' && platform ? { platform } : {}),
        ...(note ? { note } : {}),
      });
    }
    setSending(true);
    try {
      await submitCollabDelivery(collabId, items);
      setDrafts([]);
      setSent(true);
      await reload('silent');
    } catch (err) {
      setFormError(collabPaymentErrorMessage(err, t));
    } finally {
      setSending(false);
    }
  };

  let content: React.ReactNode;
  if (loading && !data) {
    content = (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={theme.colors.primary.blue} />
      </View>
    );
  } else if (error && !data) {
    content = (
      <>
        <EmptyState icon="alert-circle-outline" text={error} />
        <CollabActionButton label={t('common.retry')} icon="refresh" variant="outline" onPress={() => void reload('initial')} />
      </>
    );
  } else if (!payment || payment.depositCents <= 0) {
    // senza cauzione non c'è consegna da tracciare (come DeliveryForm del sito)
    content = <EmptyState icon="shield-checkmark-outline" text={t('collab.notAvailable')} />;
  } else if (side !== 'creator') {
    content = (
      <>
        <EmptyState icon="person-outline" text={t('collab.onlyCreator')} />
        {side === 'host' ? (
          <CollabActionButton
            label={t('collab.reviewDelivery')}
            icon="checkmark-done-outline"
            onPress={() => navigation.replace('CollabDeliveryReview', { collaborationId: collabId })}
          />
        ) : null}
      </>
    );
  } else if (!isCollabPaymentPaidLike(payment)) {
    // non ancora pagata: si mostra il riquadro del pagamento con il link al pagamento
    content = (
      <CollabPaymentCard
        payment={payment}
        side={side}
        onPay={payment.payable ? () => navigation.replace('CollabPayment', { collaborationId: collabId }) : undefined}
      />
    );
  } else {
    const canSubmit = canSubmitCollabDelivery(payment);
    const deadline = payment.deliveryDeadlineAt;
    const deadlinePassed = !!deadline && new Date(deadline).getTime() < Date.now();
    content = (
      <>
        {sent ? (
          <Notice tone="success" icon="checkmark-circle-outline">
            {t('collab.deliverySent')}
          </Notice>
        ) : null}

        <View style={[bookingStyles.card, { backgroundColor: p.card }]}>
          <Text style={[styles.body, { color: p.text }]}>
            {t('collab.deliveryIntro', { autoConfirmDays: payment.autoConfirmDays > 0 ? payment.autoConfirmDays : 7 })}
          </Text>
          {canSubmit && deadline ? (
            <View style={styles.line}>
              <Ionicons
                name="calendar-outline"
                size={16}
                color={deadlinePassed ? theme.colors.error : theme.colors.warning}
                style={styles.lineIcon}
              />
              <Text style={[styles.lineText, { color: deadlinePassed ? theme.colors.error : p.text }]}>
                {deadlinePassed
                  ? t('collab.deliveryDeadlinePassed')
                  : t('collab.deliveryDeadlineLine', { deadline: formatCollabPayDate(deadline, locale) })}
              </Text>
            </View>
          ) : null}
        </View>

        {payment.deliveryStatus === 'disputed' ? (
          <Notice tone="error" icon="chatbubble-ellipses-outline">
            {payment.disputeReason
              ? `${t('collab.deliveryResubmitHint')}\n${t('collab.disputeReason', { reason: payment.disputeReason })}`
              : t('collab.deliveryResubmitHint')}
          </Notice>
        ) : null}
        {payment.deliveryStatus === 'submitted' ? (
          <Notice tone="info" icon="hourglass-outline">
            {t('collab.deliveryWaitingHost', { date: formatCollabPayDate(payment.autoConfirmAt, locale) })}
          </Notice>
        ) : null}
        {payment.adminReviewRequired ? (
          <Notice tone="info" icon="people-outline">
            {t('collab.adminReview')}
          </Notice>
        ) : null}
        {!canSubmit && payment.deliveryStatus !== 'submitted' ? (
          <Notice tone="neutral" icon="lock-closed-outline">
            {t('collab.deliveryClosed')}
          </Notice>
        ) : null}

        <DeliveredItems title={t('collab.deliveryAlready')} items={existing} t={t} />

        {canSubmit ? (
          <>
            <SectionTitle>{t('collab.deliveryNew')}</SectionTitle>
            {drafts.map((d) => (
              <View key={d.key} style={[bookingStyles.card, { backgroundColor: p.card }]}>
                <View style={styles.draftTop}>
                  <Ionicons
                    name={d.kind === 'link' ? 'link-outline' : 'image-outline'}
                    size={18}
                    color={theme.colors.primary.blue}
                    style={styles.lineIcon}
                  />
                  <Text style={[styles.draftKind, { color: p.text }]}>
                    {d.kind === 'link' ? t('collab.link') : t('collab.screenshot')}
                  </Text>
                  <TouchableOpacity
                    onPress={() => removeDraft(d.key)}
                    disabled={sending || d.uploading}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={t('collab.remove')}
                  >
                    <Ionicons name="trash-outline" size={18} color={theme.colors.error} />
                  </TouchableOpacity>
                </View>

                {d.kind === 'screenshot' ? (
                  <View style={styles.shotRow}>
                    {d.localUri || d.url ? (
                      <Image
                        source={{ uri: d.url || d.localUri || '' }}
                        style={[styles.shotThumb, { borderColor: p.border }]}
                        contentFit="cover"
                      />
                    ) : null}
                    {d.uploading ? (
                      <View style={styles.uploadingRow}>
                        <ActivityIndicator size="small" color={theme.colors.primary.blue} />
                        <Text style={[styles.lineText, { color: p.secondary, marginLeft: 6 }]}>{t('collab.uploading')}</Text>
                      </View>
                    ) : null}
                  </View>
                ) : (
                  <>
                    <Text style={[styles.label, { color: p.secondary }]}>{t('collab.linkLabel')}</Text>
                    <TextInput
                      value={d.url}
                      onChangeText={(v) => updateDraft(d.key, { url: v })}
                      placeholder={t('collab.linkPlaceholder')}
                      placeholderTextColor={p.secondary}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      maxLength={2048}
                      editable={!sending}
                      style={[styles.input, { color: p.text, borderColor: p.border }]}
                    />
                    <Text style={[styles.label, { color: p.secondary }]}>{t('collab.platformLabel')}</Text>
                    <TextInput
                      value={d.platform}
                      onChangeText={(v) => updateDraft(d.key, { platform: v })}
                      placeholder={t('collab.platformPlaceholder')}
                      placeholderTextColor={p.secondary}
                      maxLength={40}
                      editable={!sending}
                      style={[styles.input, { color: p.text, borderColor: p.border }]}
                    />
                  </>
                )}

                <Text style={[styles.label, { color: p.secondary }]}>{t('collab.noteLabel')}</Text>
                <TextInput
                  value={d.note}
                  onChangeText={(v) => updateDraft(d.key, { note: v })}
                  multiline
                  maxLength={DELIVERY_MAX_NOTE}
                  editable={!sending}
                  style={[styles.input, styles.inputMultiline, { color: p.text, borderColor: p.border }]}
                />
              </View>
            ))}

            <View style={styles.addRow}>
              <View style={styles.flex1}>
                <CollabActionButton
                  label={t('collab.addLink')}
                  icon="link-outline"
                  variant="outline"
                  onPress={addLink}
                  disabled={sending || remaining <= 0}
                />
              </View>
              <View style={styles.gap} />
              <View style={styles.flex1}>
                <CollabActionButton
                  label={t('collab.addScreenshot')}
                  icon="images-outline"
                  variant="outline"
                  onPress={() => void addScreenshots()}
                  disabled={sending || remaining <= 0}
                  loading={picking}
                />
              </View>
            </View>
            <Text style={[styles.counter, { color: p.secondary }]}>
              {existing.length + drafts.length}/{DELIVERY_MAX_ITEMS}
            </Text>

            {formError ? <Text style={[styles.error, { color: theme.colors.error }]}>{formError}</Text> : null}

            <CollabActionButton
              label={t('collab.submitDelivery')}
              icon="send-outline"
              onPress={() => void submit()}
              loading={sending}
              disabled={sending || anyUploading || drafts.length === 0}
            />
          </>
        ) : formError ? (
          <Text style={[styles.error, { color: theme.colors.error }]}>{formError}</Text>
        ) : null}

        <View style={styles.cardGap} />
        <CollabPaymentCard payment={payment} side={side} />
      </>
    );
  }

  return (
    <SafeAreaView style={[bookingStyles.container, { backgroundColor: p.bg }]} edges={['top']}>
      <ScreenHeader title={t('collab.deliveryScreenTitle')} onBack={goBack} />
      <ScrollView
        contentContainerStyle={bookingStyles.scroll}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload('refresh')} />}
      >
        {content}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  gap: { width: theme.spacing.sm },
  cardGap: { height: theme.spacing.md },
  loading: { paddingVertical: theme.spacing['4xl'], alignItems: 'center' },
  cardTitle: { ...theme.typography.headline, marginBottom: theme.spacing.xs },
  body: { ...theme.typography.subheadline },
  line: { flexDirection: 'row', alignItems: 'flex-start', marginTop: theme.spacing.sm },
  lineIcon: { marginRight: 6, marginTop: 1 },
  lineText: { ...theme.typography.footnote, flex: 1, fontWeight: '600' },
  itemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: theme.spacing.sm, gap: theme.spacing.md },
  itemThumb: { width: 52, height: 52, borderRadius: theme.borderRadius.md, borderWidth: 1 },
  itemIcon: {
    width: 52,
    height: 52,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemKind: { ...theme.typography.caption1, fontWeight: '600' },
  itemUrl: { ...theme.typography.footnote, marginTop: 2 },
  itemNote: { ...theme.typography.footnote, marginTop: 2 },
  draftTop: { flexDirection: 'row', alignItems: 'center', marginBottom: theme.spacing.xs },
  draftKind: { ...theme.typography.headline, flex: 1 },
  shotRow: { flexDirection: 'row', alignItems: 'center', marginTop: theme.spacing.xs },
  shotThumb: { width: 72, height: 96, borderRadius: theme.borderRadius.md, borderWidth: 1, marginRight: theme.spacing.md },
  uploadingRow: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  label: { ...theme.typography.caption1, fontWeight: '600', marginTop: theme.spacing.sm, marginBottom: 4 },
  input: {
    ...theme.typography.subheadline,
    borderWidth: 1,
    borderRadius: theme.borderRadius.lg,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  inputMultiline: { minHeight: 72, textAlignVertical: 'top' },
  addRow: { flexDirection: 'row', alignItems: 'center' },
  counter: { ...theme.typography.caption1, textAlign: 'right', marginTop: theme.spacing.xs },
  error: { ...theme.typography.footnote, marginTop: theme.spacing.sm },
});
