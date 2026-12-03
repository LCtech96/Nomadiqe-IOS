/**
 * Registrazione delle rotte del programma ricavi (SPEC §11 P0): l'unico posto in cui le schermate
 * revenue vengono montate negli stack. I file degli stack esistenti aggiungono solo:
 *
 *   import { renderRevenueRoutes } from './revenueRoutes';
 *   ...
 *   <Stack.Navigator ...>
 *     ...rotte esistenti...
 *     {renderRevenueRoutes(Stack, 'Profile')}
 *   </Stack.Navigator>
 *
 * e types/navigation.ts interseca le param list con quelle di types/navigation.revenue.ts.
 *
 * Rotte per stack (tabella §P0):
 *  - Profile: tutte (account, collaborazioni, ordini jolly, admin ricavi, JollyServiceDetail)
 *  - Explore, Home: JollyServiceDetail
 *
 * Le schermate sono STUB "In arrivo" consegnati ai pacchetti di dominio (P3, P5, P7, P9, P11),
 * che sostituiscono il file della schermata senza toccare questo.
 */

import React from 'react';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

import type { RevenueRouteName, RevenueStackName } from '../types/navigation.revenue';

import HostDuesScreen from '../screens/bookings/dues/HostDuesScreen';
import CollabPaymentScreen from '../screens/collaborations/payment/CollabPaymentScreen';
import CollabDeliveryScreen from '../screens/collaborations/payment/CollabDeliveryScreen';
import CollabDeliveryReviewScreen from '../screens/collaborations/payment/CollabDeliveryReviewScreen';
import JollyServiceDetailScreen from '../screens/jolly/public/JollyServiceDetailScreen';
import MyServiceOrdersScreen from '../screens/jolly/orders/MyServiceOrdersScreen';
import ServiceOrderDetailScreen from '../screens/jolly/orders/ServiceOrderDetailScreen';
import JollyOrdersInboxScreen from '../screens/jolly/orders/JollyOrdersInboxScreen';
import AdminRevenueScreen from '../screens/admin/revenue/AdminRevenueScreen';
import AdminRevenueSettingsScreen from '../screens/admin/revenue/AdminRevenueSettingsScreen';
import AdminLedgerScreen from '../screens/admin/revenue/AdminLedgerScreen';
import AdminDepositsScreen from '../screens/admin/revenue/AdminDepositsScreen';
import AdminDuesScreen from '../screens/admin/revenue/AdminDuesScreen';
import AdminShuttleReviewsScreen from '../screens/admin/revenue/AdminShuttleReviewsScreen';
import AdminRevenueAuditScreen from '../screens/admin/revenue/AdminRevenueAuditScreen';
import CreatorMediaKitScreen from '../screens/profile/edit/CreatorMediaKitScreen';
import CreatorReferralScreen from '../screens/profile/edit/CreatorReferralScreen';
import TravelerProfilePromptScreen from '../screens/profile/TravelerProfilePromptScreen';

/**
 * Una rotta revenue. `component` è `ComponentType<never>`: ogni schermata dichiara i propri props
 * (RevenueScreenProps<'Nome'>) e i parametri sono controllati in types/navigation.revenue.ts.
 */
interface RevenueRouteConfig {
  name: RevenueRouteName;
  component: React.ComponentType<never>;
  options?: NativeStackNavigationOptions;
}

const JOLLY_SERVICE_DETAIL: RevenueRouteConfig = {
  name: 'JollyServiceDetail',
  component: JollyServiceDetailScreen,
  // Solo gesto dal bordo, come PropertyDetail: gallerie e calendari scorrono in orizzontale
  options: { gestureEnabled: true },
};

const PROFILE_ROUTES: readonly RevenueRouteConfig[] = [
  // Soggiorni (P3)
  { name: 'AccountHostDues', component: HostDuesScreen },
  // Collaborazioni: quota + cauzione e consegna (P5)
  { name: 'CollabPayment', component: CollabPaymentScreen },
  { name: 'CollabDelivery', component: CollabDeliveryScreen },
  { name: 'CollabDeliveryReview', component: CollabDeliveryReviewScreen },
  // Servizi e ordini jolly (P7)
  JOLLY_SERVICE_DETAIL,
  { name: 'MyServiceOrders', component: MyServiceOrdersScreen },
  { name: 'ServiceOrderDetail', component: ServiceOrderDetailScreen },
  { name: 'JollyOrdersInbox', component: JollyOrdersInboxScreen },
  // Pannello admin "Ricavi" (P9)
  { name: 'AdminRevenue', component: AdminRevenueScreen },
  { name: 'AdminRevenueSettings', component: AdminRevenueSettingsScreen },
  { name: 'AdminLedger', component: AdminLedgerScreen },
  { name: 'AdminDeposits', component: AdminDepositsScreen },
  { name: 'AdminDues', component: AdminDuesScreen },
  { name: 'AdminShuttleReviews', component: AdminShuttleReviewsScreen },
  { name: 'AdminRevenueAudit', component: AdminRevenueAuditScreen },
  // Account e onboarding (P11)
  { name: 'AccountCreatorMediaKit', component: CreatorMediaKitScreen },
  { name: 'AccountCreatorReferral', component: CreatorReferralScreen },
  { name: 'TravelerProfilePrompt', component: TravelerProfilePromptScreen },
];

const ROUTES_BY_STACK: Record<RevenueStackName, readonly RevenueRouteConfig[]> = {
  Profile: PROFILE_ROUTES,
  Explore: [JOLLY_SERVICE_DETAIL],
  Home: [JOLLY_SERVICE_DETAIL],
};

/** Nomi delle rotte revenue registrate in ogni stack (es. per le mappature push/deep link di P11). */
export const REVENUE_ROUTE_NAMES_BY_STACK: Readonly<Record<RevenueStackName, readonly RevenueRouteName[]>> = {
  Profile: PROFILE_ROUTES.map((r) => r.name),
  Explore: ROUTES_BY_STACK.Explore.map((r) => r.name),
  Home: ROUTES_BY_STACK.Home.map((r) => r.name),
};

/** true se la rotta revenue `name` è registrata nello stack `stackName`. */
export function hasRevenueRoute(stackName: RevenueStackName, name: string): name is RevenueRouteName {
  return (REVENUE_ROUTE_NAMES_BY_STACK[stackName] as readonly string[]).includes(name);
}

/**
 * Restituisce gli elementi <Stack.Screen> delle rotte revenue di `stackName`, da mettere tra i figli
 * di <Stack.Navigator> (React Navigation accetta un Fragment di Screen).
 *
 * `Stack` è l'oggetto di createNativeStackNavigator<ParamList>() dello stack chiamante: qui serve
 * solo il suo `Screen`. Il tipo è volutamente largo perché `Stack.Screen` è generico sulla param list
 * di ogni stack; la correttezza dei nomi e dei parametri è garantita dalle intersezioni in
 * types/navigation.ts con RevenueProfileRouteParams / RevenueExploreRouteParams / RevenueHomeRouteParams.
 */
export function renderRevenueRoutes(Stack: { readonly Screen: unknown }, stackName: RevenueStackName): React.ReactElement {
  // Props con cui si monta una rotta revenue: sottoinsieme di RouteConfig di React Navigation
  const Screen = Stack.Screen as React.ComponentType<RevenueRouteConfig>;
  const routes = ROUTES_BY_STACK[stackName] ?? [];
  return (
    <React.Fragment>
      {routes.map((route) => (
        <Screen key={route.name} name={route.name} component={route.component} options={route.options} />
      ))}
    </React.Fragment>
  );
}

export default renderRevenueRoutes;
