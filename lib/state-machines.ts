export type ShopStatus = 'pending' | 'approved' | 'rejected' | 'suspended' | 'closed';
export type RecipeStatus = 'pending' | 'approved' | 'rejected';
export type OrderPaymentStatus = 'unpaid' | 'paid' | 'failed' | 'expired' | 'refunded';
export type ShopOrderStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'confirmed'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'completed'
  | 'cancelled'
  | 'refunded';

export const SHOP_STATUS_TRANSITIONS: Record<ShopStatus, readonly ShopStatus[]> = {
  pending: ['approved', 'rejected'],
  approved: ['suspended', 'closed'],
  rejected: ['pending'],
  suspended: ['approved', 'closed'],
  closed: ['pending'],
};

export const RECIPE_STATUS_TRANSITIONS: Record<RecipeStatus, readonly RecipeStatus[]> = {
  pending: ['approved', 'rejected'],
  approved: ['rejected'],
  rejected: ['pending', 'approved'],
};

export const ORDER_PAYMENT_TRANSITIONS: Record<OrderPaymentStatus, readonly OrderPaymentStatus[]> = {
  unpaid: ['paid', 'failed', 'expired'],
  failed: ['unpaid', 'paid', 'expired'],
  paid: ['refunded'],
  expired: [],
  refunded: [],
};

export const SHOP_ORDER_TRANSITIONS: Record<ShopOrderStatus, readonly ShopOrderStatus[]> = {
  awaiting_payment: ['paid', 'cancelled'],
  paid: ['confirmed', 'cancelled', 'refunded'],
  confirmed: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: ['completed'],
  completed: [],
  cancelled: ['refunded'],
  refunded: [],
};

export type PayoutStatus = 'requested' | 'approved' | 'paid' | 'rejected';

export const PAYOUT_STATUS_TRANSITIONS: Record<PayoutStatus, readonly PayoutStatus[]> = {
  requested: ['approved', 'paid', 'rejected'],
  approved: ['paid', 'rejected'],
  paid: [],
  rejected: [],
};

export const COURIER_SIMULATION_STAGES = [
  {
    key: 'picked_up',
    label: 'Dijemput Kurir',
    description: 'Paket meal-kit telah dijemput kurir dari lokasi toko.',
  },
  {
    key: 'in_transit',
    label: 'Dalam Perjalanan',
    description: 'Paket sedang dalam perjalanan menuju hub sortir kota tujuan.',
  },
  {
    key: 'out_for_delivery',
    label: 'Sedang Diantar',
    description: 'Kurir sedang mengantar paket menuju alamat penerima.',
  },
  {
    key: 'delivered',
    label: 'Tiba di Tujuan',
    description: 'Paket telah tiba di alamat tujuan (menunggu konfirmasi pembeli).',
  },
] as const;

export function getNextCourierSimulationStage(existingStatuses: Iterable<string>) {
  const existing = new Set(existingStatuses);
  return COURIER_SIMULATION_STAGES.find((stage) => !existing.has(stage.key)) ?? null;
}

export function canShowCourierStepAction(
  shopOrderStatus: string,
  hasShipment: boolean,
  hasNextStage: boolean,
) {
  return shopOrderStatus === 'shipped' && hasShipment && hasNextStage;
}

export function canShowDeliveryConfirmation(shopOrderStatus: string, shipmentStatus: string | null) {
  return shopOrderStatus === 'delivered' && shipmentStatus === 'delivered';
}

export function canShipOrder(shopOrderStatus: string, trackingNumber: string) {
  return shopOrderStatus === 'packed' && trackingNumber.trim().length >= 4;
}

export function canTransition<T extends string>(
  table: Record<T, readonly T[]>,
  from: T,
  to: T,
): boolean {
  const allowed = table[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export function assertTransition<T extends string>(
  table: Record<T, readonly T[]>,
  from: T,
  to: T,
  entityName: string,
): void {
  if (!canTransition(table, from, to)) {
    throw new Error(`Transisi status ${entityName} tidak valid: ${from} -> ${to}`);
  }
}
