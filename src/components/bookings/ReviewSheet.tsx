/**
 * Foglio "Lascia una recensione" (SPEC §5.2 punto 10): stelle 1–5 + commento facoltativo →
 * POST /api/reviews { bookingId, rating, comment }. È l'UNICO modo di creare una recensione
 * dall'app (dopo il blocco b5 i client non possono più scrivere nella tabella reviews).
 * Il server accetta solo il viaggiatore, dopo il check-out, una volta per prenotazione.
 */

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { Button } from '../ui/Button';
import { useRevenueT } from '../../i18n/revenue';
import { isApiError } from '../../services/api';
import { BookingsService, stayErrorCode } from '../../services/bookings.service';
import { stayErrorMessage } from '../../screens/bookings/stayUi';

const COMMENT_MAX = 2000;

export interface ReviewSheetProps {
  visible: boolean;
  bookingId: string;
  propertyName?: string | null;
  onClose: () => void;
  /** Dopo una recensione pubblicata (o già presente sul server). */
  onSubmitted?: (review: { rating: number; comment: string }) => void;
}

export function ReviewSheet({ visible, bookingId, propertyName, onClose, onSubmitted }: ReviewSheetProps) {
  const { isDark } = useTheme();
  const t = useRevenueT();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setRating(0);
    setComment('');
    setSending(false);
    setError(null);
    setDone(null);
  }, [visible, bookingId]);

  const submit = async () => {
    if (sending) return;
    if (rating < 1 || rating > 5) {
      setError(t('stays.reviewRatingRequired'));
      return;
    }
    setSending(true);
    setError(null);
    try {
      await BookingsService.submitReview({ bookingId, rating, comment });
      setDone(t('stays.reviewThanks'));
      onSubmitted?.({ rating, comment: comment.trim() });
    } catch (err) {
      const code = stayErrorCode(err);
      if (code === 'already_reviewed' || code === 'already_handled' || (isApiError(err) && err.status === 409 && !code)) {
        setDone(t('stays.reviewAlready'));
        onSubmitted?.({ rating, comment: comment.trim() });
      } else if (code === 'too_early' || code === 'not_completed') {
        setError(t('stays.reviewNotYet'));
      } else {
        setError(stayErrorMessage(err, t));
      }
    } finally {
      setSending(false);
    }
  };

  const bg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;
  const border = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)';
  const inputBg = isDark ? theme.colors.dark.tertiaryBackground : theme.colors.light.secondaryBackground;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={[styles.sheet, { backgroundColor: bg }]}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: textColor }]}>{t('stays.reviewTitle')}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={24} color={textColor} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {done ? (
              <View style={styles.doneBox}>
                <Ionicons name="checkmark-circle" size={40} color={theme.colors.success} />
                <Text style={[styles.doneText, { color: textColor }]}>{done}</Text>
                <Button variant="secondary" onPress={onClose} style={styles.fullButton}>
                  {t('common.close')}
                </Button>
              </View>
            ) : (
              <>
                {propertyName ? (
                  <Text style={[styles.subtitle, { color: secondary }]}>
                    {t('stays.reviewSubtitle', { name: propertyName })}
                  </Text>
                ) : null}
                <View style={styles.stars} accessibilityRole="adjustable" accessibilityValue={{ min: 0, max: 5, now: rating }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <TouchableOpacity
                      key={n}
                      onPress={() => {
                        setRating(n);
                        setError(null);
                      }}
                      hitSlop={6}
                      disabled={sending}
                      accessibilityRole="button"
                      accessibilityLabel={t('stays.reviewStars', { count: n })}
                      accessibilityState={{ selected: rating >= n }}
                    >
                      <Ionicons
                        name={rating >= n ? 'star' : 'star-outline'}
                        size={36}
                        color={rating >= n ? '#F5A623' : secondary}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput
                  style={[styles.input, { backgroundColor: inputBg, color: textColor, borderColor: border }]}
                  placeholder={t('stays.reviewCommentPlaceholder')}
                  placeholderTextColor={secondary}
                  value={comment}
                  onChangeText={setComment}
                  multiline
                  maxLength={COMMENT_MAX}
                  editable={!sending}
                />
                {error ? (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
                    <Text style={[styles.errorText, { color: theme.colors.error }]}>{error}</Text>
                  </View>
                ) : null}
                <Button onPress={submit} loading={sending} disabled={rating < 1} style={styles.fullButton}>
                  {t('stays.reviewSubmit')}
                </Button>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export const sheetStyles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    borderTopLeftRadius: theme.borderRadius.xl,
    borderTopRightRadius: theme.borderRadius.xl,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingBottom: theme.spacing.xl,
    maxHeight: '90%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.md,
  },
  sheetTitle: { ...theme.typography.title3, fontWeight: '700', flex: 1, marginRight: theme.spacing.sm },
  scroll: { flexGrow: 0 },
  subtitle: { ...theme.typography.subheadline, marginBottom: theme.spacing.md },
  input: {
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    minHeight: 48,
    maxHeight: 160,
    padding: 12,
    textAlignVertical: 'top',
    ...theme.typography.body,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: theme.spacing.sm,
    borderRadius: theme.borderRadius.md,
    backgroundColor: 'rgba(255,59,48,0.1)',
    marginTop: theme.spacing.md,
  },
  errorText: { ...theme.typography.footnote, flex: 1 },
  fullButton: { marginTop: theme.spacing.lg, alignSelf: 'stretch' },
  doneBox: { alignItems: 'center', paddingVertical: theme.spacing.xl },
  doneText: { ...theme.typography.body, textAlign: 'center', marginTop: theme.spacing.md },
});

const styles = StyleSheet.create({
  ...sheetStyles,
  stars: { flexDirection: 'row', justifyContent: 'center', gap: theme.spacing.sm, marginBottom: theme.spacing.lg },
  input: { ...sheetStyles.input, minHeight: 100 },
});

export default ReviewSheet;
