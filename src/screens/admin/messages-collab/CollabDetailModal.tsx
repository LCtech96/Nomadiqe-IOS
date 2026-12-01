/**
 * Dettaglio di una collaborazione (pannello admin nativo, CollaborationsScreen).
 *
 * Mostra in un foglio modale le stesse informazioni della card del sito
 * (components/admin/admin-collaborations-panel.tsx): le due parti con email, id e livello,
 * i dettagli della richiesta (obiettivo, date, notti, deliverable, viaggio, offerta, note
 * admin), il messaggio iniziale e la conversazione tra le parti.
 *
 * Azione "Sposta in…" = il drag & drop del kanban del sito
 * (components/admin/admin-collaborations-kanban.tsx): POST
 * /api/admin/collaborations/{id}/override { status, note? }. La route salva la nota in
 * admin_notes (sostituendo quella attuale) e notifica entrambe le parti: per questo il campo
 * nota parte precompilato con la nota esistente.
 */

import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Modal, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { theme } from '../../../theme';
import {
  adminDisplayName,
  adminWebUrl,
  errorMessage,
  formatAdminDate,
  formatAdminDateTime,
} from '../../../services/admin.service';
import {
  AdminBadge,
  AdminButton,
  AdminNotice,
  AdminPromptModal,
  AdminRow,
  AdminSection,
  openInBrowser,
  useAdminPalette,
} from '../components/AdminUI';
import {
  BlockTitle,
  COLLAB_STATUS_OPTIONS,
  ChatBubble,
  PersonChip,
  collabColumn,
  collabStatusInfo,
  deliverablesLine,
  directionLabel,
  mcStyles,
  roleLabel,
  type AdminUserRef,
  type CollabItem,
  type CollabStatus,
} from './shared';

/** Messaggi mostrati all'apertura (gli altri con "Mostra tutti"). */
const INITIAL_MESSAGES = 50;

export interface CollabDetailModalProps {
  /** Collaborazione da mostrare (null = foglio chiuso) */
  item: CollabItem | null;
  /** true se i dati arrivano dalle tabelle legacy: il cambio di stato non è disponibile */
  readOnly?: boolean;
  onClose: () => void;
  /** Esegue l'override di stato; deve lanciare un errore se non riesce */
  onStatusChange: (item: CollabItem, status: CollabStatus, note: string) => Promise<void>;
  /** Apre la scheda admin di un utente (il foglio viene chiuso dal chiamante) */
  onOpenUser: (userId: string) => void;
  /** Apre la chat admin tra le due parti */
  onOpenChat: (a: string, b: string) => void;
}

function PartyBlock({
  title,
  profile,
  userId,
  role,
  level,
  onOpenUser,
}: {
  title: string;
  profile: AdminUserRef | null;
  userId: string;
  role?: string | null;
  level?: string | null;
  onOpenUser: (userId: string) => void;
}) {
  const id = profile?.id || userId;
  return (
    <AdminSection title={title}>
      <PersonChip
        profile={profile}
        fallback={id ? id.slice(0, 8) : 'Utente'}
        onPress={id ? () => onOpenUser(id) : undefined}
      />
      <View style={mcStyles.gapTopSm}>
        <AdminRow label="Email" value={profile?.email ?? ''} copyable icon="mail-outline" />
        <AdminRow label="Ruolo nella richiesta" value={role ? roleLabel(role) : roleLabel(profile?.role)} icon="person-outline" />
        {level ? <AdminRow label="Livello / struttura" value={level} icon="ribbon-outline" /> : null}
        <AdminRow label="ID utente" value={id} mono copyable icon="key-outline" last />
      </View>
    </AdminSection>
  );
}

export default function CollabDetailModal({
  item,
  readOnly,
  onClose,
  onStatusChange,
  onOpenUser,
  onOpenChat,
}: CollabDetailModalProps) {
  const p = useAdminPalette();
  // Ultima collaborazione mostrata: resta visibile durante l'animazione di chiusura
  const lastItem = useRef<CollabItem | null>(item);
  if (item) lastItem.current = item;
  const shown = item ?? lastItem.current;

  const [showAll, setShowAll] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<CollabStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Nuova collaborazione aperta: conversazione compressa, nessun cambio di stato in corso
  const shownId = item?.id ?? null;
  useEffect(() => {
    setShowAll(false);
    setPendingStatus(null);
  }, [shownId]);

  if (!shown) return null;

  const status = collabStatusInfo(shown.status);
  const currentColumn = collabColumn(shown.status);
  const initiatorName = adminDisplayName(shown.initiator ?? null, 'Chi propone');
  const targetName = adminDisplayName(shown.target ?? null, 'Destinatario');
  const deliverables = deliverablesLine(shown.requested_deliverables);
  const messages = shown.messages ?? [];
  const visibleMessages = showAll ? messages : messages.slice(Math.max(messages.length - INITIAL_MESSAGES, 0));
  const hiddenCount = messages.length - visibleMessages.length;
  const pendingOption = pendingStatus ? COLLAB_STATUS_OPTIONS.find((o) => o.value === pendingStatus) : undefined;

  const dates =
    shown.requested_start_date || shown.requested_end_date
      ? `${formatAdminDate(shown.requested_start_date)} → ${formatAdminDate(shown.requested_end_date)}`
      : '';

  const isCurrent = (value: CollabStatus) => {
    const s = String(shown.status ?? '').toLowerCase();
    if (!s) return value === 'pending';
    if (s === 'approved') return value === 'negotiation';
    return s === value;
  };

  const confirmStatus = async (note: string) => {
    if (!pendingStatus) return;
    setSaving(true);
    try {
      await onStatusChange(shown, pendingStatus, note);
      if (mounted.current) setPendingStatus(null);
    } catch (err) {
      Alert.alert('Cambio di stato non riuscito', errorMessage(err));
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <Modal visible={!!item} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: p.bg }]}>
        <View style={[styles.header, { borderBottomColor: p.border }]}>
          <View style={mcStyles.flex}>
            <Text style={[styles.headerTitle, { color: p.text }]} numberOfLines={1}>
              Collaborazione
            </Text>
            <Text style={[styles.headerSubtitle, { color: p.secondary }]} numberOfLines={1}>
              {initiatorName} → {targetName}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Chiudi"
            style={[styles.closeBtn, { backgroundColor: p.card }]}
          >
            <Ionicons name="close" size={22} color={p.text} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {/* Riepilogo */}
          <View style={mcStyles.cardTopRow}>
            <AdminBadge label={directionLabel(shown.direction, shown.initiator_role, shown.target_role)} tone="primary" />
            <AdminBadge label={status.label} tone={status.tone} />
            {shown.legacy_source ? <AdminBadge label="Legacy" tone="neutral" /> : null}
          </View>
          <Text style={[styles.title, { color: p.text }]}>
            {initiatorName} <Text style={{ color: p.tertiary }}>↔</Text> {targetName}
          </Text>
          <Text style={[mcStyles.hint, styles.created, { color: p.tertiary }]}>
            Creata il {formatAdminDateTime(shown.created_at)}
          </Text>

          {/* Cambio di stato (kanban del sito) */}
          <AdminSection
            title="Sposta in"
            subtitle="Come il trascinamento nel kanban del sito: le due parti ricevono una notifica."
            icon="swap-horizontal"
          >
            {readOnly ? (
              <AdminNotice tone="warning" title="Non disponibile">
                {
                  'Queste collaborazioni arrivano dalle tabelle legacy: il cambio di stato funziona solo con la tabella unificata.'
                }
              </AdminNotice>
            ) : (
              <View style={styles.statusGrid}>
                {COLLAB_STATUS_OPTIONS.map((opt) => {
                  const current = isCurrent(opt.value);
                  return (
                    <AdminButton
                      key={opt.value}
                      label={current ? `${opt.label} (attuale)` : opt.label}
                      tone={opt.tone}
                      variant={current ? 'solid' : 'soft'}
                      size="sm"
                      disabled={current || saving}
                      onPress={() => setPendingStatus(opt.value)}
                    />
                  );
                })}
              </View>
            )}
            <Text style={[mcStyles.hint, mcStyles.gapTopSm, { color: p.tertiary }]}>
              Colonna attuale: {currentColumn === 'archived' ? 'Archivio' : status.label}
            </Text>
          </AdminSection>

          {/* Le due parti */}
          <PartyBlock
            title="Chi propone"
            profile={shown.initiator}
            userId={shown.initiator_id}
            role={shown.initiator_role}
            level={shown.initiator_level_snapshot}
            onOpenUser={onOpenUser}
          />
          <PartyBlock
            title="Destinatario"
            profile={shown.target}
            userId={shown.target_id}
            role={shown.target_role}
            level={shown.target_level_snapshot}
            onOpenUser={onOpenUser}
          />

          {/* Dettagli della richiesta */}
          <AdminSection title="Dettagli richiesta" icon="calendar-outline">
            <AdminRow label="Obiettivo" value={shown.collaboration_goal ?? ''} stacked />
            <AdminRow label="Date" value={dates} />
            <AdminRow label="Notti" value={shown.requested_nights ?? ''} />
            <AdminRow label="Deliverable" value={deliverables} stacked />
            {shown.offer_covers_travel_costs !== null && shown.offer_covers_travel_costs !== undefined ? (
              <AdminRow
                label="Copertura viaggio"
                value={shown.offer_covers_travel_costs ? 'Sì' : 'No (solo pernottamento)'}
                icon="airplane-outline"
              />
            ) : null}
            {shown.offer_travel_budget_notes ? (
              <AdminRow label="Note sul viaggio" value={shown.offer_travel_budget_notes} stacked />
            ) : null}
            <AdminRow label="Tipo offerta" value={shown.offer_type ?? ''} />
            {shown.admin_notes ? <AdminRow label="Note admin" value={shown.admin_notes} stacked /> : null}
            {shown.reviewed_at ? <AdminRow label="Revisionata il" value={formatAdminDateTime(shown.reviewed_at)} /> : null}
            {shown.legacy_source ? <AdminRow label="Origine legacy" value={shown.legacy_source} mono /> : null}
            <AdminRow label="ID collaborazione" value={shown.id} mono copyable last />
            {shown.message ? (
              <View>
                <BlockTitle icon="chatbox-outline">Messaggio iniziale</BlockTitle>
                <View style={[mcStyles.quote, styles.quoteTight, { borderLeftColor: p.accent }]}>
                  <Text style={[mcStyles.body, styles.italic, { color: p.text }]} selectable>
                    {shown.message}
                  </Text>
                </View>
              </View>
            ) : null}
          </AdminSection>

          {/* Conversazione tra le parti */}
          <AdminSection
            title={`Conversazione (${messages.length} ${messages.length === 1 ? 'messaggio' : 'messaggi'})`}
            icon="chatbubbles-outline"
          >
            {messages.length === 0 ? (
              <Text style={[mcStyles.hint, { color: p.secondary }]}>Nessun messaggio scambiato tra le due parti.</Text>
            ) : (
              <View>
                {hiddenCount > 0 ? (
                  <AdminButton
                    label={`Mostra i ${hiddenCount} messaggi precedenti`}
                    icon="chevron-up"
                    variant="soft"
                    size="sm"
                    tone="neutral"
                    onPress={() => setShowAll(true)}
                    style={styles.showAll}
                  />
                ) : null}
                {visibleMessages.map((m) => {
                  const fromInitiator = m.sender_id === shown.initiator_id;
                  const fromTarget = m.sender_id === shown.target_id;
                  return (
                    <ChatBubble
                      key={m.id}
                      side={fromInitiator ? 'left' : fromTarget ? 'right' : 'center'}
                      author={fromInitiator ? initiatorName : fromTarget ? targetName : 'Sistema / admin'}
                      text={m.content}
                      time={m.created_at}
                    />
                  );
                })}
              </View>
            )}
            <View style={mcStyles.buttonsRow}>
              {shown.initiator_id && shown.target_id ? (
                <AdminButton
                  label="Apri nella chat admin"
                  icon="chatbubble-ellipses-outline"
                  variant="soft"
                  size="sm"
                  onPress={() => onOpenChat(shown.initiator_id, shown.target_id)}
                />
              ) : null}
              <AdminButton
                label="Apri sul sito"
                icon="open-outline"
                variant="outline"
                size="sm"
                tone="neutral"
                onPress={() => {
                  void openInBrowser(adminWebUrl(`/collaborations/${encodeURIComponent(shown.id)}`));
                }}
              />
            </View>
          </AdminSection>
        </ScrollView>

        <AdminPromptModal
          visible={pendingStatus !== null}
          title={`Sposta in "${pendingOption?.label ?? ''}"`}
          message={
            shown.admin_notes
              ? 'Nota admin (facoltativa). Sostituisce la nota attuale, già inserita qui sotto: modificala o cancellala.'
              : 'Nota admin (facoltativa), salvata nello storico della collaborazione.'
          }
          placeholder="Nota (facoltativa)"
          initialValue={shown.admin_notes ?? ''}
          maxLength={1000}
          confirmLabel="Sposta"
          destructive={pendingStatus === 'cancelled' || pendingStatus === 'rejected'}
          loading={saving}
          onCancel={() => setPendingStatus(null)}
          onConfirm={(note) => {
            void confirmStatus(note);
          }}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { ...theme.typography.headline, fontWeight: '700' },
  headerSubtitle: { ...theme.typography.footnote, marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: theme.spacing.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: 64,
  },
  title: { ...theme.typography.title3, fontWeight: '700', marginTop: theme.spacing.sm },
  created: { marginTop: 4, marginBottom: theme.spacing.md },
  statusGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  quoteTight: { marginTop: 4 },
  italic: { fontStyle: 'italic' },
  showAll: { alignSelf: 'center', marginBottom: theme.spacing.sm },
});
