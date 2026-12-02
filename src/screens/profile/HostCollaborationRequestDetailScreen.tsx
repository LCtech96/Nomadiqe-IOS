/**
 * Dettaglio di una richiesta di collaborazione (rotta storica 'HostCollaborationRequestDetail').
 *
 * `requestId` è l'id della tabella unificata collaboration_requests (lo passa la Dashboard da
 * GET /api/collaborations/mine). La rotta resta per le navigazioni esistenti, ma la schermata
 * mostra il dettaglio nativo completo (CollabDetailView di screens/collaborations): accetta,
 * rifiuta, controproposta gialla, termini e firma, biglietti, calendario, rating e cronologia,
 * tutto nell'app senza rimandare al sito.
 */

import React from 'react';

import { CollabDetailView } from '../collaborations/CollabDetailScreen';
import type { ProfileScreenProps } from '../../types/navigation';

export default function HostCollaborationRequestDetailScreen({
  route,
}: ProfileScreenProps<'HostCollaborationRequestDetail'>) {
  return <CollabDetailView collaborationId={route.params.requestId} />;
}
