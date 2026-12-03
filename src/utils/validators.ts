/**
 * Validation Utilities
 *
 * Messaggi in italiano (SPEC §10 n. 28/43), con la variante inglese per le schermate che
 * conoscono la lingua dell'app: createEmailSchema(locale), createUsernameSchema(locale), ecc.
 * Gli schemi esportati senza lingua (emailSchema, usernameSchema, …) usano l'italiano.
 * I testi sono in i18n/revenue/onboarding.ts (dizionario importato direttamente: niente hook).
 */

import { z } from 'zod';

import { onboarding } from '../i18n/revenue/onboarding';

type ValidatorLocale = 'it' | 'en';
type ValidatorMessages = (typeof onboarding)['it'];

/** 'it' → italiano, qualunque altra lingua → inglese (come i testi del programma ricavi). */
function messagesFor(locale?: string | null): ValidatorMessages {
  const l: ValidatorLocale = !locale || String(locale).toLowerCase().startsWith('it') ? 'it' : 'en';
  return onboarding[l];
}

/** Lunghezza massima del nome utente (come /api/onboarding/set-role e /api/profile/update). */
export const USERNAME_MAX_LENGTH = 30;
export const USERNAME_MIN_LENGTH = 3;

export function createEmailSchema(locale?: string | null) {
  const m = messagesFor(locale);
  return z.string().min(1, m.validatorEmailRequired).email(m.validatorEmailInvalid);
}

export function createPasswordSchema(locale?: string | null) {
  const m = messagesFor(locale);
  return z
    .string()
    .min(8, m.validatorPasswordMin)
    .regex(/[a-z]/, m.validatorPasswordLower)
    .regex(/[A-Z]/, m.validatorPasswordUpper)
    .regex(/[0-9]/, m.validatorPasswordNumber);
}

export function createUsernameSchema(locale?: string | null) {
  const m = messagesFor(locale);
  return z
    .string()
    .min(USERNAME_MIN_LENGTH, m.validatorUsernameMin)
    .max(USERNAME_MAX_LENGTH, m.validatorUsernameMax)
    .regex(/^[a-zA-Z0-9_]+$/, m.validatorUsernameChars);
}

/** Bio (descrizione breve) max 30 caratteri */
export function createBioSchema(locale?: string | null) {
  const m = messagesFor(locale);
  return z.string().max(30, m.validatorBioMax);
}

/**
 * Email validation schema
 */
export const emailSchema = createEmailSchema('it');

/**
 * Password validation schema
 */
export const passwordSchema = createPasswordSchema('it');

/**
 * Username validation schema
 */
export const usernameSchema = createUsernameSchema('it');

/**
 * Bio (descrizione breve) max 30 caratteri
 */
export const bioSchema = createBioSchema('it');

/**
 * Nome utente proposto di default (SPEC §10 n. 28): minuscolo, solo [a-z0-9_] (accenti tolti,
 * altri caratteri → "_"), "_" consecutivi uniti, senza "_" ai bordi, al massimo 30 caratteri.
 * Restituisce '' se non resta nulla di utilizzabile (il campo resta vuoto da compilare).
 */
export function normalizeUsername(raw: string | null | undefined): string {
  const local = String(raw ?? '').split('@')[0] ?? '';
  let decomposed = local;
  try {
    decomposed = local.normalize('NFD');
  } catch {
    // normalize non disponibile nel motore JS: si tengono i caratteri come sono (poi "_")
  }
  const base = decomposed
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const trimmed = base.slice(0, USERNAME_MAX_LENGTH).replace(/_+$/g, '');
  return trimmed.length >= USERNAME_MIN_LENGTH ? trimmed : '';
}

/**
 * Validate email
 */
export function isValidEmail(email: string): boolean {
  return emailSchema.safeParse(email).success;
}

/**
 * Validate password
 */
export function isValidPassword(password: string): boolean {
  return passwordSchema.safeParse(password).success;
}

/**
 * Validate username
 */
export function isValidUsername(username: string): boolean {
  return usernameSchema.safeParse(username).success;
}
