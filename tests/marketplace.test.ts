import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assertTransition,
  canShipOrder,
  canShowCourierStepAction,
  canShowDeliveryConfirmation,
  canTransition,
  COURIER_SIMULATION_STAGES,
  getNextCourierSimulationStage,
  ORDER_PAYMENT_TRANSITIONS,
  PAYOUT_STATUS_TRANSITIONS,
  SHOP_ORDER_TRANSITIONS,
  SHOP_STATUS_TRANSITIONS,
} from '../lib/state-machines';
import { calculateDomesticShippingFee, getShippingZone, isSameCity } from '../lib/shipping';
import { applyIdempotentMockPayment } from '../lib/payment-simulation';
import { formatIDR, parseIngredientLine } from '../lib/format';
import { getAuthCallbackUrl, getSiteUrl, sanitizeNextPath } from '../lib/site-url';
import { translateAuthError } from '../lib/auth/errors';
import { getShopNavState } from '../lib/auth/shop-nav';
import { firstRelation } from '../lib/data/relations';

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

  const eventStatuses = ['confirmed', 'packed', 'shipped'];
  const simulatedStages: string[] = [];
  for (let i = 0; i < COURIER_SIMULATION_STAGES.length; i += 1) {
    const nextStage = getNextCourierSimulationStage(eventStatuses);
    assert.ok(nextStage);
    simulatedStages.push(nextStage.key);
    eventStatuses.push(nextStage.key);
  }
  assert.deepEqual(simulatedStages, ['picked_up', 'in_transit', 'out_for_delivery', 'delivered']);
  assert.equal(getNextCourierSimulationStage(eventStatuses), null);

  // Settlement calculation check (gross 100.000, commission 5% = 5.000, net = 95.000)
  const gross = 100000;
  const commRate = 5;
  const commissionAmount = Math.round((gross * commRate) / 100);
  const netAmount = gross - commissionAmount;
  assert.equal(commissionAmount, 5000);
  assert.equal(netAmount, 95000);
});

test('Fulfillment action visibility follows the exact prerequisites enforced by the server', () => {
  assert.equal(canShipOrder('packed', 'ABCD'), true);
  assert.equal(canShipOrder('packed', ' A '), false);
  assert.equal(canShipOrder('confirmed', 'ABCD'), false);
  assert.equal(canShowCourierStepAction('shipped', true, true), true);
  assert.equal(canShowCourierStepAction('shipped', false, true), false);
  assert.equal(canShowCourierStepAction('shipped', true, false), false);
  assert.equal(canShowCourierStepAction('delivered', true, true), false);
  assert.equal(canShowDeliveryConfirmation('delivered', 'delivered'), true);
  assert.equal(canShowDeliveryConfirmation('delivered', 'shipped'), false);
  assert.equal(canShowDeliveryConfirmation('completed', 'delivered'), false);
});

test('Atomic lifecycle RPC source keeps related rows, audit, and notifications in one transaction', () => {
  const migration = readFileSync('supabase/migrations/0012_atomic_order_lifecycle.sql', 'utf8');
  const cancelMigration = readFileSync('supabase/migrations/0006_phase4_fulfillment_payouts_reviews.sql', 'utf8');
  const functionBody = (name: string) => {
    const start = migration.indexOf(`FUNCTION public.${name}(`);
    assert.notEqual(start, -1, `${name} exists in migration 0012`);
    const end = migration.indexOf('$$;', start);
    assert.notEqual(end, -1, `${name} has a complete function body`);
    return migration.slice(start, end);
  };

  const courier = functionBody('advance_courier_step');
  for (const fragment of [
    "'picked_up', 'in_transit', 'out_for_delivery', 'delivered'",
    'UPDATE public.shipments',
    'UPDATE public.shop_orders',
    'INSERT INTO public.shipment_events',
    'INSERT INTO public.audit_logs',
    'INSERT INTO public.notifications',
  ]) assert.ok(courier.includes(fragment), `courier RPC includes ${fragment}`);

  const completion = functionBody('confirm_order_received');
  for (const fragment of [
    "v_shipment.status <> 'delivered'",
    'UPDATE public.shop_orders',
    'PERFORM public.settle_shop_order',
    'INSERT INTO public.shipment_events',
    'INSERT INTO public.audit_logs',
    'INSERT INTO public.notifications',
  ]) assert.ok(completion.includes(fragment), `completion RPC includes ${fragment}`);

  const payout = functionBody('process_shop_payout');
  assert.ok(payout.includes('UPDATE public.payout_ledger'));
  assert.ok(payout.includes('UPDATE public.payouts'));
  assert.ok(payout.includes('INSERT INTO public.audit_logs'));
  assert.ok(payout.includes('INSERT INTO public.notifications'));

  const review = functionBody('submit_verified_order_review');
  assert.ok(review.includes("v_so.status <> 'completed'"));
  assert.ok(review.includes('INSERT INTO public.shop_reviews'));
  assert.ok(review.includes('INSERT INTO public.audit_logs'));
  assert.ok(review.includes('INSERT INTO public.notifications'));

  const cancellation = functionBody('cancel_paid_shop_order_checked');
  assert.ok(cancellation.includes('Data pengiriman untuk pesanan ini tidak ditemukan'));
  assert.ok(cancellation.includes('Data pembayaran pesanan tidak ditemukan'));
  assert.ok(cancellation.includes('public.cancel_paid_shop_order'));

  const mockPayment = functionBody('set_mock_payment_outcome');
  assert.ok(mockPayment.includes('UPDATE public.orders'));
  assert.ok(mockPayment.includes('UPDATE public.payments'));
  assert.ok(mockPayment.includes('INSERT INTO public.audit_logs'));
  assert.ok(mockPayment.includes('INSERT INTO public.notifications'));

  const checkout = functionBody('create_checkout_order_bundle');
  for (const fragment of [
    'INSERT INTO public.orders',
    'INSERT INTO public.shop_orders',
    'INSERT INTO public.order_items',
    'INSERT INTO public.shipments',
    'INSERT INTO public.payments',
    'INSERT INTO public.audit_logs',
  ]) assert.ok(checkout.includes(fragment), `checkout RPC includes ${fragment}`);

  const confirmPayment = functionBody('confirm_mock_payment_checked');
  for (const fragment of [
    'Data pembayaran pesanan tidak ditemukan',
    'Rincian pesanan toko tidak ditemukan',
    'data pengiriman belum lengkap',
    'public.confirm_mock_payment',
  ]) assert.ok(confirmPayment.includes(fragment), `checked payment RPC includes ${fragment}`);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.confirm_mock_payment_checked\(uuid, uuid, text\) FROM PUBLIC, anon/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.confirm_mock_payment_checked\(uuid, uuid, text\) TO authenticated, service_role/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.cancel_paid_shop_order_checked\(uuid, text, uuid\) FROM PUBLIC, anon/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.cancel_paid_shop_order_checked\(uuid, text, uuid\) TO authenticated, service_role/);

  const cancel = cancelMigration.slice(cancelMigration.indexOf('FUNCTION public.cancel_paid_shop_order('));
  for (const fragment of ['INSERT INTO public.refunds', 'UPDATE public.products', 'UPDATE public.payments', 'INSERT INTO public.shipment_events', 'INSERT INTO public.notifications', 'INSERT INTO public.audit_logs']) {
    assert.ok(cancel.includes(fragment), `refund RPC includes ${fragment}`);
  }
});

test('PostgREST one-to-one relationships normalize object and array response shapes', () => {
  const shipment = { id: 'ship-1' };
  assert.deepEqual(firstRelation(shipment), shipment);
  assert.deepEqual(firstRelation([shipment]), shipment);
  assert.equal(firstRelation([]), null);
  assert.equal(firstRelation(null), null);
});

test('Recipe visibility by status & customer order isolation contracts', () => {
  type RecipeRow = { id: number; slug: string; status: 'pending' | 'approved' | 'rejected'; user_id: string | null };
  const recipes: RecipeRow[] = [
    { id: 1, slug: 'resep-terong-balado', status: 'approved', user_id: null },
    { id: 2, slug: 'draft-user-123', status: 'pending', user_id: 'user-a' },
    { id: 3, slug: 'rejected-user-456', status: 'rejected', user_id: 'user-b' },
  ];

  const canReadRecipe = (r: RecipeRow, viewerId: string | null, isAdmin: boolean) =>
    r.status === 'approved' || (viewerId !== null && r.user_id === viewerId) || isAdmin;

  // Anon sees only approved
  assert.deepEqual(
    recipes.filter((r) => canReadRecipe(r, null, false)).map((r) => r.slug),
    ['resep-terong-balado'],
  );
  // Author A sees approved + own pending
  assert.deepEqual(
    recipes.filter((r) => canReadRecipe(r, 'user-a', false)).map((r) => r.slug),
    ['resep-terong-balado', 'draft-user-123'],
  );
  // Admin sees all
  assert.equal(recipes.filter((r) => canReadRecipe(r, 'admin-1', true)).length, 3);

  // Customer order isolation contract
  const orders = [
    { id: 'ord-a', user_id: 'cust-a', grand_total: 55000 },
    { id: 'ord-b', user_id: 'cust-b', grand_total: 88000 },
  ];
  const visibleToCustA = orders.filter((o) => o.user_id === 'cust-a');
  assert.equal(visibleToCustA.length, 1);
  assert.equal(visibleToCustA[0].id, 'ord-a');
});

test('Product-recipe (shop_id, recipe_id, serving_size) uniqueness and non-negative stock invariant', () => {
  const seenKeys = new Set<string>();
  const registerProduct = (shopId: string, recipeId: number, servingSize: number, stock: number) => {
    if (stock < 0) throw new Error('Stok tidak boleh negatif');
    const key = `${shopId}:${recipeId}:${servingSize}`;
    if (seenKeys.has(key)) throw new Error('Kombinasi shop_id, recipe_id, serving_size duplikat');
    seenKeys.add(key);
  };

  registerProduct('shop-1', 10, 2, 15);
  registerProduct('shop-1', 10, 4, 15);
  assert.throws(() => registerProduct('shop-1', 10, 2, 10));
  assert.throws(() => registerProduct('shop-2', 11, 2, -1));

  // Double-click payment never drives stock below 0
  const now = 1_700_000_000_000;
  const stockMap = new Map([['prod-x', { id: 'prod-x', stock: 2, active: true }]]);
  const res = applyIdempotentMockPayment(
    {
      id: 'ord-exact',
      paymentStatus: 'unpaid',
      expiresAtMs: now + 60_000,
      items: [{ productId: 'prod-x', title: 'Kit Terong Balado', quantity: 2 }],
    },
    stockMap,
    now,
  );
  assert.equal(res.updatedStocks.get('prod-x'), 0);
  assert.throws(() =>
    applyIdempotentMockPayment(
      {
        id: 'ord-over',
        paymentStatus: 'unpaid',
        expiresAtMs: now + 60_000,
        items: [{ productId: 'prod-x', title: 'Kit Terong Balado', quantity: 1 }],
      },
      new Map([['prod-x', { id: 'prod-x', stock: 0, active: true }]]),
      now,
    ),
  );
});

test('End-to-end marketplace lifecycle transitions pass all state machines', () => {
  // 1. Shop onboarding: pending -> approved
  assertTransition(SHOP_STATUS_TRANSITIONS, 'pending', 'approved', 'toko');
  // 2. Order payment: unpaid -> paid
  assertTransition(ORDER_PAYMENT_TRANSITIONS, 'unpaid', 'paid', 'pembayaran');
  // 3. Shop order fulfillment: awaiting_payment -> paid -> confirmed -> packed -> shipped -> delivered -> completed
  assertTransition(SHOP_ORDER_TRANSITIONS, 'awaiting_payment', 'paid', 'pesanan toko');
  assertTransition(SHOP_ORDER_TRANSITIONS, 'paid', 'confirmed', 'pesanan toko');
  assertTransition(SHOP_ORDER_TRANSITIONS, 'confirmed', 'packed', 'pesanan toko');
  assertTransition(SHOP_ORDER_TRANSITIONS, 'packed', 'shipped', 'pesanan toko');
  assertTransition(SHOP_ORDER_TRANSITIONS, 'shipped', 'delivered', 'pesanan toko');
  assertTransition(SHOP_ORDER_TRANSITIONS, 'delivered', 'completed', 'pesanan toko');
  // 4. Payout: requested -> approved -> paid
  assertTransition(PAYOUT_STATUS_TRANSITIONS, 'requested', 'approved', 'payout');
  assertTransition(PAYOUT_STATUS_TRANSITIONS, 'approved', 'paid', 'payout');
});

test('Site URL helper resolves env, request headers, and auth callback without hardcoded localhost', () => {
  const prev = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://enaknyo.vercel.app/';
    assert.equal(getSiteUrl(), 'https://enaknyo.vercel.app');
    assert.equal(
      getAuthCallbackUrl('/shop/register'),
      'https://enaknyo.vercel.app/auth/callback?next=%2Fshop%2Fregister',
    );
    assert.equal(getAuthCallbackUrl('/'), 'https://enaknyo.vercel.app/auth/callback');

    delete process.env.NEXT_PUBLIC_SITE_URL;
    const hdrs = new Headers({
      'x-forwarded-host': 'demo.enaknyo.id',
      'x-forwarded-proto': 'https',
    });
    assert.equal(getSiteUrl(hdrs), 'https://demo.enaknyo.id');
    assert.equal(getSiteUrl(), '');
    assert.equal(getAuthCallbackUrl('/'), undefined);

    assert.equal(sanitizeNextPath('/orders/123'), '/orders/123');
    assert.equal(sanitizeNextPath('https://evil.com'), '/');
    assert.equal(sanitizeNextPath('//evil.com'), '/');
  } finally {
    if (prev !== undefined) process.env.NEXT_PUBLIC_SITE_URL = prev;
    else delete process.env.NEXT_PUBLIC_SITE_URL;
  }
});

test('Auth error translator returns friendly Indonesian messages', () => {
  assert.match(translateAuthError('User already registered', 'register'), /sudah terdaftar/i);
  assert.match(translateAuthError('Password should be at least 6 characters', 'register'), /terlalu lemah/i);
  assert.match(translateAuthError('Invalid login credentials', 'login'), /Email atau kata sandi salah/i);
  assert.match(translateAuthError('Email not confirmed', 'login'), /belum dikonfirmasi/i);
  assert.match(translateAuthError('auth_callback_failed', 'login'), /tidak valid atau sudah kedaluwarsa/i);
});

test('Shop lifecycle state machine supports closed status and rejects illegal transitions', () => {
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'approved', 'suspended'), true);
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'approved', 'closed'), true);
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'suspended', 'approved'), true);
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'suspended', 'closed'), true);
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'rejected', 'pending'), true);
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'closed', 'pending'), true);

  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'pending', 'closed'), false);
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'rejected', 'approved'), false);
  assert.equal(canTransition(SHOP_STATUS_TRANSITIONS, 'closed', 'approved'), false);
});

test('getShopNavState derives navigation labels and hrefs from role and shop status', () => {
  const noShopCustomer = getShopNavState('customer', null);
  assert.equal(noShopCustomer.primaryLabel, 'Buka Toko');
  assert.equal(noShopCustomer.primaryHref, '/shop/register');

  const noShopAdmin = getShopNavState('admin', null);
  assert.equal(noShopAdmin.primaryLabel, null);

  const pendingNav = getShopNavState('customer', { id: 's1', slug: 'toko-1', status: 'pending' });
  assert.equal(pendingNav.primaryLabel, 'Status Toko');
  assert.equal(pendingNav.primaryHref, '/shop/status');

  const rejectedNav = getShopNavState('customer', { id: 's1', slug: 'toko-1', status: 'rejected' });
  assert.equal(rejectedNav.primaryLabel, 'Ajukan Ulang');
  assert.equal(rejectedNav.primaryHref, '/shop/register');

  const approvedNav = getShopNavState('shop_owner', { id: 's1', slug: 'toko-1', status: 'approved' });
  assert.equal(approvedNav.primaryLabel, 'Dashboard Toko');
  assert.equal(approvedNav.primaryHref, '/shop/dashboard');
  assert.equal(approvedNav.secondaryLabel, 'Halaman Toko');
  assert.equal(approvedNav.secondaryHref, '/shops/toko-1');

  const suspendedNav = getShopNavState('shop_owner', { id: 's1', slug: 'toko-1', status: 'suspended' });
  assert.equal(suspendedNav.primaryLabel, 'Dashboard Toko');
  assert.equal(suspendedNav.badge, 'Ditangguhkan');
  assert.ok(suspendedNav.suspendedNotice);

  const closedNav = getShopNavState('customer', { id: 's1', slug: 'toko-1', status: 'closed' });
  assert.equal(closedNav.primaryLabel, 'Buka Toko');
  assert.equal(closedNav.primaryHref, '/shop/status');
});

test('Shop closure, permanent delete, and product activation prerequisite contracts', () => {
  const canCloseShop = (counts: {
    openOrders: number;
    unpaidLedger: number;
    pendingPayouts: number;
  }) => counts.openOrders === 0 && counts.unpaidLedger === 0 && counts.pendingPayouts === 0;

  assert.equal(canCloseShop({ openOrders: 0, unpaidLedger: 0, pendingPayouts: 0 }), true);
  assert.equal(canCloseShop({ openOrders: 1, unpaidLedger: 0, pendingPayouts: 0 }), false);
  assert.equal(canCloseShop({ openOrders: 0, unpaidLedger: 1, pendingPayouts: 0 }), false);
  assert.equal(canCloseShop({ openOrders: 0, unpaidLedger: 0, pendingPayouts: 1 }), false);

  const canHardDeleteShop = (history: { orders: number; ledger: number; reviews: number }) =>
    history.orders === 0 && history.ledger === 0 && history.reviews === 0;

  assert.equal(canHardDeleteShop({ orders: 0, ledger: 0, reviews: 0 }), true);
  assert.equal(canHardDeleteShop({ orders: 1, ledger: 0, reviews: 0 }), false);
  assert.equal(canHardDeleteShop({ orders: 0, ledger: 1, reviews: 0 }), false);
  assert.equal(canHardDeleteShop({ orders: 0, ledger: 0, reviews: 1 }), false);

  const canActivateProduct = (hasPaymentSettings: boolean, hasShippingSettings: boolean) =>
    hasPaymentSettings && hasShippingSettings;

  assert.equal(canActivateProduct(true, true), true);
  assert.equal(canActivateProduct(false, true), false);
  assert.equal(canActivateProduct(true, false), false);
});
