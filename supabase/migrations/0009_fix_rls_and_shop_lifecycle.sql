-- =============================================================================
-- Migration 0009: Fix Cross-Table RLS Recursion, Shop Lifecycle State Machine,
--                 Transactional RPCs, Profiles Audit Trigger & Business Rules
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Extend public.shops schema with separate lifecycle columns & 'closed' status
-- ---------------------------------------------------------------------------
ALTER TABLE public.shops
  ADD COLUMN IF NOT EXISTS suspension_reason text,
  ADD COLUMN IF NOT EXISTS closed_reason text,
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id);

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.shops'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.shops DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.shops
  ADD CONSTRAINT shops_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'suspended', 'closed'));

-- Unique per (shop_id, recipe_id, serving_size)
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_shop_recipe_serving_unique
  ON public.products (shop_id, recipe_id, serving_size);

-- ---------------------------------------------------------------------------
-- 2. SECURITY DEFINER STABLE helper functions (break all RLS cycles)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_shop_owner_of(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shops s
    WHERE s.id = p_shop_id
      AND s.owner_id = (select auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_product_shop_owner(p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.products p
    JOIN public.shops s ON s.id = p.shop_id
    WHERE p.id = p_product_id
      AND s.owner_id = (select auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_product_purchasable_by(p_product_id uuid, p_buyer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.products p
    JOIN public.shops s ON s.id = p.shop_id
    WHERE p.id = p_product_id
      AND p.status = 'active'
      AND s.status = 'approved'
      AND s.is_open = true
      AND s.holiday_mode = false
      AND s.owner_id IS DISTINCT FROM p_buyer_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_order_customer(p_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.orders o
    WHERE o.id = p_order_id
      AND o.user_id = (select auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_order_shop_owner(p_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shop_orders so
    JOIN public.shops s ON s.id = so.shop_id
    WHERE so.order_id = p_order_id
      AND s.owner_id = (select auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_shop_order_participant(p_shop_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shop_orders so
    JOIN public.orders o ON o.id = so.order_id
    JOIN public.shops s ON s.id = so.shop_id
    WHERE so.id = p_shop_order_id
      AND (o.user_id = (select auth.uid()) OR s.owner_id = (select auth.uid()))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_shipment_participant(p_shipment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shipments sh
    JOIN public.shop_orders so ON so.id = sh.shop_order_id
    JOIN public.orders o ON o.id = so.order_id
    JOIN public.shops s ON s.id = so.shop_id
    WHERE sh.id = p_shipment_id
      AND (o.user_id = (select auth.uid()) OR s.owner_id = (select auth.uid()))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_verified_completed_order_item(
  p_order_item_id uuid,
  p_product_id uuid,
  p_shop_order_id uuid,
  p_shop_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.order_items oi
    JOIN public.shop_orders so ON so.id = oi.shop_order_id
    JOIN public.orders o ON o.id = so.order_id
    WHERE oi.id = p_order_item_id
      AND oi.product_id = p_product_id
      AND so.id = p_shop_order_id
      AND so.shop_id = p_shop_id
      AND o.user_id = (select auth.uid())
      AND so.status = 'completed'
  );
$$;

REVOKE ALL ON FUNCTION public.is_shop_owner_of(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_product_shop_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_product_purchasable_by(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_order_customer(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_order_shop_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_shop_order_participant(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_shipment_participant(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_verified_completed_order_item(uuid, uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_shop_owner_of(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.is_product_shop_owner(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.is_product_purchasable_by(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.is_order_customer(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.is_order_shop_owner(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.is_shop_order_participant(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.is_shipment_participant(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.is_verified_completed_order_item(uuid, uuid, uuid, uuid) FROM anon;

GRANT EXECUTE ON FUNCTION public.is_shop_owner_of(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_product_shop_owner(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_product_purchasable_by(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_order_customer(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_order_shop_owner(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_shop_order_participant(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_shipment_participant(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_verified_completed_order_item(uuid, uuid, uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Replace recursive & under-guarded RLS policies cleanly
-- ---------------------------------------------------------------------------

-- orders
DROP POLICY IF EXISTS "orders_select_own_or_shop_or_admin" ON public.orders;
CREATE POLICY "orders_select_own_or_shop_or_admin"
  ON public.orders FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR public.is_admin()
    OR public.is_order_shop_owner(id)
  );

-- shop_orders
DROP POLICY IF EXISTS "shop_orders_select" ON public.shop_orders;
CREATE POLICY "shop_orders_select"
  ON public.shop_orders FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_order_customer(order_id)
    OR public.is_shop_owner_of(shop_id)
  );

DROP POLICY IF EXISTS "shop_orders_insert_customer" ON public.shop_orders;
CREATE POLICY "shop_orders_insert_customer"
  ON public.shop_orders FOR INSERT
  TO authenticated
  WITH CHECK (
    status = 'awaiting_payment'
    AND public.is_order_customer(order_id)
    AND NOT public.is_shop_owner_of(shop_id)
    AND EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_id
        AND s.status = 'approved'
        AND s.is_open = true
        AND s.holiday_mode = false
    )
  );

DROP POLICY IF EXISTS "shop_orders_update_parties" ON public.shop_orders;
CREATE POLICY "shop_orders_update_parties"
  ON public.shop_orders FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_order_customer(order_id)
    OR public.is_shop_owner_of(shop_id)
  )
  WITH CHECK (
    public.is_admin()
    OR public.is_order_customer(order_id)
    OR public.is_shop_owner_of(shop_id)
  );

-- order_items
DROP POLICY IF EXISTS "order_items_select" ON public.order_items;
CREATE POLICY "order_items_select"
  ON public.order_items FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_shop_order_participant(shop_order_id)
  );

DROP POLICY IF EXISTS "order_items_insert_customer" ON public.order_items;
CREATE POLICY "order_items_insert_customer"
  ON public.order_items FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_shop_order_participant(shop_order_id)
    AND public.is_product_purchasable_by(product_id, (select auth.uid()))
  );

-- payments
DROP POLICY IF EXISTS "payments_select_own_or_admin" ON public.payments;
CREATE POLICY "payments_select_own_or_admin"
  ON public.payments FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_order_customer(order_id)
  );

DROP POLICY IF EXISTS "payments_insert_own" ON public.payments;
CREATE POLICY "payments_insert_own"
  ON public.payments FOR INSERT
  TO authenticated
  WITH CHECK (
    status = 'pending'
    AND public.is_order_customer(order_id)
  );

DROP POLICY IF EXISTS "payments_update_own_or_admin" ON public.payments;
CREATE POLICY "payments_update_own_or_admin"
  ON public.payments FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_order_customer(order_id)
  )
  WITH CHECK (
    public.is_admin()
    OR (status IN ('failed', 'expired') AND public.is_order_customer(order_id))
  );

-- shipments
DROP POLICY IF EXISTS "shipments_select_parties" ON public.shipments;
CREATE POLICY "shipments_select_parties"
  ON public.shipments FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_shop_order_participant(shop_order_id)
  );

DROP POLICY IF EXISTS "shipments_manage_shop_or_admin" ON public.shipments;
CREATE POLICY "shipments_manage_shop_or_admin"
  ON public.shipments FOR ALL
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_shop_order_participant(shop_order_id)
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shop_orders so
      WHERE so.id = shop_order_id
        AND public.is_shop_owner_of(so.shop_id)
    )
  );

-- shipment_events
DROP POLICY IF EXISTS "shipment_events_select_parties" ON public.shipment_events;
CREATE POLICY "shipment_events_select_parties"
  ON public.shipment_events FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_shipment_participant(shipment_id)
  );

DROP POLICY IF EXISTS "shipment_events_insert_parties" ON public.shipment_events;
CREATE POLICY "shipment_events_insert_parties"
  ON public.shipment_events FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR public.is_shipment_participant(shipment_id)
  );

-- refunds
DROP POLICY IF EXISTS "refunds_select_parties" ON public.refunds;
CREATE POLICY "refunds_select_parties"
  ON public.refunds FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR (select auth.uid()) = user_id
    OR public.is_shop_order_participant(shop_order_id)
  );

-- shop_reviews
DROP POLICY IF EXISTS "shop_reviews_customer_insert" ON public.shop_reviews;
CREATE POLICY "shop_reviews_customer_insert"
  ON public.shop_reviews FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = user_id
    AND order_item_id IS NOT NULL
    AND product_id IS NOT NULL
    AND public.is_verified_completed_order_item(order_item_id, product_id, shop_order_id, shop_id)
  );

-- cart_items: enforce anti-self-purchase & active/open/non-holiday shop on write
DROP POLICY IF EXISTS "cart_items_own" ON public.cart_items;
CREATE POLICY "cart_items_own"
  ON public.cart_items FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.user_id = (select auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.user_id = (select auth.uid())
    )
    AND public.is_product_purchasable_by(product_id, (select auth.uid()))
  );

-- Storage DELETE policies so owners deleting shop permanently & admins can purge files
DROP POLICY IF EXISTS "shop_docs_storage_delete" ON storage.objects;
CREATE POLICY "shop_docs_storage_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('shop-documents', 'shop-assets', 'product-images')
    AND (
      public.is_admin()
      OR (storage.foldername(name))[1] = (select auth.uid())::text
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Update guard_shop_protected_columns, confirm_mock_payment, profiles audit & auth trigger
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_shop_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.bypass_shop_guard', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_admin() AND current_setting('role', true) NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    IF NEW.status IS DISTINCT FROM OLD.status
      OR NEW.commission_rate IS DISTINCT FROM OLD.commission_rate
      OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
      OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
      OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
      OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason
      OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
      OR NEW.closed_reason IS DISTINCT FROM OLD.closed_reason
      OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
      OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
      OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
      OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'Only administrators or shop lifecycle RPCs may modify protected shop columns';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_orders_immutable_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.bypass_order_guard', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_admin() AND current_setting('role', true) NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.order_number IS DISTINCT FROM OLD.order_number
      OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
      OR NEW.shipping_total IS DISTINCT FROM OLD.shipping_total
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
      RAISE EXCEPTION 'Unauthorized modification of immutable order financial fields';
    END IF;
    IF NEW.payment_status = 'paid' AND OLD.payment_status IS DISTINCT FROM 'paid' THEN
      RAISE EXCEPTION 'Order payment must be confirmed via confirm_mock_payment RPC';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_shop_orders_immutable_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.bypass_order_guard', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_admin() AND current_setting('role', true) NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    IF NEW.order_id IS DISTINCT FROM OLD.order_id
      OR NEW.shop_id IS DISTINCT FROM OLD.shop_id
      OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
      OR NEW.shipping_cost IS DISTINCT FROM OLD.shipping_cost
      OR NEW.commission_rate IS DISTINCT FROM OLD.commission_rate
      OR NEW.commission_amount IS DISTINCT FROM OLD.commission_amount THEN
      RAISE EXCEPTION 'Unauthorized modification of immutable shop order financial fields';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Enforce anti-self-purchase and open/non-holiday shop inside confirm_mock_payment RPC
CREATE OR REPLACE FUNCTION public.confirm_mock_payment(
  p_order_id uuid,
  p_actor_id uuid,
  p_phone_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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

  -- Verify no self-purchase and every shop is still approved, open, and not on holiday
  FOR v_shop IN
    SELECT s.id, s.owner_id, s.name, s.status, s.is_open, s.holiday_mode
    FROM public.shop_orders so
    JOIN public.shops s ON s.id = so.shop_id
    WHERE so.order_id = p_order_id
  LOOP
    IF v_shop.owner_id = v_order.user_id THEN
      RAISE EXCEPTION 'Pemilik toko tidak dapat membeli produk dari toko sendiri';
    END IF;
    IF v_shop.status <> 'approved' OR NOT v_shop.is_open OR v_shop.holiday_mode THEN
      RAISE EXCEPTION 'Toko "%" sedang tidak menerima pesanan', v_shop.name;
    END IF;
  END LOOP;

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

  UPDATE public.payments
  SET
    status = 'paid',
    paid_at = v_now,
    phone_number = COALESCE(p_phone_number, phone_number),
    failure_reason = NULL
  WHERE order_id = p_order_id;

  PERFORM set_config('app.bypass_order_guard', 'on', true);

  UPDATE public.orders
  SET payment_status = 'paid', paid_at = v_now
  WHERE id = p_order_id;

  UPDATE public.shop_orders
  SET status = 'paid'
  WHERE order_id = p_order_id;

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

  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (
    v_order.user_id,
    'Pembayaran Berhasil (Simulasi)',
    'Pembayaran untuk pesanan ' || v_order.order_number || ' telah diterima. Toko akan segera memproses kit Anda.',
    'success',
    '/orders/' || p_order_id::text
  );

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

-- Audit trigger on public.profiles (especially role changes)
CREATE OR REPLACE FUNCTION public.audit_profiles_role_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid;
BEGIN
  v_actor := COALESCE((select auth.uid()), NEW.id);

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, after_data)
    VALUES (
      v_actor,
      'profile.created',
      'profiles',
      NEW.id::text,
      jsonb_build_object('role', NEW.role, 'display_name', NEW.display_name)
    );
  ELSIF TG_OP = 'UPDATE' AND OLD.role IS DISTINCT FROM NEW.role THEN
    INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
    VALUES (
      v_actor,
      'profile.role_changed',
      'profiles',
      NEW.id::text,
      jsonb_build_object('role', OLD.role),
      jsonb_build_object('role', NEW.role)
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_audit_role ON public.profiles;
CREATE TRIGGER trg_profiles_audit_role
  AFTER INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_profiles_role_changes();

-- Recreate / ensure auth.users -> profiles creation trigger cleanly
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, role)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(btrim(NEW.raw_user_meta_data->>'display_name'), ''),
      split_part(COALESCE(NEW.email, ''), '@', 1),
      'Pengguna Enaknyo'
    ),
    'customer'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_trigger RECORD;
BEGIN
  -- Remove any legacy profile-creation trigger regardless of its historical name.
  FOR v_trigger IN
    SELECT t.tgname
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE t.tgrelid = 'auth.users'::regclass
      AND NOT t.tgisinternal
      AND n.nspname = 'public'
      AND p.proname IN ('handle_new_user', 'handle_new_auth_user')
  LOOP
    EXECUTE format('DROP TRIGGER %I ON auth.users', v_trigger.tgname);
  END LOOP;

  CREATE TRIGGER trg_on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_auth_user();
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping auth.users trigger creation due to privileges; ensure auth trigger is configured.';
END $$;

-- ---------------------------------------------------------------------------
-- 5. Transactional Shop Role Sync & Lifecycle State Machine RPCs
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_owner_shop_role(p_owner_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current_role text;
  v_has_active_or_suspended boolean;
  v_next_role text;
BEGIN
  SELECT role INTO v_current_role FROM public.profiles WHERE id = p_owner_id;

  IF v_current_role = 'admin' THEN
    RETURN 'admin';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.shops
    WHERE owner_id = p_owner_id
      AND status IN ('approved', 'suspended')
  ) INTO v_has_active_or_suspended;

  v_next_role := CASE WHEN v_has_active_or_suspended THEN 'shop_owner' ELSE 'customer' END;

  INSERT INTO public.profiles (id, role)
  VALUES (p_owner_id, v_next_role)
  ON CONFLICT (id) DO UPDATE
    SET role = CASE WHEN public.profiles.role = 'admin' THEN 'admin' ELSE EXCLUDED.role END;

  RETURN v_next_role;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_owner_shop_role(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_owner_shop_role(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_owner_shop_role(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_shop_closure_eligibility(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_open_orders integer;
  v_unpaid_ledger numeric(12,2);
  v_pending_payouts integer;
  v_total_orders integer;
  v_total_ledger integer;
  v_total_reviews integer;
  v_blockers text[] := ARRAY[]::text[];
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NOT public.is_admin() AND NOT public.is_shop_owner_of(p_shop_id) THEN
      RAISE EXCEPTION 'Anda tidak berwenang melihat kelayakan penutupan toko ini.';
    END IF;
  ELSIF current_setting('role', true) NOT IN ('service_role', 'postgres', 'supabase_admin')
    AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Anda tidak berwenang melihat kelayakan penutupan toko ini.';
  END IF;

  SELECT count(*)::integer INTO v_open_orders
  FROM public.shop_orders
  WHERE shop_id = p_shop_id
    AND status NOT IN ('completed', 'cancelled', 'refunded');

  SELECT COALESCE(sum(net_amount), 0)::numeric(12,2) INTO v_unpaid_ledger
  FROM public.payout_ledger
  WHERE shop_id = p_shop_id
    AND status = 'pending';

  SELECT count(*)::integer INTO v_pending_payouts
  FROM public.payouts
  WHERE shop_id = p_shop_id
    AND status IN ('requested', 'approved');

  SELECT count(*)::integer INTO v_total_orders FROM public.shop_orders WHERE shop_id = p_shop_id;
  SELECT count(*)::integer INTO v_total_ledger FROM public.payout_ledger WHERE shop_id = p_shop_id;
  SELECT count(*)::integer INTO v_total_reviews FROM public.shop_reviews WHERE shop_id = p_shop_id;

  IF v_open_orders > 0 THEN
    v_blockers := array_append(v_blockers, format('Masih ada %s pesanan aktif yang belum selesai/dibatalkan.', v_open_orders));
  END IF;
  IF v_unpaid_ledger > 0 THEN
    v_blockers := array_append(v_blockers, format('Masih ada saldo buku besar yang belum dicairkan (Rp %s).', round(v_unpaid_ledger)::text));
  END IF;
  IF v_pending_payouts > 0 THEN
    v_blockers := array_append(v_blockers, format('Masih ada %s permintaan pencairan dana yang sedang diproses.', v_pending_payouts));
  END IF;

  RETURN jsonb_build_object(
    'can_close', array_length(v_blockers, 1) IS NULL,
    'close_blockers', to_jsonb(v_blockers),
    'can_delete_permanently', (v_total_orders = 0 AND v_total_ledger = 0 AND v_total_reviews = 0),
    'history_counts', jsonb_build_object(
      'orders', v_total_orders,
      'payout_ledger', v_total_ledger,
      'reviews', v_total_reviews
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_shop_closure_eligibility(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shop_closure_eligibility(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.transition_shop_status(
  p_shop_id uuid,
  p_next_status text,
  p_reason text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_is_admin boolean := false;
  v_shop public.shops%ROWTYPE;
  v_now timestamptz := now();
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_elig jsonb;
  v_blocker_text text;
  v_owner_role text;
  v_admin RECORD;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_actor AND role = 'admin'
  ) INTO v_is_admin;

  SELECT * INTO v_shop
  FROM public.shops
  WHERE id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Toko tidak ditemukan.';
  END IF;

  IF p_next_status NOT IN ('pending', 'approved', 'rejected', 'suspended', 'closed') THEN
    RAISE EXCEPTION 'Status toko "%" tidak dikenal.', p_next_status;
  END IF;

  -- Enforce strict state machine transitions
  IF NOT (
    (v_shop.status = 'pending'   AND p_next_status IN ('approved', 'rejected')) OR
    (v_shop.status = 'approved'  AND p_next_status IN ('suspended', 'closed')) OR
    (v_shop.status = 'suspended' AND p_next_status IN ('approved', 'closed')) OR
    (v_shop.status = 'rejected'  AND p_next_status = 'pending') OR
    (v_shop.status = 'closed'    AND p_next_status = 'pending')
  ) THEN
    RAISE EXCEPTION 'Transisi status toko tidak valid: % -> %', v_shop.status, p_next_status;
  END IF;

  -- Enforce caller permissions per transition
  IF p_next_status IN ('approved', 'rejected', 'suspended') THEN
    IF NOT v_is_admin THEN
      RAISE EXCEPTION 'Hanya admin yang dapat melakukan transisi ke status "%".', p_next_status;
    END IF;
  ELSIF p_next_status = 'pending' THEN
    IF v_shop.owner_id <> v_actor AND NOT v_is_admin THEN
      RAISE EXCEPTION 'Hanya pemilik toko yang dapat mengajukan ulang toko.';
    END IF;
  ELSIF p_next_status = 'closed' THEN
    IF v_shop.owner_id <> v_actor AND NOT v_is_admin THEN
      RAISE EXCEPTION 'Anda tidak berwenang menutup toko ini.';
    END IF;
  END IF;

  -- Require explicit reason for rejection, suspension, or closure
  IF p_next_status IN ('rejected', 'suspended', 'closed') AND v_reason IS NULL THEN
    RAISE EXCEPTION 'Alasan wajib diisi untuk status "%".', p_next_status;
  END IF;

  -- Block closure if open orders, unpaid ledger, or pending payouts exist
  IF p_next_status = 'closed' THEN
    v_elig := public.get_shop_closure_eligibility(p_shop_id);
    IF NOT COALESCE((v_elig->>'can_close')::boolean, false) THEN
      SELECT string_agg(val, ' ') INTO v_blocker_text
      FROM jsonb_array_elements_text(v_elig->'close_blockers') AS val;
      RAISE EXCEPTION 'Toko belum dapat ditutup: %', v_blocker_text;
    END IF;
  END IF;

  -- Allow RPC update through guard_shop_protected_columns trigger
  PERFORM set_config('app.bypass_shop_guard', 'on', true);

  IF p_next_status = 'approved' THEN
    UPDATE public.shops
    SET
      status = 'approved',
      approved_at = COALESCE(approved_at, v_now),
      approved_by = COALESCE(approved_by, v_actor),
      reviewed_by = v_actor,
      reviewed_at = v_now,
      rejection_reason = NULL,
      suspension_reason = NULL
    WHERE id = p_shop_id;

    UPDATE public.shop_documents
    SET status = 'approved'
    WHERE shop_id = p_shop_id AND status = 'pending';

    INSERT INTO public.shipping_settings (shop_id, origin_city, origin_province)
    VALUES (p_shop_id, v_shop.city, v_shop.province)
    ON CONFLICT (shop_id) DO NOTHING;

    INSERT INTO public.shop_payment_settings (shop_id)
    VALUES (p_shop_id)
    ON CONFLICT (shop_id) DO NOTHING;

    v_owner_role := public.sync_owner_shop_role(v_shop.owner_id);

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_shop.owner_id,
      CASE WHEN v_shop.status = 'suspended' THEN 'Toko Diaktifkan Kembali' ELSE 'Toko Disetujui!' END,
      CASE
        WHEN v_shop.status = 'suspended' THEN format('Toko "%s" telah diaktifkan kembali oleh admin dan siap beroperasi.', v_shop.name)
        ELSE format('Selamat! Toko "%s" telah disetujui. Buka Dashboard Toko untuk mulai menjual meal-kit.', v_shop.name)
      END,
      'success',
      '/shop/dashboard'
    );

  ELSIF p_next_status = 'rejected' THEN
    UPDATE public.shops
    SET
      status = 'rejected',
      rejection_reason = v_reason,
      reviewed_by = v_actor,
      reviewed_at = v_now
    WHERE id = p_shop_id;

    UPDATE public.shop_documents
    SET status = 'rejected'
    WHERE shop_id = p_shop_id AND status = 'pending';

    v_owner_role := public.sync_owner_shop_role(v_shop.owner_id);

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_shop.owner_id,
      'Pengajuan Toko Ditolak',
      format('Pengajuan toko "%s" ditolak: %s', v_shop.name, v_reason),
      'error',
      '/shop/status'
    );

  ELSIF p_next_status = 'suspended' THEN
    UPDATE public.shops
    SET
      status = 'suspended',
      suspension_reason = v_reason,
      suspended_at = v_now
    WHERE id = p_shop_id;

    v_owner_role := public.sync_owner_shop_role(v_shop.owner_id);

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_shop.owner_id,
      'Toko Ditangguhkan',
      format('Toko "%s" ditangguhkan sementara: %s', v_shop.name, v_reason),
      'warning',
      '/shop/status'
    );

  ELSIF p_next_status = 'closed' THEN
    UPDATE public.shops
    SET
      status = 'closed',
      closed_reason = v_reason,
      closed_at = v_now,
      is_open = false
    WHERE id = p_shop_id;

    UPDATE public.products
    SET status = 'inactive'
    WHERE shop_id = p_shop_id AND status = 'active';

    v_owner_role := public.sync_owner_shop_role(v_shop.owner_id);

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_shop.owner_id,
      'Toko Ditutup',
      format('Toko "%s" telah ditutup (%s). Semua produk dinonaktifkan.', v_shop.name, v_reason),
      'info',
      '/shop/status'
    );

    FOR v_admin IN SELECT id FROM public.profiles WHERE role = 'admin' AND id <> v_actor LOOP
      INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (
        v_admin.id,
        'Toko Ditutup',
        format('Toko "%s" telah ditutup (%s).', v_shop.name, v_reason),
        'info',
        '/admin/shops/' || p_shop_id::text
      );
    END LOOP;

  ELSIF p_next_status = 'pending' THEN
    UPDATE public.shops
    SET
      status = 'pending',
      rejection_reason = NULL,
      closed_reason = NULL,
      reviewed_by = NULL,
      reviewed_at = NULL
    WHERE id = p_shop_id;

    v_owner_role := public.sync_owner_shop_role(v_shop.owner_id);

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_shop.owner_id,
      'Pengajuan Toko Dikirim Ulang',
      format('Toko "%s" diajukan ulang dan menunggu verifikasi admin.', v_shop.name),
      'info',
      '/shop/status'
    );

    FOR v_admin IN SELECT id FROM public.profiles WHERE role = 'admin' LOOP
      INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (
        v_admin.id,
        'Pengajuan Ulang Toko',
        format('Toko "%s" mengajukan verifikasi ulang.', v_shop.name),
        'info',
        '/admin/shops/' || p_shop_id::text
      );
    END LOOP;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (
    v_actor,
    'shop.transitioned',
    'shops',
    p_shop_id::text,
    jsonb_build_object('status', v_shop.status),
    jsonb_build_object(
      'status', p_next_status,
      'reason', v_reason,
      'owner_role', v_owner_role,
      'server_timestamp', v_now
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'shop_id', p_shop_id,
    'from_status', v_shop.status,
    'to_status', p_next_status,
    'owner_role', v_owner_role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.transition_shop_status(uuid, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_shop_status(uuid, text, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_shop_permanently(
  p_shop_id uuid,
  p_confirm_name text,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_is_admin boolean := false;
  v_shop public.shops%ROWTYPE;
  v_elig jsonb;
  v_doc_paths text[];
  v_asset_urls text[];
  v_owner_role text;
  v_admin RECORD;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_actor AND role = 'admin'
  ) INTO v_is_admin;

  SELECT * INTO v_shop
  FROM public.shops
  WHERE id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Toko tidak ditemukan.';
  END IF;

  IF v_shop.owner_id <> v_actor AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Anda tidak berwenang menghapus toko ini.';
  END IF;

  IF btrim(COALESCE(p_confirm_name, '')) <> btrim(v_shop.name) THEN
    RAISE EXCEPTION 'Konfirmasi nama toko tidak cocok. Ketik "%" persis untuk melanjutkan.', v_shop.name;
  END IF;

  v_elig := public.get_shop_closure_eligibility(p_shop_id);
  IF NOT COALESCE((v_elig->>'can_delete_permanently')::boolean, false) THEN
    RAISE EXCEPTION 'Toko tidak dapat dihapus permanen karena memiliki riwayat pesanan, buku besar, atau ulasan. Gunakan "Tutup Toko".';
  END IF;

  SELECT COALESCE(array_agg(file_url), ARRAY[]::text[]) INTO v_doc_paths
  FROM public.shop_documents
  WHERE shop_id = p_shop_id;

  SELECT COALESCE(array_agg(pi.image_url), ARRAY[]::text[]) INTO v_asset_urls
  FROM public.product_images pi
  JOIN public.products p ON p.id = pi.product_id
  WHERE p.shop_id = p_shop_id;

  PERFORM set_config('app.bypass_shop_guard', 'on', true);

  DELETE FROM public.product_images
  WHERE product_id IN (SELECT id FROM public.products WHERE shop_id = p_shop_id);

  DELETE FROM public.products WHERE shop_id = p_shop_id;
  DELETE FROM public.shipping_settings WHERE shop_id = p_shop_id;
  DELETE FROM public.shop_payment_settings WHERE shop_id = p_shop_id;
  DELETE FROM public.shop_documents WHERE shop_id = p_shop_id;
  DELETE FROM public.shops WHERE id = p_shop_id;

  v_owner_role := public.sync_owner_shop_role(v_shop.owner_id);

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (
    v_actor,
    'shop.permanently_deleted',
    'shops',
    p_shop_id::text,
    jsonb_build_object('name', v_shop.name, 'slug', v_shop.slug, 'status', v_shop.status),
    jsonb_build_object('owner_role', v_owner_role)
  );

  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (
    v_shop.owner_id,
    'Toko Dihapus Permanen',
    format('Toko "%s" beserta seluruh data produk dan dokumen telah dihapus permanen.', v_shop.name),
    'info',
    '/shop/register'
  );

  FOR v_admin IN SELECT id FROM public.profiles WHERE role = 'admin' AND id <> v_actor LOOP
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_admin.id,
      'Toko Dihapus Permanen',
      format('Pemilik menghapus permanen toko "%s".', v_shop.name),
      'info',
      '/admin'
    );
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'deleted_shop_id', p_shop_id,
    'owner_role', v_owner_role,
    'document_paths', to_jsonb(v_doc_paths),
    'asset_urls', to_jsonb(v_asset_urls),
    'logo_url', v_shop.logo_url,
    'banner_url', v_shop.banner_url
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_shop_permanently(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_shop_permanently(uuid, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_force_deactivate_product(
  p_product_id uuid,
  p_reason text,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_is_admin boolean := false;
  v_prod public.products%ROWTYPE;
  v_shop public.shops%ROWTYPE;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_actor AND role = 'admin') INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Hanya admin yang dapat menonaktifkan produk secara paksa.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'Alasan penonaktifan produk wajib diisi.';
  END IF;

  SELECT * INTO v_prod FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produk tidak ditemukan.';
  END IF;

  SELECT * INTO v_shop FROM public.shops WHERE id = v_prod.shop_id;

  UPDATE public.products
  SET status = 'inactive'
  WHERE id = p_product_id;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (
    v_actor,
    'product.force_deactivated',
    'products',
    p_product_id::text,
    jsonb_build_object('status', v_prod.status),
    jsonb_build_object('status', 'inactive', 'reason', v_reason, 'shop_id', v_shop.id)
  );

  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (
    v_shop.owner_id,
    'Produk Dinonaktifkan Admin',
    format('Produk "%s" dinonaktifkan oleh admin: %s', v_prod.title, v_reason),
    'warning',
    '/shop/dashboard/products'
  );

  RETURN jsonb_build_object('success', true, 'product_id', p_product_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_force_deactivate_product(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_force_deactivate_product(uuid, text, uuid) TO authenticated, service_role;
