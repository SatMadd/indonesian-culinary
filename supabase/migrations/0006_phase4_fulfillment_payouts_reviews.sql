-- Phase 4: Fulfillment, Refunds, Settlement/Payouts, Verified Reviews & Admin Controls

-- 1. Extend profiles for suspension & admin user management
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_suspended boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspended_reason text;

-- 2. Extend shop_orders for cancellation reason & timestamps
ALTER TABLE public.shop_orders
  ADD COLUMN IF NOT EXISTS cancellation_reason text,
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

-- 3. Platform Settings (default commission rate, etc.)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.platform_settings (key, value)
VALUES ('default_commission_rate', '{"rate": 5.0}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 4. Refunds table (mock refunds when paid shop_orders are cancelled)
CREATE TABLE IF NOT EXISTS public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  shop_order_id uuid NOT NULL UNIQUE REFERENCES public.shop_orders(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refunds_order_id ON public.refunds (order_id);
CREATE INDEX IF NOT EXISTS idx_refunds_user_id ON public.refunds (user_id);

-- 5. Payouts table (shop payout requests processed by admin)
CREATE TABLE IF NOT EXISTS public.payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  bank_name text NOT NULL,
  account_number text NOT NULL,
  account_holder text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'paid', 'rejected')),
  notes text,
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payouts_shop_id ON public.payouts (shop_id);
CREATE INDEX IF NOT EXISTS idx_payouts_status ON public.payouts (status);

DROP TRIGGER IF EXISTS trg_payouts_updated_at ON public.payouts;
CREATE TRIGGER trg_payouts_updated_at
  BEFORE UPDATE ON public.payouts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 6. Payout Ledger table (one row per completed shop_order)
CREATE TABLE IF NOT EXISTS public.payout_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  shop_order_id uuid NOT NULL UNIQUE REFERENCES public.shop_orders(id) ON DELETE CASCADE,
  gross_amount numeric(12,2) NOT NULL CHECK (gross_amount >= 0),
  commission_rate numeric(5,2) NOT NULL CHECK (commission_rate >= 0 AND commission_rate <= 100),
  commission_amount numeric(12,2) NOT NULL CHECK (commission_amount >= 0),
  net_amount numeric(12,2) NOT NULL CHECK (net_amount >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  payout_id uuid REFERENCES public.payouts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payout_ledger_shop_id ON public.payout_ledger (shop_id, status);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_payout_id ON public.payout_ledger (payout_id);

-- 7. Verified Buyer Reviews (extend shop_reviews for both product & shop rating, 1 per order_item)
ALTER TABLE public.shop_reviews
  ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.products(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS shop_order_id uuid REFERENCES public.shop_orders(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS order_item_id uuid REFERENCES public.order_items(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS shop_rating integer CHECK (shop_rating IS NULL OR (shop_rating BETWEEN 1 AND 5));

CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_reviews_order_item_unique
  ON public.shop_reviews (order_item_id)
  WHERE order_item_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shop_reviews_product_id ON public.shop_reviews (product_id);

-- Views for Product, Shop, and Recipe average ratings (security_invoker = true)
CREATE OR REPLACE VIEW public.v_product_average_rating
WITH (security_invoker = true) AS
SELECT
  p.id AS product_id,
  COALESCE(round(avg(r.rating)::numeric, 2), 0)::numeric(4,2) AS avg_rating,
  count(r.id)::integer AS review_count
FROM public.products p
LEFT JOIN public.shop_reviews r ON r.product_id = p.id
GROUP BY p.id;

CREATE OR REPLACE VIEW public.v_shop_average_rating
WITH (security_invoker = true) AS
SELECT
  s.id AS shop_id,
  s.name AS shop_name,
  COALESCE(round(avg(COALESCE(r.shop_rating, r.rating))::numeric, 2), 5.00) AS avg_rating,
  count(r.id)::integer AS review_count
FROM public.shops s
LEFT JOIN public.shop_reviews r ON r.shop_id = s.id
WHERE s.status = 'approved'
GROUP BY s.id, s.name;

CREATE OR REPLACE VIEW public.v_recipe_average_rating
WITH (security_invoker = true) AS
SELECT
  p.recipe_id,
  COALESCE(round(avg(r.rating)::numeric, 2), 0)::numeric(4,2) AS avg_rating,
  count(r.id)::integer AS review_count
FROM public.products p
JOIN public.shop_reviews r ON r.product_id = p.id
GROUP BY p.recipe_id;

-- 8. Settlement Function (idempotent payout_ledger entry on shop_order completion)
CREATE OR REPLACE FUNCTION public.settle_shop_order(
  p_shop_order_id uuid,
  p_actor_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_so public.shop_orders%ROWTYPE;
  v_ledger_id uuid;
  v_net numeric(12,2);
BEGIN
  SELECT * INTO v_so FROM public.shop_orders WHERE id = p_shop_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shop order tidak ditemukan';
  END IF;

  SELECT id INTO v_ledger_id FROM public.payout_ledger WHERE shop_order_id = p_shop_order_id;
  IF v_ledger_id IS NOT NULL THEN
    RETURN v_ledger_id;
  END IF;

  v_net := GREATEST(0, v_so.subtotal - v_so.commission_amount);

  INSERT INTO public.payout_ledger (
    shop_id, shop_order_id, gross_amount, commission_rate, commission_amount, net_amount, status
  )
  VALUES (
    v_so.shop_id,
    v_so.id,
    v_so.subtotal,
    v_so.commission_rate,
    v_so.commission_amount,
    v_net,
    'pending'
  )
  RETURNING id INTO v_ledger_id;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, after_data)
  VALUES (
    p_actor_id,
    'settlement.ledger_created',
    'payout_ledger',
    v_ledger_id::text,
    jsonb_build_object(
      'shop_order_id', v_so.id,
      'gross_amount', v_so.subtotal,
      'commission_amount', v_so.commission_amount,
      'net_amount', v_net
    )
  );

  RETURN v_ledger_id;
END;
$$;

REVOKE ALL ON FUNCTION public.settle_shop_order(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.settle_shop_order(uuid, uuid) TO authenticated, service_role;

-- 9. Cancel Paid Shop Order RPC (mock refund + atomic stock restoration)
CREATE OR REPLACE FUNCTION public.cancel_paid_shop_order(
  p_shop_order_id uuid,
  p_reason text,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_so public.shop_orders%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_shop public.shops%ROWTYPE;
  v_item RECORD;
  v_refund_amount numeric(12,2);
  v_refund_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan';
  END IF;

  SELECT * INTO v_so FROM public.shop_orders WHERE id = p_shop_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pesanan toko tidak ditemukan';
  END IF;

  SELECT * INTO v_shop FROM public.shops WHERE id = v_so.shop_id;
  SELECT * INTO v_order FROM public.orders WHERE id = v_so.order_id FOR UPDATE;

  IF v_shop.owner_id <> v_actor AND NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_actor AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Anda tidak berwenang membatalkan pesanan toko ini';
  END IF;

  IF v_so.status NOT IN ('paid', 'confirmed', 'packed') THEN
    RAISE EXCEPTION 'Pesanan berstatus "%" tidak dapat dibatalkan dengan refund', v_so.status;
  END IF;

  -- Restore product stock atomically
  FOR v_item IN
    SELECT product_id, quantity FROM public.order_items WHERE shop_order_id = p_shop_order_id
  LOOP
    UPDATE public.products
    SET stock = stock + v_item.quantity
    WHERE id = v_item.product_id;
  END LOOP;

  v_refund_amount := v_so.subtotal + v_so.shipping_cost;

  INSERT INTO public.refunds (order_id, shop_order_id, user_id, amount, reason, status)
  VALUES (v_so.order_id, v_so.id, v_order.user_id, v_refund_amount, p_reason, 'completed')
  ON CONFLICT (shop_order_id) DO NOTHING
  RETURNING id INTO v_refund_id;

  UPDATE public.shop_orders
  SET status = 'refunded', cancellation_reason = p_reason
  WHERE id = p_shop_order_id;

  -- If all shop_orders under this order are refunded/cancelled, mark order & payment refunded
  IF NOT EXISTS (
    SELECT 1 FROM public.shop_orders
    WHERE order_id = v_so.order_id AND status NOT IN ('cancelled', 'refunded')
  ) THEN
    UPDATE public.orders SET payment_status = 'refunded' WHERE id = v_so.order_id;
    UPDATE public.payments SET status = 'refunded' WHERE order_id = v_so.order_id;
  END IF;

  INSERT INTO public.shipment_events (shipment_id, status, description, location)
  SELECT id, 'refunded', 'Pesanan dibatalkan & dana dikembalikan (simulasi): ' || p_reason, v_shop.city
  FROM public.shipments
  WHERE shop_order_id = p_shop_order_id;

  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (
    v_order.user_id,
    'Pesanan Dibatalkan & Refund Diproses',
    'Pesanan ' || v_order.order_number || ' dari ' || v_shop.name || ' dibatalkan (' || p_reason || '). Dana simulasi sebesar Rp ' || round(v_refund_amount)::text || ' telah dikembalikan.',
    'warning',
    '/orders/' || v_so.order_id::text
  );

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (
    v_actor,
    'shop_order.cancelled_with_refund',
    'shop_orders',
    p_shop_order_id::text,
    jsonb_build_object('status', v_so.status),
    jsonb_build_object('status', 'refunded', 'refund_id', v_refund_id, 'refund_amount', v_refund_amount, 'reason', p_reason)
  );

  RETURN jsonb_build_object('success', true, 'refund_id', v_refund_id, 'refund_amount', v_refund_amount);
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_paid_shop_order(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_paid_shop_order(uuid, text, uuid) TO authenticated, service_role;

-- 10. Auto-complete delivered orders after N days (default 3 days; p_days=0 for demo trigger)
CREATE OR REPLACE FUNCTION public.auto_complete_delivered_orders(p_days integer DEFAULT 3)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_so RECORD;
  v_count integer := 0;
  v_now timestamptz := now();
BEGIN
  FOR v_so IN
    SELECT so.id, so.order_id, so.shop_id, s.owner_id, s.name AS shop_name, o.user_id, o.order_number
    FROM public.shop_orders so
    JOIN public.shops s ON s.id = so.shop_id
    JOIN public.orders o ON o.id = so.order_id
    WHERE so.status = 'delivered'
      AND COALESCE(so.delivered_at, so.updated_at) <= (v_now - make_interval(days => GREATEST(0, p_days)))
    FOR UPDATE OF so
  LOOP
    UPDATE public.shop_orders
    SET status = 'completed', completed_at = v_now
    WHERE id = v_so.id;

    PERFORM public.settle_shop_order(v_so.id, v_so.user_id);

    INSERT INTO public.shipment_events (shipment_id, status, description)
    SELECT id, 'completed', 'Pesanan otomatis selesai setelah masa konfirmasi.'
    FROM public.shipments
    WHERE shop_order_id = v_so.id;

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_so.owner_id,
      'Dana Pesanan Masuk Saldo Tersedia',
      'Pesanan ' || v_so.order_number || ' telah selesai otomatis dan masuk ke buku besar pendapatan.',
      'success',
      '/shop/dashboard/earnings'
    );

    INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
    VALUES (
      NULL,
      'shop_order.auto_completed',
      'shop_orders',
      v_so.id::text,
      jsonb_build_object('status', 'delivered'),
      jsonb_build_object('status', 'completed', 'completed_at', v_now)
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.auto_complete_delivered_orders(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auto_complete_delivered_orders(integer) TO authenticated, service_role;

-- 11. Request Shop Payout RPC (atomic locking of pending ledger rows)
CREATE OR REPLACE FUNCTION public.request_shop_payout(
  p_shop_id uuid,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_shop public.shops%ROWTYPE;
  v_pay public.shop_payment_settings%ROWTYPE;
  v_total numeric(12,2);
  v_payout_id uuid;
  v_admin RECORD;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan';
  END IF;

  SELECT * INTO v_shop FROM public.shops WHERE id = p_shop_id;
  IF NOT FOUND OR (v_shop.owner_id <> v_actor AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'Anda tidak berwenang mengajukan pencairan untuk toko ini';
  END IF;

  SELECT * INTO v_pay FROM public.shop_payment_settings WHERE shop_id = p_shop_id;
  IF NOT FOUND OR COALESCE(v_pay.payout_bank_name, '') = '' OR COALESCE(v_pay.payout_account_number, '') = '' THEN
    RAISE EXCEPTION 'Lengkapi rekening bank pencairan di menu Pembayaran terlebih dahulu';
  END IF;

  SELECT COALESCE(sum(net_amount), 0) INTO v_total
  FROM public.payout_ledger
  WHERE shop_id = p_shop_id AND status = 'pending' AND payout_id IS NULL;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Tidak ada saldo tersedia untuk dicairkan';
  END IF;

  INSERT INTO public.payouts (
    shop_id, amount, bank_name, account_number, account_holder, status
  )
  VALUES (
    p_shop_id, v_total, v_pay.payout_bank_name, v_pay.payout_account_number, COALESCE(v_pay.payout_account_holder, v_shop.name), 'requested'
  )
  RETURNING id INTO v_payout_id;

  UPDATE public.payout_ledger
  SET payout_id = v_payout_id
  WHERE shop_id = p_shop_id AND status = 'pending' AND payout_id IS NULL;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, after_data)
  VALUES (
    v_actor,
    'payout.requested',
    'payouts',
    v_payout_id::text,
    jsonb_build_object('shop_id', p_shop_id, 'amount', v_total, 'bank_name', v_pay.payout_bank_name)
  );

  FOR v_admin IN SELECT id FROM public.profiles WHERE role = 'admin' LOOP
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_admin.id,
      'Permintaan Pencairan Dana Baru',
      v_shop.name || ' mengajukan pencairan dana sebesar Rp ' || round(v_total)::text,
      'info',
      '/admin'
    );
  END LOOP;

  RETURN jsonb_build_object('success', true, 'payout_id', v_payout_id, 'amount', v_total);
END;
$$;

REVOKE ALL ON FUNCTION public.request_shop_payout(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_shop_payout(uuid, uuid) TO authenticated, service_role;

-- 12. RLS Policies for Phase 4 Tables & Hardened Review Insert
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "platform_settings_read" ON public.platform_settings;
CREATE POLICY "platform_settings_read"
  ON public.platform_settings FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "platform_settings_admin_manage" ON public.platform_settings;
CREATE POLICY "platform_settings_admin_manage"
  ON public.platform_settings FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "refunds_select_parties" ON public.refunds;
CREATE POLICY "refunds_select_parties"
  ON public.refunds FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR (select auth.uid()) = user_id
    OR EXISTS (
      SELECT 1 FROM public.shop_orders so
      JOIN public.shops s ON s.id = so.shop_id
      WHERE so.id = shop_order_id AND s.owner_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "payouts_select_owner_or_admin" ON public.payouts;
CREATE POLICY "payouts_select_owner_or_admin"
  ON public.payouts FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS "payouts_admin_update" ON public.payouts;
CREATE POLICY "payouts_admin_update"
  ON public.payouts FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "payout_ledger_select_owner_or_admin" ON public.payout_ledger;
CREATE POLICY "payout_ledger_select_owner_or_admin"
  ON public.payout_ledger FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = (select auth.uid()))
  );

-- Replace shop_reviews insert policy to require verified completed purchase + 1 review per order_item
DROP POLICY IF EXISTS "shop_reviews_customer_insert" ON public.shop_reviews;
CREATE POLICY "shop_reviews_customer_insert"
  ON public.shop_reviews FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = user_id
    AND order_item_id IS NOT NULL
    AND product_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.order_items oi
      JOIN public.shop_orders so ON so.id = oi.shop_order_id
      JOIN public.orders o ON o.id = so.order_id
      WHERE oi.id = shop_reviews.order_item_id
        AND oi.product_id = shop_reviews.product_id
        AND so.id = shop_reviews.shop_order_id
        AND so.shop_id = shop_reviews.shop_id
        AND o.user_id = (select auth.uid())
        AND so.status = 'completed'
    )
  );
