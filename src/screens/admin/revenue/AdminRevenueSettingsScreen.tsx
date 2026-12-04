/**
 * Admin › Ricavi · Impostazioni (P9, SPEC §9.1–9.2), rotta 'AdminRevenueSettings'.
 *
 * Editor guidato dal registro (GET/PUT /api/admin/revenue/settings):
 *  - ogni modifica passa da una bozza locale; "Rivedi e salva" apre il riepilogo con, per
 *    ciascuna, Subito / Programma (gli aumenti di prezzo solo Programma, data ≥ oggi + 15 giorni);
 *  - ⚑ (modifica di prezzo): nota obbligatoria + conferma;
 *  - versione ottimistica: una modifica concorrente (es. dal sito) → 409 VERSION_CONFLICT → Ricarica;
 *    NOTICE_REQUIRED → la chiave passa a Programma e la data si sposta al primo giorno utile;
 *    flow_not_available → "Il flusso non è ancora disponibile";
 *  - modifiche programmate con "Annulla programmazione" (DELETE /settings/scheduled/[key]);
 *  - avviso legale (P10 POST /api/legal/notice), poi gli interruttori di lancio restituiti in
 *    response.schedule vengono proposti già pronti per response.schedule.effectiveAt.
 * Il server rivalida tutto (tipo, intervallo, preavviso, funzionalità) e scrive una riga di
 * registro per chiave.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { theme } from '../../../theme';
import type { RevenueScreenProps } from '../../../types/navigation.revenue';
import {
  cancelRevenueSchedule,
  errorMessage,
  getRevenueSettings,
  isAbortError,
  putRevenueSettings,
  revenueErrorInfo,
  sendLegalNotice,
  type AdminCapabilityName,
  type AdminScheduledItem,
  type AdminSettingItem,
  type AdminSettingsPayload,
} from '../../../services/admin.service';
import {
  AdminBadge,
  AdminButton,
  AdminError,
  AdminGroupTitle,
  AdminLoading,
  AdminNotice,
  AdminScreen,
  AdminSearchBar,
  AdminSection,
  AdminSegmented,
  useAdminPalette,
  useIsAdmin,
} from '../components/AdminUI';
import {
  MetaLine,
  NoteActionModal,
  RevenueField,
  RevenueModal,
  RevenueSwitchRow,
  draftFromValue,
  isSettingRaise,
  jsonEqual,
  nextRomeMidnightAfter,
  parseSettingDraft,
  revenueStyles,
  romeDateInput,
  romeMidnightFromInput,
  settingValueText,
  shiftDateInput,
  useRevenueAdmin,
  type RevenueAdminText,
  type SettingDraft,
} from './revenueAdminUi';

interface PendingChange {
  item: AdminSettingItem;
  value: unknown;
  raise: boolean;
}

interface ReviewState {
  changes: PendingChange[];
  scheduleKeys: string[];
  /** Giorno di entrata in vigore "gg/mm/aaaa" (mezzanotte, ora italiana) */
  dateText: string;
  /** Istante esatto proposto dall'avviso legale (finché non si cambia la data) */
  exactIso: string | null;
  note: string;
  confirmed: boolean;
  submitting: boolean;
  error: string | null;
  conflict: boolean;
  /** Messaggio informativo in testa (es. avviso legale appena inviato) */
  info: string | null;
}

interface EditState {
  item: AdminSettingItem;
  draft: SettingDraft;
  error: string | null;
}

interface NoticeState {
  dateText: string;
  summary: string;
  confirmed: boolean;
  submitting: boolean;
  error: string | null;
}

/** La chiave non si può modificare finché manca una funzionalità richiesta (stessa regola del sito). */
function isLocked(item: AdminSettingItem): boolean {
  return !item.available && (item.requiresWhen === 'change' || item.value !== true);
}

function keyboardFor(item: AdminSettingItem): 'decimal-pad' | 'numbers-and-punctuation' | 'default' {
  if (item.type === 'cents' || item.type === 'percent') return 'decimal-pad';
  if (item.type === 'int') return 'numbers-and-punctuation';
  return 'default';
}

export default function AdminRevenueSettingsScreen(_props: RevenueScreenProps<'AdminRevenueSettings'>) {
  const p = useAdminPalette();
  const isAdmin = useIsAdmin();
  const insets = useSafeAreaInsets();
  const text = useRevenueAdmin();
  const { t, localized, dateTime } = text;

  const [data, setData] = useState<AdminSettingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Valori nuovi già validati, per chiave */
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  const [query, setQuery] = useState('');
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());
  const [edit, setEdit] = useState<EditState | null>(null);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [cancelKey, setCancelKey] = useState<string | null>(null);

  const mounted = useRef(true);
  const tRef = useRef(t);
  tRef.current = t;
  const reviewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (reviewTimer.current) clearTimeout(reviewTimer.current);
    };
  }, []);

  const load = useCallback(
    async (mode: 'initial' | 'refresh' | 'silent' = 'initial'): Promise<AdminSettingsPayload | null> => {
      if (!isAdmin) {
        setLoading(false);
        return null;
      }
      if (mode === 'refresh') setRefreshing(true);
      else if (mode === 'initial') setLoading(true);
      setLoadError(null);
      try {
        const payload = await getRevenueSettings();
        if (!mounted.current) return null;
        setData(payload);
        return payload;
      } catch (err) {
        if (mounted.current && !isAbortError(err)) setLoadError(errorMessage(err, tRef.current('admin.error')));
        return null;
      } finally {
        if (mounted.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [isAdmin]
  );

  useEffect(() => {
    void load('initial');
  }, [load]);

  const byKey = useMemo(() => {
    const m = new Map<string, AdminSettingItem>();
    for (const s of data?.settings ?? []) m.set(s.key, s);
    return m;
  }, [data]);

  const pendingChanges: PendingChange[] = useMemo(() => {
    const out: PendingChange[] = [];
    for (const [key, value] of Object.entries(drafts)) {
      const item = byKey.get(key);
      if (!item || jsonEqual(value, item.value)) continue;
      out.push({ item, value, raise: isSettingRaise(item.raiseDirection, item.value, value) });
    }
    return out;
  }, [drafts, byKey]);

  const defaultDateText = (payload: AdminSettingsPayload) => romeDateInput(nextRomeMidnightAfter(payload.earliestScheduleAt));

  // ── Modifica di una chiave ────────────────────────────────────────────────
  const openEdit = (item: AdminSettingItem) => {
    const start = Object.prototype.hasOwnProperty.call(drafts, item.key) ? drafts[item.key] : item.value;
    setEdit({ item, draft: draftFromValue(item.type, start), error: null });
  };

  const applyEdit = () => {
    if (!edit) return;
    const r = parseSettingDraft(edit.item, edit.draft, t);
    if (!r.ok) {
      setEdit({ ...edit, error: r.error });
      return;
    }
    const key = edit.item.key;
    setDrafts((prev) => {
      const next = { ...prev };
      if (jsonEqual(r.value, edit.item.value)) delete next[key];
      else next[key] = r.value;
      return next;
    });
    setEdit(null);
  };

  const resetEdit = () => {
    if (!edit) return;
    const key = edit.item.key;
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setEdit(null);
  };

  // ── Riepilogo e salvataggio ───────────────────────────────────────────────
  const openReview = (changes: PendingChange[]) => {
    if (!data || changes.length === 0) return;
    setReview({
      changes,
      scheduleKeys: changes.filter((c) => c.raise).map((c) => c.item.key),
      dateText: defaultDateText(data),
      exactIso: null,
      note: '',
      confirmed: false,
      submitting: false,
      error: null,
      conflict: false,
      info: null,
    });
  };

  const submitReview = async () => {
    if (!data || !review) return;
    const priceChanging = review.changes.some((c) => c.item.priceChanging);
    const note = review.note.trim();
    if (priceChanging && note.length < 3) {
      setReview({ ...review, error: t('admin.noteRequiredPrice') });
      return;
    }
    if (priceChanging && !review.confirmed) {
      setReview({ ...review, error: t('admin.confirmRequired') });
      return;
    }
    let effectiveIso: string | null = null;
    if (review.scheduleKeys.length > 0) {
      effectiveIso = review.exactIso ?? romeMidnightFromInput(review.dateText);
      if (!effectiveIso || new Date(effectiveIso).getTime() <= Date.now()) {
        setReview({ ...review, error: t('admin.scheduleRequired') });
        return;
      }
      const scheduledRaise = review.changes.some((c) => c.raise && review.scheduleKeys.includes(c.item.key));
      if (scheduledRaise && new Date(effectiveIso).getTime() < new Date(data.earliestScheduleAt).getTime()) {
        setReview({ ...review, error: t('admin.scheduleTooSoon', { date: dateTime(data.earliestScheduleAt) }) });
        return;
      }
    }

    setReview({ ...review, submitting: true, error: null });
    try {
      const res = await putRevenueSettings({
        expectedVersion: data.version,
        note: note || null,
        changes: review.changes.map((c) => ({
          key: c.item.key,
          value: c.value,
          effectiveAt: review.scheduleKeys.includes(c.item.key) ? effectiveIso : null,
        })),
      });
      if (!mounted.current) return;
      setData(res.settings);
      setDrafts({});
      setReview(null);
      Alert.alert(
        res.scheduled.length > 0 ? t('admin.scheduledToast') : t('admin.saved'),
        t('admin.savedSummary', { changed: res.changed.length, scheduled: res.scheduled.length })
      );
    } catch (err) {
      if (!mounted.current) return;
      let message = errorMessage(err, t('admin.error'));
      let conflict = false;
      let scheduleKeys = review.scheduleKeys;
      let dateText = review.dateText;
      let exactIso = review.exactIso;
      const info = revenueErrorInfo(err);
      if (info) {
        const key = typeof info.extra.key === 'string' ? info.extra.key : null;
        const keyLabel = key ? localized(byKey.get(key)?.label) : '';
        const prefix = keyLabel ? `${keyLabel}: ` : '';
        if (info.code === 'VERSION_CONFLICT') {
          conflict = true;
          message = t('admin.versionConflict');
        } else if (info.code === 'NOTICE_REQUIRED') {
          const earliest = typeof info.extra.earliest === 'string' ? info.extra.earliest : data.earliestScheduleAt;
          message = `${prefix}${t('admin.noticeRequired', { date: dateTime(earliest) })}`;
          if (key && !scheduleKeys.includes(key)) scheduleKeys = [...scheduleKeys, key];
          const currentIso = exactIso ?? romeMidnightFromInput(dateText);
          if (!currentIso || new Date(currentIso).getTime() < new Date(earliest).getTime()) {
            dateText = romeDateInput(nextRomeMidnightAfter(earliest));
            exactIso = null;
          }
        } else if (info.code === 'flow_not_available') {
          message = `${prefix}${t('admin.flowNotAvailableSwitch')}`;
        }
        if (info.extra.partial) {
          conflict = true;
          message = `${message} ${t('admin.partial')}`;
        }
      }
      setReview({ ...review, submitting: false, error: message, conflict, scheduleKeys, dateText, exactIso });
    }
  };

  const reloadAfterConflict = async () => {
    setReview(null);
    setDrafts({});
    await load('silent');
  };

  // ── Avviso legale (P10) ───────────────────────────────────────────────────
  const openNotice = () => {
    if (!data) return;
    setNotice({ dateText: defaultDateText(data), summary: '', confirmed: false, submitting: false, error: null });
  };

  const submitNotice = async () => {
    if (!data || !notice) return;
    const effectiveIso = romeMidnightFromInput(notice.dateText);
    const summary = notice.summary.trim();
    if (!effectiveIso || new Date(effectiveIso).getTime() < new Date(data.earliestScheduleAt).getTime()) {
      setNotice({ ...notice, error: t('admin.legalTooSoon', { date: dateTime(data.earliestScheduleAt) }) });
      return;
    }
    if (summary.length < 10 || summary.length > 2000) {
      setNotice({ ...notice, error: t('admin.legalSummaryInvalid') });
      return;
    }
    if (!notice.confirmed) {
      setNotice({ ...notice, error: t('admin.confirmNeeded') });
      return;
    }
    setNotice({ ...notice, submitting: true, error: null });
    try {
      const res = await sendLegalNotice({ effectiveAt: effectiveIso, summary });
      if (!mounted.current) return;
      setNotice(null);
      const sentText = `${t('admin.legalSent', { sent: res.emails.sent, recipients: res.emails.recipients })}. ${t('admin.legalScheduleNow')}`;
      const fresh = await load('silent');
      if (!fresh || !mounted.current) {
        Alert.alert(t('admin.legalSent', { sent: res.emails.sent, recipients: res.emails.recipients }));
        return;
      }
      // Interruttori di lancio (response.schedule) pronti per la data dell'avviso
      const nextDrafts: Record<string, unknown> = {};
      const changes: PendingChange[] = [];
      for (const key of res.schedule.keys) {
        const item = fresh.settings.find((s) => s.key === key);
        if (!item || item.type !== 'bool' || item.value === true || item.readOnly) continue;
        nextDrafts[key] = true;
        changes.push({ item, value: true, raise: isSettingRaise(item.raiseDirection, item.value, true) });
      }
      setDrafts(nextDrafts);
      if (changes.length === 0) {
        Alert.alert(t('admin.legalSent', { sent: res.emails.sent, recipients: res.emails.recipients }));
        return;
      }
      const nextReview: ReviewState = {
        changes,
        scheduleKeys: changes.map((c) => c.item.key),
        dateText: romeDateInput(res.schedule.effectiveAt),
        exactIso: res.schedule.effectiveAt,
        note: summary.slice(0, 500),
        confirmed: false,
        submitting: false,
        error: null,
        conflict: false,
        info: sentText,
      };
      // Un modale alla volta: si apre il riepilogo dopo la chiusura di quello dell'avviso
      reviewTimer.current = setTimeout(() => {
        if (mounted.current) setReview(nextReview);
      }, 450);
    } catch (err) {
      if (!mounted.current) return;
      const info = revenueErrorInfo(err);
      let message = errorMessage(err, t('admin.error'));
      if (info?.code === 'NOTICE_REQUIRED' && typeof info.extra.earliest === 'string') {
        message = t('admin.legalTooSoon', { date: dateTime(info.extra.earliest) });
      } else if (info?.code === 'already_handled') {
        message = t('admin.legalAlreadySent');
      } else if (info?.code === 'VERSION_CONFLICT') {
        message = t('admin.versionConflict');
      } else if (info?.code === 'flow_not_available') {
        message = t('admin.flowNotAvailable');
      }
      setNotice({ ...notice, submitting: false, error: message });
    }
  };

  // ── Annulla programmazione ────────────────────────────────────────────────
  const confirmCancel = async (note: string): Promise<string | null> => {
    if (!data || !cancelKey) return null;
    try {
      const res = await cancelRevenueSchedule(cancelKey, { note: note || null, expectedVersion: data.version });
      if (!mounted.current) return null;
      setData(res.settings);
      setCancelKey(null);
      Alert.alert(t('admin.scheduleCancelled'));
      return null;
    } catch (err) {
      const info = revenueErrorInfo(err);
      if (info?.code === 'VERSION_CONFLICT') {
        void load('silent');
        return t('admin.versionConflict');
      }
      return errorMessage(err, t('admin.error'));
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  const q = query.trim().toLowerCase();
  const matches = (s: AdminSettingItem) =>
    !q || s.key.toLowerCase().includes(q) || s.label.it.toLowerCase().includes(q) || s.label.en.toLowerCase().includes(q);

  const toggleGroup = (id: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const footer =
    data && pendingChanges.length > 0 ? (
      <View
        style={[
          styles.footer,
          { backgroundColor: p.bg, borderTopColor: p.border, paddingBottom: Math.max(insets.bottom, theme.spacing.md) },
        ]}
      >
        <Text style={[styles.footerText, { color: p.text }]}>{t('admin.changesCount', { count: pendingChanges.length })}</Text>
        <View style={revenueStyles.row}>
          <AdminButton
            label={t('admin.discard')}
            icon="arrow-undo-outline"
            size="sm"
            variant="soft"
            tone="neutral"
            onPress={() => setDrafts({})}
            style={revenueStyles.flex}
          />
          <AdminButton
            label={t('admin.review')}
            icon="checkmark-done-outline"
            size="sm"
            onPress={() => openReview(pendingChanges)}
            disabled={data.fallback}
            style={revenueStyles.flex}
          />
        </View>
      </View>
    ) : undefined;

  return (
    <AdminScreen
      title={t('admin.settingsTitle')}
      subtitle={data ? t('admin.settingsVersion', { version: data.version }) : undefined}
      onRefresh={() => load('refresh')}
      refreshing={refreshing}
      footer={footer}
    >
      {loading && !data ? <AdminLoading /> : null}
      {loadError && !data ? <AdminError message={loadError} onRetry={() => void load('initial')} /> : null}

      {data ? (
        <>
          {data.fallback ? <AdminNotice tone="error">{t('admin.settingsFallback')}</AdminNotice> : null}
          {loadError ? <AdminNotice tone="warning">{loadError}</AdminNotice> : null}

          <AdminSection title={t('admin.capabilities')} icon="hardware-chip-outline">
            <View style={styles.wrap}>
              {(Object.keys(data.capabilities) as AdminCapabilityName[]).map((name) => (
                <AdminBadge
                  key={name}
                  label={`${data.capabilities[name] ? '●' : '○'} ${text.label('cap', name)}`}
                  tone={data.capabilities[name] ? 'success' : 'neutral'}
                />
              ))}
            </View>
          </AdminSection>

          <LegalNoticeCard data={data} text={text} onSend={openNotice} />

          <AdminGroupTitle>{t('admin.scheduledTitle')}</AdminGroupTitle>
          <AdminSection>
            {data.scheduled.length === 0 ? (
              <Text style={[styles.muted, { color: p.secondary }]}>{t('admin.scheduledEmpty')}</Text>
            ) : (
              data.scheduled.map((s, idx) => (
                <ScheduledRow
                  key={s.key}
                  item={s}
                  options={byKey.get(s.key)?.options ?? null}
                  text={text}
                  disabled={data.fallback}
                  last={idx === data.scheduled.length - 1}
                  onCancel={() => setCancelKey(s.key)}
                />
              ))
            )}
          </AdminSection>

          <AdminSearchBar value={query} onChangeText={setQuery} placeholder={t('admin.settingsSearch')} style={styles.search} />

          {data.groups.map((group) => {
            const items = data.settings.filter((s) => s.group === group.id && matches(s));
            if (items.length === 0) return null;
            const open = q ? true : openGroups.has(group.id);
            const edited = items.filter((s) => pendingChanges.some((c) => c.item.key === s.key)).length;
            return (
              <View key={group.id}>
                <TouchableOpacity activeOpacity={0.7} onPress={() => toggleGroup(group.id)} style={styles.groupHeader}>
                  <Text style={[styles.groupTitle, { color: p.text }]}>{localized(group.label)}</Text>
                  <View style={revenueStyles.row}>
                    {edited > 0 ? <AdminBadge label={String(edited)} tone="primary" /> : null}
                    <Text style={[styles.muted, { color: p.secondary }]}>{items.length}</Text>
                    <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={p.tertiary} />
                  </View>
                </TouchableOpacity>
                {open ? (
                  <AdminSection>
                    {items.map((item, idx) => (
                      <SettingRow
                        key={item.key}
                        item={item}
                        draftValue={pendingChanges.find((c) => c.item.key === item.key)?.value}
                        hasDraft={pendingChanges.some((c) => c.item.key === item.key)}
                        disabled={data.fallback}
                        text={text}
                        last={idx === items.length - 1}
                        onEdit={() => openEdit(item)}
                        onCancelSchedule={() => setCancelKey(item.key)}
                      />
                    ))}
                  </AdminSection>
                ) : null}
              </View>
            );
          })}
          <View style={styles.bottomSpace} />
        </>
      ) : null}

      {/* Modifica di una chiave */}
      <RevenueModal
        visible={edit !== null}
        title={edit ? localized(edit.item.label) : ''}
        message={edit ? localized(edit.item.help) || null : null}
        error={edit?.error ?? null}
        confirmLabel={t('admin.keepChange')}
        cancelLabel={t('admin.cancel')}
        onConfirm={applyEdit}
        onCancel={() => setEdit(null)}
      >
        {edit ? (
          <>
            <Text style={[revenueStyles.small, revenueStyles.mono, { color: p.tertiary }]}>{edit.item.key}</Text>
            <MetaLine>
              {t('admin.current')}: {settingValueText(edit.item, edit.item.value, text)} · {t('admin.defaultValue')}:{' '}
              {settingValueText(edit.item, edit.item.defaultValue, text)}
            </MetaLine>
            {edit.item.raiseDirection ? <MetaLine tone="warning">{t('admin.raiseNeedsNotice')}</MetaLine> : null}
            <SettingEditor
              item={edit.item}
              draft={edit.draft}
              text={text}
              onChange={(draft) => setEdit({ ...edit, draft, error: null })}
            />
            {Object.prototype.hasOwnProperty.call(drafts, edit.item.key) ? (
              <AdminButton
                label={t('admin.reset')}
                icon="arrow-undo-outline"
                size="sm"
                variant="soft"
                tone="neutral"
                onPress={resetEdit}
                style={styles.resetBtn}
              />
            ) : null}
          </>
        ) : null}
      </RevenueModal>

      {/* Riepilogo e conferma */}
      <RevenueModal
        visible={review !== null}
        title={t('admin.reviewTitle')}
        message={data ? t('admin.reviewDesc', { days: data.noticeDays }) : null}
        error={review?.error ?? null}
        errorAction={review?.conflict ? { label: t('admin.reload'), onPress: () => void reloadAfterConflict() } : null}
        confirmLabel={review && review.scheduleKeys.length > 0 ? t('admin.schedule') : t('admin.save')}
        cancelLabel={t('admin.cancel')}
        loading={review?.submitting}
        confirmDisabled={review?.conflict}
        onConfirm={() => void submitReview()}
        onCancel={() => (review?.submitting ? undefined : setReview(null))}
      >
        {review && data ? (
          <ReviewBody review={review} data={data} text={text} onChange={(r) => setReview(r)} />
        ) : null}
      </RevenueModal>

      {/* Avviso legale */}
      <RevenueModal
        visible={notice !== null}
        title={t('admin.legalSend')}
        message={t('admin.legalDesc')}
        error={notice?.error ?? null}
        confirmLabel={t('admin.legalSend')}
        cancelLabel={t('admin.cancel')}
        loading={notice?.submitting}
        onConfirm={() => void submitNotice()}
        onCancel={() => (notice?.submitting ? undefined : setNotice(null))}
      >
        {notice && data ? (
          <>
            <DateStepper
              label={t('admin.legalEffectiveAt')}
              value={notice.dateText}
              text={text}
              onChange={(dateText) => setNotice({ ...notice, dateText, error: null })}
              hint={t('admin.earliest', { date: dateTime(data.earliestScheduleAt) })}
            />
            <RevenueField
              label={t('admin.legalSummary')}
              value={notice.summary}
              onChangeText={(v) => setNotice({ ...notice, summary: v.slice(0, 2000), error: null })}
              multiline
              autoCapitalize="sentences"
            />
            <RevenueSwitchRow
              label={t('admin.legalConfirm')}
              value={notice.confirmed}
              onValueChange={(v) => setNotice({ ...notice, confirmed: v, error: null })}
            />
          </>
        ) : null}
      </RevenueModal>

      {/* Annulla programmazione */}
      <NoteActionModal
        visible={cancelKey !== null}
        title={t('admin.cancelScheduleTitle')}
        description={cancelKey ? localized(byKey.get(cancelKey)?.label) || cancelKey : null}
        confirmLabel={t('admin.cancelSchedule')}
        destructive
        noteRequired={false}
        onCancel={() => setCancelKey(null)}
        onConfirm={confirmCancel}
      />
    </AdminScreen>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Una chiave
// ─────────────────────────────────────────────────────────────────────────────

function SettingRow({
  item,
  draftValue,
  hasDraft,
  disabled,
  text,
  last,
  onEdit,
  onCancelSchedule,
}: {
  item: AdminSettingItem;
  draftValue: unknown;
  hasDraft: boolean;
  disabled: boolean;
  text: RevenueAdminText;
  last: boolean;
  onEdit: () => void;
  onCancelSchedule: () => void;
}) {
  const p = useAdminPalette();
  const { t, localized, dateTime, label } = text;
  const editable = !disabled && !item.readOnly && !isLocked(item);
  const readOnlyLabel =
    item.managedBy === 'notice' ? t('admin.managedByNotice') : item.managedBy === 'sql' ? t('admin.managedBySql') : t('admin.readOnly');

  return (
    <TouchableOpacity
      activeOpacity={0.7}
      disabled={!editable}
      onPress={onEdit}
      style={[
        styles.settingRow,
        !last && { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth },
        hasDraft && { backgroundColor: `${p.accent}12` },
      ]}
    >
      <View style={revenueStyles.cardHeader}>
        <View style={revenueStyles.flex}>
          <Text style={[styles.settingLabel, { color: p.text }]}>{localized(item.label)}</Text>
          <Text style={[revenueStyles.small, revenueStyles.mono, { color: p.tertiary }]} numberOfLines={1}>
            {item.key}
          </Text>
        </View>
        {editable ? <Ionicons name="create-outline" size={18} color={p.accent} /> : <Ionicons name="lock-closed-outline" size={16} color={p.tertiary} />}
      </View>

      {item.priceChanging || item.raiseDirection || item.readOnly || !item.available ? (
        <View style={revenueStyles.badges}>
          {item.priceChanging ? <AdminBadge label={t('admin.priceChanging')} tone="warning" icon="flag-outline" /> : null}
          {item.raiseDirection ? <AdminBadge label={t('admin.raise')} tone="info" icon="calendar-outline" /> : null}
          {item.readOnly ? <AdminBadge label={readOnlyLabel} tone="neutral" icon="lock-closed-outline" /> : null}
          {!item.available ? <AdminBadge label={t('admin.notAvailable')} tone="error" icon="lock-closed-outline" /> : null}
        </View>
      ) : null}

      <Text style={[styles.value, { color: p.text }]}>
        <Text style={{ color: p.secondary }}>{t('admin.current')}: </Text>
        {settingValueText(item, item.value, text)}
      </Text>
      {hasDraft ? (
        <Text style={[styles.value, { color: p.accent }]}>→ {settingValueText(item, draftValue, text)}</Text>
      ) : null}
      {!item.available && item.requires.length > 0 ? (
        <MetaLine>{t('admin.requires', { caps: item.requires.map((c) => label('cap', c)).join(', ') })}</MetaLine>
      ) : null}

      {item.pending ? (
        <View style={[styles.pendingBox, { backgroundColor: `${theme.colors.warning}14` }]}>
          <Text style={[revenueStyles.small, revenueStyles.flex, { color: p.text }]}>
            {t('admin.pending')}:{' '}
            {item.pending.due
              ? t('admin.pendingDue')
              : t('admin.pendingLine', { value: settingValueText(item, item.pending.value, text), date: dateTime(item.pending.effectiveAt) })}
            {item.pending.setBy ? ` · ${t('admin.by', { name: item.pending.setBy })}` : ''}
            {item.pending.note ? ` · “${item.pending.note}”` : ''}
          </Text>
          {!item.pending.due && !disabled ? (
            <AdminButton label={t('admin.cancelSchedule')} size="sm" variant="outline" tone="error" onPress={onCancelSchedule} />
          ) : null}
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

function SettingEditor({
  item,
  draft,
  text,
  onChange,
}: {
  item: AdminSettingItem;
  draft: SettingDraft;
  text: RevenueAdminText;
  onChange: (d: SettingDraft) => void;
}) {
  const { t, localized } = text;
  const nullToggle = item.nullable ? (
    <RevenueSwitchRow label={t('admin.setNull')} value={draft.isNull} onValueChange={(v) => onChange({ ...draft, isNull: v })} />
  ) : null;

  if (item.type === 'bool') {
    return (
      <RevenueSwitchRow
        label={draft.bool ? t('admin.on') : t('admin.off')}
        value={draft.bool}
        onValueChange={(v) => onChange({ ...draft, bool: v, isNull: false })}
      />
    );
  }
  if (item.type === 'string' && item.options) {
    return (
      <View style={styles.editorBlock}>
        <AdminSegmented
          options={item.options.map((o) => ({ value: o.value, label: localized(o.label) }))}
          value={draft.text}
          onChange={(v) => onChange({ ...draft, text: v, isNull: false })}
        />
        {nullToggle}
      </View>
    );
  }
  const rangeHint =
    (item.min !== null || item.max !== null) && item.type !== 'cents'
      ? t('admin.rangeHint', { min: item.min ?? '—', max: item.max ?? '—' })
      : null;
  return (
    <View style={styles.editorBlock}>
      <RevenueField
        label={t('admin.newValue')}
        value={draft.isNull ? '' : draft.text}
        editable={!draft.isNull}
        onChangeText={(v) => onChange({ ...draft, text: v, isNull: false })}
        multiline={item.type === 'json'}
        mono={item.type === 'json' || item.type === 'iso'}
        keyboardType={keyboardFor(item)}
        prefix={item.type === 'cents' ? '€' : undefined}
        suffix={item.type === 'percent' ? '%' : undefined}
        hint={rangeHint}
      />
      {nullToggle}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Modifiche programmate
// ─────────────────────────────────────────────────────────────────────────────

function ScheduledRow({
  item,
  options,
  text,
  disabled,
  last,
  onCancel,
}: {
  item: AdminScheduledItem;
  options: AdminSettingItem['options'];
  text: RevenueAdminText;
  disabled: boolean;
  last: boolean;
  onCancel: () => void;
}) {
  const p = useAdminPalette();
  const { t, localized, dateTime } = text;
  const shape = { type: item.type, options };
  return (
    <View style={[styles.scheduledRow, !last && { borderBottomColor: p.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
      <Text style={[styles.settingLabel, { color: p.text }]}>{localized(item.label)}</Text>
      <Text style={[styles.value, { color: p.text }]}>
        {settingValueText(shape, item.value, text)} → <Text style={styles.bold}>{settingValueText(shape, item.pendingValue, text)}</Text>
      </Text>
      <MetaLine>
        {item.due ? t('admin.pendingDue') : t('admin.scheduledEffective', { date: dateTime(item.pendingEffectiveAt) })}
        {item.setBy ? ` · ${t('admin.scheduledBy', { name: item.setBy })}` : ''}
      </MetaLine>
      {item.note ? <MetaLine>“{item.note}”</MetaLine> : null}
      {!item.due && !disabled ? (
        <AdminButton
          label={t('admin.cancelSchedule')}
          size="sm"
          variant="outline"
          tone="error"
          onPress={onCancel}
          style={styles.inlineBtn}
        />
      ) : null}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Avviso legale
// ─────────────────────────────────────────────────────────────────────────────

function LegalNoticeCard({ data, text, onSend }: { data: AdminSettingsPayload; text: RevenueAdminText; onSend: () => void }) {
  const p = useAdminPalette();
  const { t, dateTime, label } = text;
  const legal = data.legal;
  return (
    <AdminSection title={t('admin.legalTitle', { days: data.noticeDays })} subtitle={t('admin.legalDesc')} icon="document-text-outline">
      <Text style={[styles.muted, { color: p.secondary }]}>
        {legal.noticeSentAt ? t('admin.legalLastSent', { date: dateTime(legal.noticeSentAt) }) : t('admin.legalNever')}
      </Text>
      {Object.keys(legal.versions).length > 0 ? (
        <View style={[styles.wrap, styles.versions]}>
          {Object.entries(legal.versions).map(([doc, v]) => (
            <AdminBadge key={doc} label={`${doc} ${v}`} tone="neutral" />
          ))}
        </View>
      ) : null}
      {!legal.noticeAvailable ? (
        <MetaLine>{t('admin.legalUnavailable', { missing: legal.missing.map((c) => label('cap', c)).join(', ') })}</MetaLine>
      ) : null}
      <AdminButton
        label={t('admin.legalSend')}
        icon="send-outline"
        size="sm"
        onPress={onSend}
        disabled={!legal.noticeAvailable || data.fallback}
        style={styles.inlineBtn}
      />
    </AdminSection>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Riepilogo
// ─────────────────────────────────────────────────────────────────────────────

type When = 'now' | 'later';

function ReviewBody({
  review,
  data,
  text,
  onChange,
}: {
  review: ReviewState;
  data: AdminSettingsPayload;
  text: RevenueAdminText;
  onChange: (r: ReviewState) => void;
}) {
  const p = useAdminPalette();
  const { t, localized, dateTime } = text;
  const priceChanging = review.changes.some((c) => c.item.priceChanging);

  const setWhen = (key: string, when: When) => {
    const keys = when === 'later' ? Array.from(new Set([...review.scheduleKeys, key])) : review.scheduleKeys.filter((k) => k !== key);
    onChange({ ...review, scheduleKeys: keys, error: null });
  };

  return (
    <View>
      {review.info ? (
        <AdminNotice tone="success" style={styles.reviewInfo}>
          {review.info}
        </AdminNotice>
      ) : null}
      {review.changes.map((c) => {
        const scheduled = review.scheduleKeys.includes(c.item.key);
        return (
          <View key={c.item.key} style={[styles.changeBox, { borderColor: p.border }]}>
            <Text style={[styles.settingLabel, { color: p.text }]}>{localized(c.item.label)}</Text>
            <Text style={[styles.value, { color: p.secondary }]}>
              {settingValueText(c.item, c.item.value, text)} →{' '}
              <Text style={[styles.bold, { color: p.text }]}>{settingValueText(c.item, c.value, text)}</Text>
            </Text>
            <View style={revenueStyles.badges}>
              {c.item.priceChanging ? <AdminBadge label={t('admin.priceChanging')} tone="warning" icon="flag-outline" /> : null}
              {c.raise ? <AdminBadge label={t('admin.raiseForced')} tone="error" icon="calendar-outline" /> : null}
            </View>
            {c.raise ? null : (
              <AdminSegmented<When>
                options={[
                  { value: 'now', label: t('admin.now') },
                  { value: 'later', label: t('admin.later') },
                ]}
                value={scheduled ? 'later' : 'now'}
                onChange={(v) => setWhen(c.item.key, v)}
                style={styles.when}
              />
            )}
          </View>
        );
      })}

      {review.scheduleKeys.length > 0 ? (
        <DateStepper
          label={t('admin.scheduleAt')}
          value={review.dateText}
          text={text}
          onChange={(dateText) => onChange({ ...review, dateText, exactIso: null, error: null })}
          hint={
            review.exactIso
              ? `${t('admin.exactTime', { date: dateTime(review.exactIso) })} · ${t('admin.earliest', { date: dateTime(data.earliestScheduleAt) })}`
              : t('admin.earliest', { date: dateTime(data.earliestScheduleAt) })
          }
        />
      ) : null}

      <RevenueField
        label={t('admin.noteSettings')}
        value={review.note}
        onChangeText={(v) => onChange({ ...review, note: v.slice(0, 2000), error: null })}
        placeholder={t('admin.notePlaceholder')}
        multiline
        autoCapitalize="sentences"
      />

      {priceChanging ? (
        <RevenueSwitchRow
          label={t('admin.confirmPrice')}
          value={review.confirmed}
          onValueChange={(v) => onChange({ ...review, confirmed: v, error: null })}
        />
      ) : null}
    </View>
  );
}

/** Campo data "gg/mm/aaaa" con pulsanti −1 / +1 giorno (nessun picker nativo: solo Expo Go). */
function DateStepper({
  label,
  value,
  text,
  hint,
  onChange,
}: {
  label: string;
  value: string;
  text: RevenueAdminText;
  hint?: string | null;
  onChange: (v: string) => void;
}) {
  const { t } = text;
  const step = (days: number) => {
    const next = shiftDateInput(value, days);
    if (next) onChange(next);
  };
  return (
    <View>
      <RevenueField
        label={label}
        value={value}
        onChangeText={onChange}
        placeholder={t('admin.dateHint')}
        keyboardType="numbers-and-punctuation"
        hint={hint}
        error={value.trim() && !romeMidnightFromInput(value) ? t('admin.invalidDate') : null}
      />
      <View style={[revenueStyles.row, styles.stepper]}>
        <AdminButton label={t('admin.dayBack')} size="sm" variant="soft" tone="neutral" onPress={() => step(-1)} style={revenueStyles.flex} />
        <AdminButton label={t('admin.dayForward')} size="sm" variant="soft" tone="neutral" onPress={() => step(1)} style={revenueStyles.flex} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  versions: { marginTop: theme.spacing.sm },
  muted: { ...theme.typography.footnote },
  search: { marginTop: theme.spacing.md, marginBottom: theme.spacing.sm },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.xs,
  },
  groupTitle: { ...theme.typography.headline },
  settingRow: { paddingVertical: theme.spacing.md, paddingHorizontal: 2 },
  settingLabel: { ...theme.typography.subheadline, fontWeight: '600' },
  value: { ...theme.typography.footnote, marginTop: 4 },
  bold: { fontWeight: '700' },
  pendingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.sm,
    marginTop: theme.spacing.sm,
  },
  scheduledRow: { paddingVertical: theme.spacing.sm },
  inlineBtn: { marginTop: theme.spacing.sm, alignSelf: 'flex-start' },
  resetBtn: { marginTop: theme.spacing.md, alignSelf: 'flex-start' },
  editorBlock: { marginTop: theme.spacing.xs },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
  },
  footerText: { ...theme.typography.subheadline, fontWeight: '600', marginBottom: theme.spacing.sm },
  changeBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginTop: theme.spacing.md,
  },
  when: { marginTop: theme.spacing.sm },
  reviewInfo: { marginTop: theme.spacing.md },
  stepper: { marginTop: theme.spacing.sm },
  bottomSpace: { height: theme.spacing['3xl'] },
});
