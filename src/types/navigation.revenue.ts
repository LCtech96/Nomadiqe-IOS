/**
 * Rotte del programma ricavi (SPEC §11 P0): l'UNICO posto in cui si dichiarano le rotte
 * revenue e i loro parametri. Le registra src/navigation/revenueRoutes.tsx; gli stack
 * esistenti le aggiungono con una riga (intersezione in types/navigation.ts, chiamata a
 * renderRevenueRoutes nei file degli stack).
 *
 * Quali rotte stanno in quale stack (tabella §P0):
 *  - Profilo: tutte (account, collaborazioni, ordini jolly, admin ricavi, JollyServiceDetail)
 *  - Esplora e Home: solo JollyServiceDetail
 *
 * Le schermate tipizzate con RevenueScreenProps vedono solo le rotte revenue: per navigare
 * verso altre schermate del Profilo usare ProfileScreenProps<'NomeRotta'> di types/navigation
 * (ProfileStackParamList include RevenueProfileRouteParams).
 *
 * Nessun import da types/navigation.ts: questo file resta una foglia (niente cicli).
 */

import type { NativeStackScreenProps } from '@react-navigation/native-stack';

/** Parametri di tutte le rotte revenue (esattamente quelli di SPEC §P0). */
export type RevenueRouteParams = {
  AccountHostDues: undefined;
  CollabPayment: { collaborationId: string };
  CollabDelivery: { collaborationId: string };
  CollabDeliveryReview: { collaborationId: string };
  JollyServiceDetail: { jollyId: string; serviceId?: string; refSlug?: string };
  MyServiceOrders: undefined;
  ServiceOrderDetail: { orderId: string };
  JollyOrdersInbox: undefined;
  AdminRevenue: undefined;
  AdminRevenueSettings: undefined;
  AdminLedger: { stream?: string };
  AdminDeposits: { queue?: string };
  AdminDues: undefined;
  AdminShuttleReviews: undefined;
  AdminRevenueAudit: undefined;
  AccountCreatorMediaKit: undefined;
  AccountCreatorReferral: undefined;
  TravelerProfilePrompt: undefined;
};

export type RevenueRouteName = keyof RevenueRouteParams;

/** Stack che registrano rotte revenue (argomento stackName di renderRevenueRoutes). */
export type RevenueStackName = 'Profile' | 'Explore' | 'Home';

/** Rotte revenue dello stack Profilo: tutte. */
export type RevenueProfileRouteParams = RevenueRouteParams;

/** Rotte revenue degli stack Esplora e Home: solo la scheda pubblica del servizio jolly. */
export type RevenueJollyDetailRouteParams = {
  JollyServiceDetail: RevenueRouteParams['JollyServiceDetail'];
};

export type RevenueExploreRouteParams = RevenueJollyDetailRouteParams;
export type RevenueHomeRouteParams = RevenueJollyDetailRouteParams;

/** Props di una schermata revenue (route.params tipizzati secondo RevenueRouteParams). */
export type RevenueScreenProps<T extends RevenueRouteName> = NativeStackScreenProps<RevenueRouteParams, T>;
