/**
 * Services Index
 *
 * Fase 2: invitations, points, support e affiliate non sono riesportati: usano tabelle
 * che in produzione non esistono (invitations, point_events, support_*, affiliate_*)
 * oppure sono stub. I loro sorgenti restano per il porting su API del sito.
 */

export * from './supabase';
export * from './auth.service';
export * from './posts.service';
export * from './profiles.service';
export * from './properties.service';
export * from './messages.service';
export * from './notifications.service';
export * from './collaboration.service';
export * from './jolly.service';
