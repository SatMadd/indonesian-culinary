-- Phase 3: Cart, Checkout, Multi-Vendor Orders, Mock Payments & Shipments

-- 1. Carts & Cart Items
CREATE TABLE IF NOT EXISTS public.carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_carts_updated_at ON public.carts;
CREATE TRIGGER trg_carts_updated_at
  BEFORE UPDATE ON public.carts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id uuid NOT NULL REFERENCES public.carts(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  serving_size integer NOT NULL DEFAULT 2 CHECK (serving_size > 0),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cart_id, product_id, serving_size)
);

CREATE INDEX IF NOT EXISTS idx_cart_items_cart_id ON public.cart_items (cart_id);
CREATE INDEX IF NOT EXISTS idx_cart_items_product_id ON public.cart_items (product_id);

-- 2. Customer Delivery Addresses
CREATE TABLE IF NOT EXISTS public.addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Rumah',
  recipient_name text NOT NULL,
  phone text NOT NULL,
  province text NOT NULL,
  city text NOT NULL,
  postal_code text NOT NULL,
  street_address text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_addresses_user_id ON public.addresses (user_id);

-- 3. Orders (Platform-level customer payment)
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  address_snapshot jsonb NOT NULL,
  payment_method text NOT NULL,
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'failed', 'expired', 'refunded')),
  subtotal numeric(12,2) NOT NULL CHECK (subtotal >= 0),
  shipping_total numeric(12,2) NOT NULL CHECK (shipping_total >= 0),
  grand_total numeric(12,2) NOT NULL CHECK (grand_total >= 0),
  expires_at timestamptz NOT NULL,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders (user_id);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON public.orders (payment_status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders (created_at DESC);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. Shop Orders (One per shop in an order, with its own fulfillment state machine)
CREATE TABLE IF NOT EXISTS public.shop_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'awaiting_payment' CHECK (
    status IN ('awaiting_payment', 'paid', 'confirmed', 'packed', 'shipped', 'delivered', 'completed', 'cancelled', 'refunded')
  ),
  subtotal numeric(12,2) NOT NULL CHECK (subtotal >= 0),
  shipping_cost numeric(12,2) NOT NULL CHECK (shipping_cost >= 0),
  commission_rate numeric(5,2) NOT NULL DEFAULT 5.00,
  commission_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
  courier text NOT NULL,
  tracking_number text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_orders_order_id ON public.shop_orders (order_id);
CREATE INDEX IF NOT EXISTS idx_shop_orders_shop_id ON public.shop_orders (shop_id);
CREATE INDEX IF NOT EXISTS idx_shop_orders_status ON public.shop_orders (status);
CREATE INDEX IF NOT EXISTS idx_shop_orders_created_at ON public.shop_orders (created_at DESC);

DROP TRIGGER IF EXISTS trg_shop_orders_updated_at ON public.shop_orders;
CREATE TRIGGER trg_shop_orders_updated_at
  BEFORE UPDATE ON public.shop_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 5. Order Items
CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_order_id uuid NOT NULL REFERENCES public.shop_orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  recipe_id bigint NOT NULL REFERENCES public.recipes_db(id) ON DELETE RESTRICT,
  title_snapshot text NOT NULL,
  kit_type_snapshot text NOT NULL,
  serving_size integer NOT NULL CHECK (serving_size > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  line_total numeric(12,2) NOT NULL CHECK (line_total >= 0),
  weight_gram integer NOT NULL CHECK (weight_gram > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_shop_order_id ON public.order_items (shop_order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON public.order_items (product_id);

-- 6. Mock Payments
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  method text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'refunded')),
  va_number text,
  qris_payload text,
  phone_number text,
  paid_at timestamptz,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_order_id ON public.payments (order_id);

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 7. Shipments & Shipment Events
CREATE TABLE IF NOT EXISTS public.shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_order_id uuid NOT NULL UNIQUE REFERENCES public.shop_orders(id) ON DELETE CASCADE,
  courier text NOT NULL,
  tracking_number text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'packed', 'shipped', 'delivered')),
  shipped_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shipments_shop_order_id ON public.shipments (shop_order_id);

DROP TRIGGER IF EXISTS trg_shipments_updated_at ON public.shipments;
CREATE TRIGGER trg_shipments_updated_at
  BEFORE UPDATE ON public.shipments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.shipment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
  status text NOT NULL,
  description text NOT NULL,
  location text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shipment_events_shipment_id ON public.shipment_events (shipment_id, occurred_at DESC);

-- 8. Transactional, Idempotent Mock Payment Confirmation RPC
CREATE OR REPLACE FUNCTION public.confirm_mock_payment(
  p_order_id uuid,
  p_actor_id uuid,
  p_phone_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_shop RECORD;
  v_now timestamptz := now();
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pesanan tidak ditemukan';
  END IF;

  IF v_order.user_id <> v_actor AND NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_actor AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Anda tidak berwenang membayar pesanan ini';
  END IF;

  -- Idempotency check: if already paid, return cleanly without side effects
  IF v_order.payment_status = 'paid' THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_paid', true,
      'order_id', p_order_id
    );
  END IF;

  IF v_order.payment_status NOT IN ('unpaid', 'failed') THEN
    RAISE EXCEPTION 'Pesanan berstatus "%" dan tidak dapat dibayar', v_order.payment_status;
  END IF;

  IF v_order.expires_at <= v_now THEN
    UPDATE public.orders SET payment_status = 'expired' WHERE id = p_order_id;
    UPDATE public.payments SET status = 'expired' WHERE order_id = p_order_id;
    UPDATE public.shop_orders SET status = 'cancelled' WHERE order_id = p_order_id;
    RAISE EXCEPTION 'Waktu pembayaran pesanan telah kedaluwarsa';
  END IF;

  -- Lock products and deduct stock atomically
  FOR v_item IN
    SELECT oi.product_id, oi.quantity, oi.serving_size, oi.title_snapshot
    FROM public.order_items oi
    JOIN public.shop_orders so ON so.id = oi.shop_order_id
    WHERE so.order_id = p_order_id
    ORDER BY oi.product_id
  LOOP
    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_item.product_id
    FOR UPDATE;

    IF NOT FOUND OR v_product.status <> 'active' THEN
      RAISE EXCEPTION 'Produk "%" tidak lagi tersedia', v_item.title_snapshot;
    END IF;

    IF v_product.stock < v_item.quantity THEN
      RAISE EXCEPTION 'Stok produk "%" tidak mencukupi (tersisa %)', v_item.title_snapshot, v_product.stock;
    END IF;

    UPDATE public.products
    SET stock = stock - v_item.quantity
    WHERE id = v_item.product_id;
  END LOOP;

  -- Mark payment & order & shop_orders as paid
  UPDATE public.payments
  SET
    status = 'paid',
    paid_at = v_now,
    phone_number = COALESCE(p_phone_number, phone_number),
    failure_reason = NULL
  WHERE order_id = p_order_id;

  UPDATE public.orders
  SET
    payment_status = 'paid',
    paid_at = v_now
  WHERE id = p_order_id;

  UPDATE public.shop_orders
  SET status = 'paid'
  WHERE order_id = p_order_id;

  -- Clear matching items from customer cart
  DELETE FROM public.cart_items ci
  USING public.carts c
  WHERE ci.cart_id = c.id
    AND c.user_id = v_order.user_id
    AND EXISTS (
      SELECT 1
      FROM public.order_items oi
      JOIN public.shop_orders so ON so.id = oi.shop_order_id
      WHERE so.order_id = p_order_id
        AND oi.product_id = ci.product_id
        AND oi.serving_size = ci.serving_size
    );

  -- Customer notification
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (
    v_order.user_id,
    'Pembayaran Berhasil (Simulasi)',
    'Pembayaran untuk pesanan ' || v_order.order_number || ' telah diterima. Toko akan segera memproses kit Anda.',
    'success',
    '/orders/' || p_order_id::text
  );

  -- Notify each shop owner
  FOR v_shop IN
    SELECT DISTINCT s.owner_id, s.name, so.id AS shop_order_id
    FROM public.shop_orders so
    JOIN public.shops s ON s.id = so.shop_id
    WHERE so.order_id = p_order_id
  LOOP
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_shop.owner_id,
      'Pesanan Baru Dibayar!',
      'Pesanan ' || v_order.order_number || ' untuk ' || v_shop.name || ' telah dibayar dan siap dikonfirmasi.',
      'info',
      '/shop/dashboard/orders'
    );
  END LOOP;

  -- Audit log
  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (
    v_actor,
    'payment.mock_confirmed',
    'orders',
    p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status),
    jsonb_build_object('payment_status', 'paid', 'paid_at', v_now, 'grand_total', v_order.grand_total)
  );

  RETURN jsonb_build_object(
    'success', true,
    'already_paid', false,
    'order_id', p_order_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_mock_payment(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_mock_payment(uuid, uuid, text) TO authenticated, service_role;

-- 9. Expire unpaid orders older than 24h (stock was not deducted so nothing to restore)
CREATE OR REPLACE FUNCTION public.expire_unpaid_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
  v_ord RECORD;
BEGIN
  FOR v_ord IN
    SELECT id, order_number, user_id
    FROM public.orders
    WHERE payment_status = 'unpaid' AND expires_at <= now()
    FOR UPDATE
  LOOP
    UPDATE public.orders SET payment_status = 'expired' WHERE id = v_ord.id;
    UPDATE public.payments SET status = 'expired' WHERE order_id = v_ord.id;
    UPDATE public.shop_orders SET status = 'cancelled' WHERE order_id = v_ord.id AND status = 'awaiting_payment';

    INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
    VALUES (
      v_ord.user_id,
      'order.expired',
      'orders',
      v_ord.id::text,
      jsonb_build_object('payment_status', 'unpaid'),
      jsonb_build_object('payment_status', 'expired')
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_unpaid_orders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_unpaid_orders() TO authenticated, service_role;

-- 10. Enable RLS on Phase 3 tables
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_events ENABLE ROW LEVEL SECURITY;

-- Carts & Cart Items RLS
DROP POLICY IF EXISTS "carts_own" ON public.carts;
CREATE POLICY "carts_own"
  ON public.carts FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "cart_items_own" ON public.cart_items;
CREATE POLICY "cart_items_own"
  ON public.cart_items FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.user_id = (select auth.uid()))
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.user_id = (select auth.uid()))
  );

-- Addresses RLS
DROP POLICY IF EXISTS "addresses_own" ON public.addresses;
CREATE POLICY "addresses_own"
  ON public.addresses FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- Orders RLS
DROP POLICY IF EXISTS "orders_select_own_or_shop_or_admin" ON public.orders;
CREATE POLICY "orders_select_own_or_shop_or_admin"
  ON public.orders FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.shop_orders so
      JOIN public.shops s ON s.id = so.shop_id
      WHERE so.order_id = orders.id AND s.owner_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "orders_insert_own" ON public.orders;
CREATE POLICY "orders_insert_own"
  ON public.orders FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND payment_status = 'unpaid');

DROP POLICY IF EXISTS "orders_update_own_or_admin" ON public.orders;
CREATE POLICY "orders_update_own_or_admin"
  ON public.orders FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id OR public.is_admin())
  WITH CHECK (
    public.is_admin()
    OR ((select auth.uid()) = user_id AND payment_status IN ('failed', 'expired'))
  );

-- Shop Orders RLS
DROP POLICY IF EXISTS "shop_orders_select" ON public.shop_orders;
CREATE POLICY "shop_orders_select"
  ON public.shop_orders FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = (select auth.uid()))
    OR EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS "shop_orders_insert_customer" ON public.shop_orders;
CREATE POLICY "shop_orders_insert_customer"
  ON public.shop_orders FOR INSERT
  TO authenticated
  WITH CHECK (
    status = 'awaiting_payment'
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS "shop_orders_update_parties" ON public.shop_orders;
CREATE POLICY "shop_orders_update_parties"
  ON public.shop_orders FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = (select auth.uid()))
    OR EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = (select auth.uid()))
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = (select auth.uid()))
    OR EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = (select auth.uid()))
  );

-- Order Items RLS
DROP POLICY IF EXISTS "order_items_select" ON public.order_items;
CREATE POLICY "order_items_select"
  ON public.order_items FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.shop_orders so
      JOIN public.orders o ON o.id = so.order_id
      JOIN public.shops s ON s.id = so.shop_id
      WHERE so.id = shop_order_id
        AND (o.user_id = (select auth.uid()) OR s.owner_id = (select auth.uid()))
    )
  );

DROP POLICY IF EXISTS "order_items_insert_customer" ON public.order_items;
CREATE POLICY "order_items_insert_customer"
  ON public.order_items FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.shop_orders so
      JOIN public.orders o ON o.id = so.order_id
      WHERE so.id = shop_order_id AND o.user_id = (select auth.uid())
    )
  );

-- Payments RLS
DROP POLICY IF EXISTS "payments_select_own_or_admin" ON public.payments;
CREATE POLICY "payments_select_own_or_admin"
  ON public.payments FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS "payments_insert_own" ON public.payments;
CREATE POLICY "payments_insert_own"
  ON public.payments FOR INSERT
  TO authenticated
  WITH CHECK (
    status = 'pending'
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS "payments_update_own_or_admin" ON public.payments;
CREATE POLICY "payments_update_own_or_admin"
  ON public.payments FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = (select auth.uid()))
  )
  WITH CHECK (
    public.is_admin()
    OR (
      status IN ('failed', 'expired')
      AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = (select auth.uid()))
    )
  );

-- Shipments & Shipment Events RLS
DROP POLICY IF EXISTS "shipments_select_parties" ON public.shipments;
CREATE POLICY "shipments_select_parties"
  ON public.shipments FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.shop_orders so
      JOIN public.orders o ON o.id = so.order_id
      JOIN public.shops s ON s.id = so.shop_id
      WHERE so.id = shop_order_id
        AND (o.user_id = (select auth.uid()) OR s.owner_id = (select auth.uid()))
    )
  );

DROP POLICY IF EXISTS "shipments_manage_shop_or_admin" ON public.shipments;
CREATE POLICY "shipments_manage_shop_or_admin"
  ON public.shipments FOR ALL
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.shop_orders so
      JOIN public.shops s ON s.id = so.shop_id
      WHERE so.id = shop_order_id AND s.owner_id = (select auth.uid())
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.shop_orders so
      JOIN public.shops s ON s.id = so.shop_id
      WHERE so.id = shop_order_id AND s.owner_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "shipment_events_select_parties" ON public.shipment_events;
CREATE POLICY "shipment_events_select_parties"
  ON public.shipment_events FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.shipments sh
      JOIN public.shop_orders so ON so.id = sh.shop_order_id
      JOIN public.orders o ON o.id = so.order_id
      JOIN public.shops s ON s.id = so.shop_id
      WHERE sh.id = shipment_id
        AND (o.user_id = (select auth.uid()) OR s.owner_id = (select auth.uid()))
    )
  );

DROP POLICY IF EXISTS "shipment_events_insert_parties" ON public.shipment_events;
CREATE POLICY "shipment_events_insert_parties"
  ON public.shipment_events FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.shipments sh
      JOIN public.shop_orders so ON so.id = sh.shop_order_id
      JOIN public.orders o ON o.id = so.order_id
      JOIN public.shops s ON s.id = so.shop_id
      WHERE sh.id = shipment_id
        AND (o.user_id = (select auth.uid()) OR s.owner_id = (select auth.uid()))
    )
  );
