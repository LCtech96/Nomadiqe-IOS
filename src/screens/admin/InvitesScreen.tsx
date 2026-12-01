/**
 * Admin · Invita host (email)
 *
 * Porting di components/admin/invite-host-panel.tsx del sito:
 *  - "Scrivi l'email con l'AI": POST /api/admin/ai-email { prompt, currentBody } → { subject, body }
 *    (sostituisce oggetto e testo con la bozza generata);
 *  - destinatari: uno o più indirizzi separati da virgola, punto e virgola, spazio o a capo
 *    (duplicati rimossi, indirizzi non validi evidenziati);
 *  - invio: POST /api/admin/invite-host { email, subject, body } UNA volta per destinatario
 *    (nessuno vede gli indirizzi degli altri), con avanzamento e riepilogo; restano nel campo
 *    solo gli indirizzi non riusciti, da ritentare.
 * Nel testo i link cliccabili si scrivono [testo](https://url), come sul sito.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, Alert, Keyboard, type TextInputProps } from 'react-native';

import { theme } from '../../theme';
import { adminPost, errorMessage } from '../../services/admin.service';
import type { AdminRouteProps } from '../../types/navigation';
import {
  ADMIN_TONE_COLORS,
  AdminBadge,
  AdminButton,
  AdminNotice,
  AdminScreen,
  AdminSection,
  confirmAlert,
  useAdminPalette,
} from './components/AdminUI';
import { mcStyles, notifySuccess } from './messages-collab/shared';

const DEFAULT_SUBJECT = 'Prenotazione Collaborazione Nomadiqe';
const DEFAULT_BODY = `Ciao, abbiamo notato la vostra struttura e ci piacerebbe creare una collaborazione con voi.
Stiamo creando una piattaforma che vi connette ad influencer o content creator e vi dà la possibilità di avere un proprio sistema di pagamento così da non dover pagare commissioni al 20 o 30%.
Potete decidere sia con chi collaborare che quando farlo.
L'idea nasce dal fatto che nei periodi di bassa stagione riceviamo poche prenotazioni, quindi abbiamo pensato che usare le nostre strutture come strumento di investimento per ottenere pubblicità in cambio è una scelta più intelligente che pagare continuamente sponsorizzazioni simili Google o profili social.
Se vi fa piacere registratevi alla Waitlist su [nomadiqe.com](https://www.nomadiqe.com) e aspettate un nostra risposta!

Grazie
Luca Corrao founder of Nomadiqe`;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Limite della richiesta all'AI (lo stesso della route del sito). */
const MAX_PROMPT_LENGTH = 2000;
/** Chip dei destinatari mostrati (gli altri sono riassunti in "+N"). */
const MAX_RECIPIENT_CHIPS = 30;
/** La generazione con l'AI può richiedere più del timeout standard. */
const AI_TIMEOUT_MS = 90_000;

/** Uno o più indirizzi separati da virgola, punto e virgola, spazio o a capo (senza duplicati). */
function parseRecipients(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

interface FieldProps extends Pick<TextInputProps, 'keyboardType' | 'autoCapitalize' | 'autoCorrect' | 'maxLength'> {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  minHeight?: number;
  editable?: boolean;
}

/** Campo di testo con etichetta, nello stile del pannello admin. */
function Field({ label, value, onChangeText, placeholder, multiline, minHeight, editable = true, ...rest }: FieldProps) {
  const p = useAdminPalette();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: p.secondary }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={p.tertiary}
        multiline={multiline}
        editable={editable}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={[
          styles.input,
          multiline && styles.inputMultiline,
          minHeight !== undefined && { minHeight },
          { color: p.text, backgroundColor: p.inputBg, borderColor: p.border },
          !editable && styles.inputDisabled,
        ]}
        {...rest}
      />
    </View>
  );
}

export default function InvitesScreen(_props: AdminRouteProps<'AdminInvites'>) {
  const p = useAdminPalette();
  const [emails, setEmails] = useState('');
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [body, setBody] = useState(DEFAULT_BODY);
  const [aiPrompt, setAiPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const recipients = useMemo(() => parseRecipients(emails), [emails]);
  const invalidRecipients = useMemo(() => recipients.filter((r) => !EMAIL_RE.test(r)), [recipients]);
  const busy = sending || generating;
  const isTemplate = subject === DEFAULT_SUBJECT && body === DEFAULT_BODY;

  const handleGenerate = async () => {
    const prompt = aiPrompt.trim();
    if (!prompt || busy) return;
    Keyboard.dismiss();
    setGenerating(true);
    try {
      const res = await adminPost<{ subject?: unknown; body?: unknown } | null>(
        '/api/admin/ai-email',
        { prompt: prompt.slice(0, MAX_PROMPT_LENGTH), currentBody: body },
        { timeoutMs: AI_TIMEOUT_MS }
      );
      const nextSubject = typeof res?.subject === 'string' ? res.subject.trim() : '';
      const nextBody = typeof res?.body === 'string' ? res.body.trim() : '';
      if (!nextSubject || !nextBody) throw new Error('Generazione non riuscita, riprova.');
      if (!mounted.current) return;
      setSubject(nextSubject);
      setBody(nextBody);
      notifySuccess();
      Alert.alert('Email generata', 'Controlla oggetto e testo prima di inviare.');
    } catch (err) {
      Alert.alert('Errore', errorMessage(err, 'Generazione non riuscita, riprova.'));
    } finally {
      if (mounted.current) setGenerating(false);
    }
  };

  const doSend = async (list: string[], mailSubject: string, mailBody: string) => {
    setSending(true);
    setProgress({ done: 0, total: list.length });
    // Un'email per destinatario: nessuno vede gli indirizzi degli altri
    const failed: string[] = [];
    let lastError: unknown = null;
    for (let i = 0; i < list.length; i += 1) {
      const to = list[i];
      try {
        await adminPost('/api/admin/invite-host', { email: to, subject: mailSubject, body: mailBody });
      } catch (err) {
        failed.push(to);
        lastError = err;
      }
      if (mounted.current) setProgress({ done: i + 1, total: list.length });
    }
    if (!mounted.current) return;
    setSending(false);
    setProgress(null);

    const sent = list.length - failed.length;
    if (failed.length === 0) {
      notifySuccess();
      Alert.alert('Email inviate', sent === 1 ? `Email inviata a ${list[0]}` : `${sent} email inviate`);
      setEmails('');
      setSubject(DEFAULT_SUBJECT);
      setBody(DEFAULT_BODY);
      setAiPrompt('');
    } else {
      Alert.alert(
        sent > 0 ? `${sent} inviate, ${failed.length} non riuscite` : 'Invio non riuscito',
        `Non inviate: ${failed.join(', ')}${lastError ? `\n\n${errorMessage(lastError)}` : ''}`
      );
      // Restano nel campo solo gli indirizzi da ritentare
      setEmails(failed.join(', '));
    }
  };

  const handleSend = () => {
    if (busy) return;
    if (recipients.length === 0 || invalidRecipients.length > 0) {
      Alert.alert(
        'Destinatari non validi',
        invalidRecipients.length > 0
          ? `Indirizzi non validi: ${invalidRecipients.join(', ')}`
          : 'Inserisci almeno un indirizzo email valido.'
      );
      return;
    }
    const mailSubject = subject.trim();
    const mailBody = body.trim();
    if (!mailSubject) {
      Alert.alert('Oggetto mancante', "Inserisci l'oggetto dell'email.");
      return;
    }
    if (!mailBody) {
      Alert.alert('Testo mancante', 'Inserisci il testo del messaggio.');
      return;
    }
    Keyboard.dismiss();
    const list = recipients.slice();
    const n = list.length;
    confirmAlert(
      n === 1 ? "Inviare l'email?" : `Inviare ${n} email?`,
      `${n === 1 ? `A: ${list[0]}` : `${n} destinatari: ognuno riceve un'email separata.`}\nOggetto: ${mailSubject}`,
      () => {
        void doSend(list, mailSubject, mailBody);
      },
      { confirmLabel: 'Invia' }
    );
  };

  const handleResetTemplate = () => {
    confirmAlert(
      'Ripristinare il modello?',
      'Oggetto e testo torneranno al messaggio predefinito.',
      () => {
        setSubject(DEFAULT_SUBJECT);
        setBody(DEFAULT_BODY);
      },
      { confirmLabel: 'Ripristina' }
    );
  };

  const sendLabel = progress
    ? `Invio ${progress.done}/${progress.total}…`
    : recipients.length > 1
      ? `Invia ${recipients.length} email`
      : 'Invia email';

  const visibleChips = recipients.slice(0, MAX_RECIPIENT_CHIPS);
  const hiddenChips = recipients.length - visibleChips.length;

  return (
    <AdminScreen title="Invita host" subtitle="Email da Nomadiqe <noreply@nomadiqe.com>" keyboardAvoiding>
      <Text style={[mcStyles.hint, styles.intro, { color: p.secondary }]}>
        {"Invia un'email da Nomadiqe a qualsiasi indirizzo. Per i link cliccabili usa il formato [testo del link](https://esempio.com)."}
      </Text>

      <AdminSection
        title="Scrivi l'email con l'AI"
        subtitle="Oggetto e testo vengono sostituiti dalla bozza generata: rileggila prima di inviare."
        icon="sparkles"
      >
        <Field
          label="Indicazioni"
          value={aiPrompt}
          onChangeText={setAiPrompt}
          placeholder="Es. Email breve e cordiale a un B&B di Palermo per proporre una collaborazione con creator in bassa stagione, invitandoli alla waitlist"
          multiline
          minHeight={80}
          maxLength={MAX_PROMPT_LENGTH}
          editable={!sending}
        />
        <AdminButton
          label={generating ? 'Generazione…' : 'Genera'}
          icon="sparkles-outline"
          loading={generating}
          disabled={!aiPrompt.trim() || sending}
          onPress={() => {
            void handleGenerate();
          }}
        />
      </AdminSection>

      <AdminSection title="Destinatari" icon="people-outline">
        <Field
          label="Email destinatari"
          value={emails}
          onChangeText={setEmails}
          placeholder="esempio@gmail.com, altro@hotel.it (una o più, separate da virgola o a capo)"
          multiline
          minHeight={64}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!sending}
        />
        {recipients.length > 0 ? (
          <View>
            <Text style={[mcStyles.hint, { color: p.secondary }]}>
              {recipients.length === 1
                ? '1 destinatario'
                : `${recipients.length} destinatari: ognuno riceve un'email separata.`}
              {invalidRecipients.length > 0 ? ` ${invalidRecipients.length} non validi.` : ''}
            </Text>
            <View style={styles.chips}>
              {visibleChips.map((r) => {
                const invalid = !EMAIL_RE.test(r);
                return (
                  <AdminBadge
                    key={r}
                    label={r}
                    tone={invalid ? 'error' : 'neutral'}
                    icon={invalid ? 'alert-circle-outline' : 'mail-outline'}
                  />
                );
              })}
              {hiddenChips > 0 ? <AdminBadge label={`+${hiddenChips}`} tone="neutral" /> : null}
            </View>
          </View>
        ) : null}
      </AdminSection>

      <AdminSection
        title="Messaggio"
        icon="mail-outline"
        right={
          !isTemplate ? (
            <AdminButton
              label="Modello"
              icon="refresh"
              size="sm"
              variant="soft"
              tone="neutral"
              disabled={busy}
              onPress={handleResetTemplate}
            />
          ) : undefined
        }
      >
        <Field
          label="Oggetto"
          value={subject}
          onChangeText={setSubject}
          placeholder="Oggetto dell'email"
          editable={!busy}
        />
        <Field
          label="Testo"
          value={body}
          onChangeText={setBody}
          placeholder="Scrivi qui il messaggio. Per un link cliccabile: [Clicca qui](https://nomadiqe.com)"
          multiline
          minHeight={220}
          editable={!busy}
        />
        <Text style={[mcStyles.hint, { color: p.tertiary }]}>
          {"In fondo all'email viene aggiunto automaticamente \"— Team Nomadiqe\"."}
        </Text>
      </AdminSection>

      {invalidRecipients.length > 0 ? (
        <AdminNotice tone="error" title="Indirizzi non validi">
          {invalidRecipients.join(', ')}
        </AdminNotice>
      ) : null}

      <AdminButton
        label={sendLabel}
        icon="send"
        loading={sending && !progress}
        disabled={busy || recipients.length === 0}
        onPress={handleSend}
        style={styles.sendBtn}
      />
      {progress ? (
        <View style={[styles.progressTrack, { backgroundColor: p.inputBg }]}>
          {/* Barra di avanzamento: parte piena (inviate) + parte vuota (da inviare) */}
          <View style={[styles.progressFill, { flex: progress.done, backgroundColor: ADMIN_TONE_COLORS.primary }]} />
          <View style={{ flex: Math.max(progress.total - progress.done, 0) }} />
        </View>
      ) : null}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  intro: { marginBottom: theme.spacing.md },
  field: { marginBottom: theme.spacing.md },
  fieldLabel: {
    ...theme.typography.footnote,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: theme.borderRadius.xl,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 10,
    ...theme.typography.subheadline,
  },
  inputMultiline: { minHeight: 64, paddingTop: 10 },
  inputDisabled: { opacity: 0.6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: theme.spacing.sm },
  sendBtn: { marginTop: theme.spacing.sm },
  progressTrack: {
    flexDirection: 'row',
    height: 4,
    borderRadius: 2,
    marginTop: theme.spacing.sm,
    overflow: 'hidden',
  },
  progressFill: { height: 4, borderRadius: 2 },
});
