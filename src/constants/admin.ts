/**
 * Admin del sito (allineato a lib/admin.ts → ADMIN_EMAILS del sito Nomadiqe).
 * Gli admin vedono in Profilo la voce "Pannello admin", che apre il pannello
 * admin nativo (screens/admin, rotta AdminHome). Il server resta l'unica vera
 * barriera: le API /api/admin/* controllano l'email della sessione.
 */

export const ADMIN_EMAILS: string[] = ['luca@facevoice.ai', 'lucacorrao1996@gmail.com'];

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.toLowerCase().trim());
}

/** Percorso del pannello admin sul sito: ripiego "Apri sul sito" (se non loggato, il sito chiede prima l'accesso). */
export const ADMIN_PANEL_PATH = '/admin-panel';
