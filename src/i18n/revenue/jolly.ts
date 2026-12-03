/**
 * Testi degli ordini di servizi jolly (STUB P0 → P7, SPEC §7).
 * Italiano per primo; `en` con le stesse chiavi. Segnaposto: %{nome}.
 */

const it = {
  serviceDetailTitle: 'Servizio',
  myOrdersTitle: 'I miei ordini di servizi',
  orderDetailTitle: 'Ordine',
  ordersInboxTitle: 'Ordini ricevuti',
  ordersEmpty: 'Nessun ordine.',
};

const en: Record<keyof typeof it, string> = {
  serviceDetailTitle: 'Service',
  myOrdersTitle: 'My service orders',
  orderDetailTitle: 'Order',
  ordersInboxTitle: 'Orders received',
  ordersEmpty: 'No orders.',
};

export const jolly = { it, en };
