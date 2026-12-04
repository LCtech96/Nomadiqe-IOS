/**
 * Foglio "Hai soggiornato in questa struttura?" (SPEC §5.5): l'host ha annullato tardi una
 * prenotazione con bonifico e la commissione resta sospesa finché l'ospite risponde.
 * Sì / No → POST /api/bookings/[id]/stay-check { answer: 'stayed' | 'not_stayed' }.
 * Arriva dalla notifica stay.offline_stay_check (/bookings/<id>?stayCheck=1).
 */

import React, { useEffect, useState } from 'react';
import { View, Text, Modal, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../../contexts/ThemeContext';
import { theme } from '../../theme';
import { Button } from '../ui/Button';
import { useRevenueT } from '../../i18n/revenue';
import { BookingsService, stayErrorCode } from '../../services/bookings.service';
import { stayErrorMessage } from '../../screens/bookings/stayUi';
import { sheetStyles as styles } from './ReviewSheet';

export interface StayCheckSheetProps {
  visible: boolean;
  bookingId: string;
  propertyName?: string | null;
  onClose: () => void;
  /** Dopo una risposta registrata (o già registrata in precedenza). */
  onAnswered?: (answer: 'stayed' | 'not_stayed' | null) => void;
}

export function StayCheckSheet({ visible, bookingId, propertyName, onClose, onAnswered }: StayCheckSheetProps) {
  const { isDark } = useTheme();
  const t = useRevenueT();
  const [sending, setSending] = useState<'stayed' | 'not_stayed' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setSending(null);
    setError(null);
    setDone(null);
  }, [visible, bookingId]);

  const answer = async (value: 'stayed' | 'not_stayed') => {
    if (sending) return;
    setSending(value);
    setError(null);
    try {
      await BookingsService.answerStayCheck(bookingId, value);
      setDone(t('stays.stayCheckThanks'));
      onAnswered?.(value);
    } catch (err) {
      const code = stayErrorCode(err);
      if (code === 'already_handled' || code === 'already_answered') {
        setDone(t('stays.stayCheckAlready'));
        onAnswered?.(null);
      } else {
        setError(stayErrorMessage(err, t));
      }
    } finally {
      setSending(null);
    }
  };

  const bg = isDark ? theme.colors.dark.secondaryBackground : theme.colors.light.background;
  const textColor = isDark ? theme.colors.dark.label : theme.colors.light.label;
  const secondary = isDark ? theme.colors.dark.secondaryLabel : theme.colors.light.secondaryLabel;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={[styles.sheet, { backgroundColor: bg }]}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: textColor }]}>{t('stays.stayCheckTitle')}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={24} color={textColor} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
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
                {propertyName ? <Text style={[styles.subtitle, { color: textColor }]}>{propertyName}</Text> : null}
                <Text style={[styles.subtitle, { color: secondary }]}>{t('stays.stayCheckBody')}</Text>
                {error ? (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
                    <Text style={[styles.errorText, { color: theme.colors.error }]}>{error}</Text>
                  </View>
                ) : null}
                <Button
                  onPress={() => answer('stayed')}
                  loading={sending === 'stayed'}
                  disabled={sending !== null}
                  style={styles.fullButton}
                >
                  {t('stays.stayCheckYes')}
                </Button>
                <Button
                  variant="outline"
                  onPress={() => answer('not_stayed')}
                  loading={sending === 'not_stayed'}
                  disabled={sending !== null}
                  style={[styles.fullButton, { marginTop: theme.spacing.sm }]}
                >
                  {t('stays.stayCheckNo')}
                </Button>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export default StayCheckSheet;
