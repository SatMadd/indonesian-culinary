import { assertTransition, ORDER_PAYMENT_TRANSITIONS, type OrderPaymentStatus } from '@/lib/state-machines';

export interface SimOrderItem {
  productId: string;
  title: string;
  quantity: number;
}

export interface SimProductStock {
  id: string;
  stock: number;
  active: boolean;
}

export interface SimOrderState {
  id: string;
  paymentStatus: OrderPaymentStatus;
  expiresAtMs: number;
  items: SimOrderItem[];
}

/**
 * Pure reference model matching the transactional Postgres `confirm_mock_payment` RPC.
 * Enforces idempotency, expiration check, state transitions, and atomic stock deduction.
 */
export function applyIdempotentMockPayment(
  order: SimOrderState,
  productsMap: Map<string, SimProductStock>,
  nowMs: number,
): { alreadyPaid: boolean; order: SimOrderState; updatedStocks: Map<string, number> } {
  if (order.paymentStatus === 'paid') {
    const unchanged = new Map<string, number>();
    for (const [k, v] of productsMap.entries()) unchanged.set(k, v.stock);
    return { alreadyPaid: true, order, updatedStocks: unchanged };
  }

  assertTransition(ORDER_PAYMENT_TRANSITIONS, order.paymentStatus, 'paid', 'pembayaran');

  if (order.expiresAtMs <= nowMs) {
    throw new Error('Waktu pembayaran pesanan telah kedaluwarsa');
  }

  const nextStocks = new Map<string, number>();
  for (const [k, v] of productsMap.entries()) nextStocks.set(k, v.stock);

  for (const item of order.items) {
    const product = productsMap.get(item.productId);
    if (!product || !product.active) {
      throw new Error(`Produk "${item.title}" tidak lagi tersedia`);
    }
    const currentStock = nextStocks.get(item.productId) ?? 0;
    if (currentStock < item.quantity) {
      throw new Error(`Stok produk "${item.title}" tidak mencukupi`);
    }
    nextStocks.set(item.productId, currentStock - item.quantity);
  }

  return {
    alreadyPaid: false,
    order: { ...order, paymentStatus: 'paid' },
    updatedStocks: nextStocks,
  };
}
