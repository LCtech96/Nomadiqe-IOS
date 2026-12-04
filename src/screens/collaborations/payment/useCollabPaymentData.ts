/**
 * Dati comuni delle schermate quota + cauzione (pagamento, consegna, verifica):
 * lato dell'utente (dal dettaglio della collaborazione), riga di pagamento e contenuti consegnati.
 * Ricarica a ogni ritorno sulla schermata (useFocusEffect) e con il pull-to-refresh.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { useRevenueI18n } from '../../../i18n/revenue';
import { CollaborationService } from '../../../services/collaboration.service';
import {
  collabPaymentErrorMessage,
  collabSideOf,
  getCollabDeliveryItems,
  getCollabPayment,
  isCollabPaymentPaidLike,
  type CollabDeliveryItem,
  type CollabPaymentInfo,
  type CollabSide,
} from '../../../services/collabPayments.service';

export interface CollabPaymentScreenData {
  side: CollabSide | null;
  collabStatus: string | null;
  payment: CollabPaymentInfo | null;
  /** contenuti già consegnati (solo con `withItems`) */
  items: CollabDeliveryItem[];
}

export type CollabPaymentLoadMode = 'initial' | 'refresh' | 'silent';

export function useCollabPaymentData(collabId: string, withItems: boolean) {
  const { t } = useRevenueI18n();
  const [data, setData] = useState<CollabPaymentScreenData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const hasData = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(
    async (mode: CollabPaymentLoadMode = 'silent'): Promise<CollabPaymentScreenData | null> => {
      if (mode === 'initial') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      try {
        const [detail, fromRoute] = await Promise.all([
          CollaborationService.getCollaborationById(collabId),
          getCollabPayment(collabId),
        ]);
        if (!detail) throw new Error(t('collab.loadError'));
        const payment = fromRoute ?? detail.payment;
        let items: CollabDeliveryItem[] = payment?.items ?? [];
        if (withItems && payment && isCollabPaymentPaidLike(payment)) {
          try {
            const fresh = await getCollabDeliveryItems(collabId);
            if (fresh.length > 0 || items.length === 0) items = fresh;
          } catch {
            // restano quelli del pagamento
          }
        }
        const next: CollabPaymentScreenData = {
          side: collabSideOf(detail.viewer.role, detail.collab.initiator_role, detail.collab.target_role),
          collabStatus: detail.collab.status ?? null,
          payment,
          items,
        };
        if (mounted.current) {
          hasData.current = true;
          setData(next);
          setError(null);
        }
        return next;
      } catch (err) {
        if (mounted.current) setError(collabPaymentErrorMessage(err, t));
        return null;
      } finally {
        if (mounted.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [collabId, withItems, t]
  );

  useFocusEffect(
    useCallback(() => {
      void load(hasData.current ? 'silent' : 'initial');
    }, [load])
  );

  return { data, loading, refreshing, error, reload: load };
}
