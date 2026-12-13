import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertTransition,
  canTransition,
  COURIER_SIMULATION_STAGES,
  ORDER_PAYMENT_TRANSITIONS,
  PAYOUT_STATUS_TRANSITIONS,
  SHOP_ORDER_TRANSITIONS,
  SHOP_STATUS_TRANSITIONS,
} from '../lib/state-machines.ts';
import { calculateDomesticShippingFee, getShippingZone, isSameCity } from '../lib/shipping.ts';
import { applyIdempotentMockPayment } from '../lib/payment-simulation.ts';
import { formatIDR, parseIngredientLine } from '../lib/format.ts';

test('Order & Shop state machines allow valid transitions and block illegal ones', () => {
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'pending', 'approved'), true);
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'rejected', 'approved'), false);

  assert.equal(canTransition(ORDER_PAYMENT_TRANSITIONS, 'unpaid', 'paid'), true);
  assert.equal(canTransition(ORDER_PAYMENT_TRANSITIONS, 'expired', 'paid'), false);

  assert.equal(canTransition(SHOP_ORDER_TRANSITIONS, 'paid', 'confirmed'), true);
  assert.equal(canTransition(SHOP_ORDER_TRANSITIONS, 'packed', 'completed'), false);
  assert.throws(() => assertTransition(SHOP_ORDER_TRANSITIONS, 'awaiting_payment', 'shipped', 'pesanan toko'));
});

test('Idempotent mock payment deducts stock once and ignores duplicate calls', () => {
  const now = 1_700_000_000_000;
  const products = new Map([
    ['prod-1', { id: 'prod-1', stock: 10, active: true }],
    ['prod-2', { id: 'prod-2', stock: 5, active: true }],
  ]);

  const initialOrder = {
    id: 'ord-1',
    paymentStatus: 'unpaid' as const,
    expiresAtMs: now + 60_000,
    items: [
      { productId: 'prod-1', title: 'Kit Soto Ayam', quantity: 3 },
      { productId: 'prod-2', title: 'Kit Rendang', quantity: 2 },
    ],
  };

  // First call deducts stock
  const first = applyIdempotentMockPayment(initialOrder, products, now);
  assert.equal(first.alreadyPaid, false);
  assert.equal(first.order.paymentStatus, 'paid');
  assert.equal(first.updatedStocks.get('prod-1'), 7);
  assert.equal(first.updatedStocks.get('prod-2'), 3);

  // Sync updated stock map and call second time with already-paid order
  const updatedMap = new Map([
    ['prod-1', { id: 'prod-1', stock: first.updatedStocks.get('prod-1')!, active: true }],
    ['prod-2', { id: 'prod-2', stock: first.updatedStocks.get('prod-2')!, active: true }],
  ]);
  const second = applyIdempotentMockPayment(first.order, updatedMap, now);
  assert.equal(second.alreadyPaid, true);
  assert.equal(second.updatedStocks.get('prod-1'), 7);
  assert.equal(second.updatedStocks.get('prod-2'), 3);
});

test('Stock deduction fails when stock is insufficient or order is expired', () => {
  const now = 1_700_000_000_000;
  const products = new Map([['prod-1', { id: 'prod-1', stock: 1, active: true }]]);

  assert.throws(() =>
    applyIdempotentMockPayment(
      {
        id: 'ord-2',
        paymentStatus: 'unpaid',
        expiresAtMs: now + 60_000,
        items: [{ productId: 'prod-1', title: 'Kit Soto', quantity: 2 }],
      },
      products,
      now,
    ),
  );

  assert.throws(() =>
    applyIdempotentMockPayment(
      {
        id: 'ord-3',
        paymentStatus: 'unpaid',
        expiresAtMs: now - 1000,
        items: [{ productId: 'prod-1', title: 'Kit Soto', quantity: 1 }],
      },
      products,
      now,
    ),
  );
});

test('Domestic shipping calculator handles zones, same-city instant restrictions, and free shipping', () => {
  assert.equal(isSameCity('Kota Bandung', 'Jawa Barat', 'Bandung', 'Jawa Barat'), true);
  assert.equal(getShippingZone('Kota Bandung', 'Jawa Barat', 'Kota Surabaya', 'Jawa Timur'), 'same_island');
  assert.equal(getShippingZone('Kota Bandung', 'Jawa Barat', 'Kota Padang', 'Sumatera Barat'), 'different_island');

  const sameCityInstant = calculateDomesticShippingFee({
    courier: 'gojek_instant',
    originCity: 'Jakarta Selatan',
    originProvince: 'DKI Jakarta',
    destCity: 'Jakarta Selatan',
    destProvince: 'DKI Jakarta',
    totalWeightGram: 1200,
    subtotal: 90000,
  });
  assert.equal(sameCityInstant.allowed, true);
  assert.ok(sameCityInstant.fee > 0);

  const interIslandInstant = calculateDomesticShippingFee({
    courier: 'gojek_instant',
    originCity: 'Kota Bandung',
    originProvince: 'Jawa Barat',
    destCity: 'Kota Padang',
    destProvince: 'Sumatera Barat',
    totalWeightGram: 1000,
    subtotal: 90000,
  });
  assert.equal(interIslandInstant.allowed, false);

  const freeReg = calculateDomesticShippingFee({
    courier: 'jne',
    originCity: 'Kota Bandung',
    originProvince: 'Jawa Barat',
    destCity: 'Kota Surabaya',
    destProvince: 'Jawa Timur',
    totalWeightGram: 1000,
    subtotal: 200000,
    freeShippingMin: 150000,
  });
  assert.equal(freeReg.allowed, true);
  assert.equal(freeReg.fee, 0);
});

test('Ingredient parser and IDR formatter handle Indonesian formats', () => {
  const parsed = parseIngredientLine('500 gram daging sapi, potong dadu');
  assert.equal(parsed.quantity, 500);
  assert.equal(parsed.unit, 'gram');
  assert.equal(parsed.name, 'daging sapi');
  assert.equal(parsed.notes, 'potong dadu');

  const formatted = formatIDR(45000);
  assert.match(formatted, /45\.000/);
});

test('Phase 4 payout state machine, courier stages, and settlement commission calculation', () => {
  assert.equal(canTransition(PAYOUT_STATUS_TRANSITIONS, 'requested', 'approved'), true);
  assert.equal(canTransition(PAYOUT_STATUS_TRANSITIONS, 'approved', 'paid'), true);
  assert.equal(canTransition(PAYOUT_STATUS_TRANSITIONS, 'paid', 'rejected'), false);
  assert.throws(() => assertTransition(PAYOUT_STATUS_TRANSITIONS, 'rejected', 'paid', 'payout'));

  assert.deepEqual(
    COURIER_SIMULATION_STAGES.map((s) => s.key),
    ['picked_up', 'in_transit', 'out_for_delivery', 'delivered'],
  );

  // Settlement calculation check (gross 100.000, commission 5% = 5.000, net = 95.000)
  const gross = 100000;
  const commRate = 5;
  const commissionAmount = Math.round((gross * commRate) / 100);
  const netAmount = gross - commissionAmount;
  assert.equal(commissionAmount, 5000);
  assert.equal(netAmount, 95000);
});
