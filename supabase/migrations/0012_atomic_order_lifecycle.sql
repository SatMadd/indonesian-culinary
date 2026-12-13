-- Keep multi-row order lifecycle transitions atomic. This migration is additive;
-- migrations 0001-0011 remain unchanged.

CREATE OR REPLACE FUNCTION public.advance_courier_step(
  p_shop_order_id uuid,
  p_stage text,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_so public.shop_orders%ROWTYPE;
  v_shop public.shops%ROWTYPE;
  v_shipment public.shipments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_previous text;
  v_description text;
  v_now timestamptz := now();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Autentikasi diperlukan'; END IF;
  IF p_stage NOT IN ('picked_up', 'in_transit', 'out_for_delivery', 'delivered') THEN
    RAISE EXCEPTION 'Tahap pengiriman tidak valid';
  END IF;

  SELECT * INTO v_so FROM public.shop_orders WHERE id = p_shop_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan toko tidak ditemukan'; END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id = v_so.shop_id;
  IF NOT FOUND OR (v_shop.owner_id <> v_actor AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'Anda tidak berwenang memperbarui pengiriman ini';
  END IF;
  IF v_so.status <> 'shipped' THEN
    RAISE EXCEPTION 'Tahap kurir hanya dapat diperbarui untuk pesanan berstatus shipped';
  END IF;

  SELECT * INTO v_shipment FROM public.shipments
  WHERE shop_order_id = p_shop_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data pengiriman untuk pesanan ini tidak ditemukan'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_so.order_id;

  IF EXISTS (SELECT 1 FROM public.shipment_events WHERE shipment_id = v_shipment.id AND status = p_stage) THEN
    RETURN jsonb_build_object('success', true, 'already_applied', true, 'stage', p_stage);
  END IF;

  v_previous := CASE p_stage
    WHEN 'picked_up' THEN 'shipped'
    WHEN 'in_transit' THEN 'picked_up'
    WHEN 'out_for_delivery' THEN 'in_transit'
    WHEN 'delivered' THEN 'out_for_delivery'
  END;
  IF NOT EXISTS (
    SELECT 1 FROM public.shipment_events
    WHERE shipment_id = v_shipment.id AND status = v_previous
  ) THEN
    RAISE EXCEPTION 'Tahap pengiriman sebelumnya (%) belum tercatat', v_previous;
  END IF;

  v_description := CASE p_stage
    WHEN 'picked_up' THEN 'Paket telah dijemput kurir.'
    WHEN 'in_transit' THEN 'Paket sedang dalam perjalanan.'
    WHEN 'out_for_delivery' THEN 'Paket sedang diantar ke alamat penerima.'
    WHEN 'delivered' THEN 'Paket telah tiba di alamat tujuan.'
  END;

  IF p_stage = 'delivered' THEN
    UPDATE public.shipments SET status = 'delivered', delivered_at = v_now WHERE id = v_shipment.id;
    UPDATE public.shop_orders SET status = 'delivered', delivered_at = v_now WHERE id = v_so.id;
  END IF;

  INSERT INTO public.shipment_events (shipment_id, status, description, location)
  VALUES (v_shipment.id, p_stage, v_description,
    CASE WHEN p_stage = 'delivered' THEN 'Alamat Penerima' ELSE v_shop.city END);

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (v_actor, 'shipment.stage_updated', 'shipments', v_shipment.id::text,
    jsonb_build_object('status', v_shipment.status), jsonb_build_object('status', p_stage, 'shop_order_id', v_so.id));

  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (v_order.user_id,
    CASE WHEN p_stage = 'delivered' THEN 'Paket Tiba (' || v_order.order_number || ')'
      ELSE 'Pelacakan ' || v_order.order_number END,
    CASE WHEN p_stage = 'delivered'
      THEN 'Paket dari ' || v_shop.name || ' telah tiba! Silakan klik "Pesanan Diterima" pada detail pesanan.'
      ELSE v_description END,
    CASE WHEN p_stage = 'delivered' THEN 'success' ELSE 'info' END,
    '/orders/' || v_so.order_id::text);

  RETURN jsonb_build_object('success', true, 'already_applied', false, 'stage', p_stage);
END;
$$;

REVOKE ALL ON FUNCTION public.advance_courier_step(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_courier_step(uuid, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.confirm_order_received(
  p_shop_order_id uuid,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_so public.shop_orders%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_shop public.shops%ROWTYPE;
  v_shipment public.shipments%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Autentikasi diperlukan'; END IF;
  SELECT * INTO v_so FROM public.shop_orders WHERE id = p_shop_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan toko tidak ditemukan'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_so.order_id FOR UPDATE;
  IF v_order.user_id <> v_actor THEN RAISE EXCEPTION 'Anda tidak berwenang mengonfirmasi pesanan ini'; END IF;
  IF v_so.status NOT IN ('delivered', 'completed') THEN
    RAISE EXCEPTION 'Pesanan belum berstatus delivered';
  END IF;
  SELECT * INTO v_shipment FROM public.shipments WHERE shop_order_id = v_so.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data pengiriman untuk pesanan ini tidak ditemukan'; END IF;
  IF v_shipment.status <> 'delivered' THEN RAISE EXCEPTION 'Status pengiriman belum delivered'; END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id = v_so.shop_id;

  IF v_so.status <> 'completed' THEN
    UPDATE public.shop_orders SET status = 'completed', completed_at = v_now WHERE id = v_so.id;
    INSERT INTO public.shipment_events (shipment_id, status, description)
    VALUES (v_shipment.id, 'completed', 'Pesanan telah diterima dan dikonfirmasi selesai oleh pembeli.');
    INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
    VALUES (v_actor, 'shop_order.completed_by_customer', 'shop_orders', v_so.id::text,
      jsonb_build_object('status', v_so.status), jsonb_build_object('status', 'completed', 'completed_at', v_now));
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (v_shop.owner_id, 'Pesanan Selesai & Dana Masuk Saldo',
      'Pembeli mengonfirmasi pesanan ' || v_order.order_number || ' dari ' || v_shop.name || '. Pendapatan bersih telah dicatat di buku besar.',
      'success', '/shop/dashboard/earnings');
  END IF;

  PERFORM public.settle_shop_order(v_so.id, v_actor);
  RETURN jsonb_build_object('success', true, 'status', 'completed', 'order_id', v_so.order_id);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_order_received(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_order_received(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.process_shop_payout(
  p_payout_id uuid,
  p_next_status text,
  p_notes text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_payout public.payouts%ROWTYPE;
  v_shop public.shops%ROWTYPE;
  v_ledger_count integer;
  v_now timestamptz := now();
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_actor AND role = 'admin') THEN
    RAISE EXCEPTION 'Hanya admin yang dapat memproses payout';
  END IF;
  IF p_next_status NOT IN ('approved', 'paid', 'rejected') THEN RAISE EXCEPTION 'Status payout tidak valid'; END IF;

  SELECT * INTO v_payout FROM public.payouts WHERE id = p_payout_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data payout tidak ditemukan'; END IF;
  IF NOT ((v_payout.status = 'requested' AND p_next_status IN ('approved', 'paid', 'rejected'))
    OR (v_payout.status = 'approved' AND p_next_status IN ('paid', 'rejected'))) THEN
    RAISE EXCEPTION 'Payout berstatus % tidak dapat diubah menjadi %', v_payout.status, p_next_status;
  END IF;

  SELECT count(*) INTO v_ledger_count FROM public.payout_ledger WHERE payout_id = p_payout_id;
  IF v_ledger_count = 0 THEN RAISE EXCEPTION 'Baris ledger untuk payout ini tidak ditemukan'; END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id = v_payout.shop_id;

  IF p_next_status = 'paid' THEN
    UPDATE public.payout_ledger SET status = 'paid' WHERE payout_id = p_payout_id;
  ELSIF p_next_status = 'rejected' THEN
    UPDATE public.payout_ledger SET payout_id = NULL WHERE payout_id = p_payout_id;
  END IF;

  UPDATE public.payouts SET status = p_next_status, reviewed_by = v_actor, reviewed_at = v_now,
    paid_at = CASE WHEN p_next_status = 'paid' THEN v_now ELSE paid_at END,
    notes = COALESCE(NULLIF(btrim(p_notes), ''), notes)
  WHERE id = p_payout_id;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (v_actor, 'payout.' || p_next_status, 'payouts', p_payout_id::text,
    jsonb_build_object('status', v_payout.status),
    jsonb_build_object('status', p_next_status, 'amount', v_payout.amount, 'notes', COALESCE(NULLIF(btrim(p_notes), ''), v_payout.notes)));

  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (v_shop.owner_id, 'Status Payout: ' || upper(p_next_status),
    CASE p_next_status
      WHEN 'paid' THEN 'Pencairan dana ' || v_shop.name || ' sebesar Rp ' || round(v_payout.amount)::text || ' telah ditandai dibayar.'
      WHEN 'approved' THEN 'Pengajuan pencairan dana ' || v_shop.name || ' telah disetujui admin.'
      ELSE 'Pengajuan pencairan dana ' || v_shop.name || ' ditolak' || CASE WHEN NULLIF(btrim(p_notes), '') IS NULL THEN '' ELSE ': ' || btrim(p_notes) END || '. Saldo dikembalikan ke saldo tersedia.'
    END,
    CASE WHEN p_next_status = 'rejected' THEN 'warning' ELSE 'success' END,
    '/shop/dashboard/earnings');

  RETURN jsonb_build_object('success', true, 'status', p_next_status);
END;
$$;

REVOKE ALL ON FUNCTION public.process_shop_payout(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_shop_payout(uuid, text, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_mock_payment_outcome(
  p_order_id uuid,
  p_outcome text,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Autentikasi diperlukan'; END IF;
  IF p_outcome NOT IN ('failed', 'expired') THEN RAISE EXCEPTION 'Status pembayaran tidak valid'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan tidak ditemukan'; END IF;
  IF v_order.user_id <> v_actor THEN RAISE EXCEPTION 'Anda tidak berwenang mengubah pembayaran pesanan ini'; END IF;
  IF v_order.payment_status NOT IN ('unpaid', 'failed') OR (p_outcome = 'failed' AND v_order.payment_status = 'failed') THEN
    RAISE EXCEPTION 'Pesanan berstatus % dan tidak dapat diubah menjadi %', v_order.payment_status, p_outcome;
  END IF;
  SELECT * INTO v_payment FROM public.payments WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data pembayaran untuk pesanan ini tidak ditemukan'; END IF;

  UPDATE public.orders SET payment_status = p_outcome WHERE id = p_order_id;
  UPDATE public.payments SET status = p_outcome,
    failure_reason = CASE WHEN p_outcome = 'failed' THEN 'Simulasi kegagalan pembayaran oleh pengguna' ELSE failure_reason END
  WHERE id = v_payment.id;
  IF p_outcome = 'expired' THEN
    UPDATE public.shop_orders SET status = 'cancelled'
    WHERE order_id = p_order_id AND status = 'awaiting_payment';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (v_actor, CASE WHEN p_outcome = 'failed' THEN 'payment.mock_failed' ELSE 'order.mock_expired' END,
    'orders', p_order_id::text, jsonb_build_object('payment_status', v_order.payment_status),
    jsonb_build_object('payment_status', p_outcome));
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (v_actor, CASE WHEN p_outcome = 'failed' THEN 'Pembayaran Gagal' ELSE 'Waktu Pembayaran Habis' END,
    CASE WHEN p_outcome = 'failed' THEN 'Pembayaran pesanan ' || v_order.order_number || ' gagal.'
      ELSE 'Waktu pembayaran pesanan ' || v_order.order_number || ' telah berakhir.' END,
    'warning', '/orders/' || p_order_id::text);
  RETURN jsonb_build_object('success', true, 'payment_status', p_outcome);
END;
$$;

REVOKE ALL ON FUNCTION public.set_mock_payment_outcome(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_mock_payment_outcome(uuid, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_shop_fulfillment(
  p_shop_order_id uuid,
  p_next_status text,
  p_tracking_number text DEFAULT NULL,
  p_courier text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_so public.shop_orders%ROWTYPE;
  v_shop public.shops%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_shipment public.shipments%ROWTYPE;
  v_now timestamptz := now();
  v_description text;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Autentikasi diperlukan'; END IF;
  IF p_next_status NOT IN ('confirmed', 'packed', 'shipped') THEN RAISE EXCEPTION 'Status pemenuhan pesanan tidak valid'; END IF;
  IF p_next_status = 'shipped' AND (p_tracking_number IS NULL OR length(btrim(p_tracking_number)) < 4) THEN
    RAISE EXCEPTION 'Nomor resi wajib diisi minimal 4 karakter saat mengirim pesanan';
  END IF;

  SELECT * INTO v_so FROM public.shop_orders WHERE id = p_shop_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan toko tidak ditemukan'; END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id = v_so.shop_id;
  IF NOT FOUND OR (v_shop.owner_id <> v_actor AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'Anda tidak berwenang memperbarui pesanan toko ini';
  END IF;
  IF NOT ((v_so.status = 'paid' AND p_next_status = 'confirmed')
    OR (v_so.status = 'confirmed' AND p_next_status = 'packed')
    OR (v_so.status = 'packed' AND p_next_status = 'shipped')) THEN
    RAISE EXCEPTION 'Pesanan berstatus % tidak dapat diubah menjadi %', v_so.status, p_next_status;
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_so.order_id;
  SELECT * INTO v_shipment FROM public.shipments WHERE shop_order_id = v_so.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data pengiriman untuk pesanan ini tidak ditemukan'; END IF;

  UPDATE public.shop_orders SET status = p_next_status,
    tracking_number = CASE WHEN p_next_status = 'shipped' THEN btrim(p_tracking_number) ELSE tracking_number END,
    courier = CASE WHEN p_next_status = 'shipped' THEN COALESCE(p_courier, courier) ELSE courier END
  WHERE id = v_so.id;

  IF p_next_status = 'packed' THEN
    UPDATE public.shipments SET status = 'packed' WHERE id = v_shipment.id;
  ELSIF p_next_status = 'shipped' THEN
    UPDATE public.shipments SET status = 'shipped', shipped_at = v_now,
      courier = COALESCE(p_courier, courier), tracking_number = btrim(p_tracking_number)
    WHERE id = v_shipment.id;
  END IF;

  v_description := CASE p_next_status
    WHEN 'confirmed' THEN 'Pesanan diterima dan dikonfirmasi oleh ' || v_shop.name || '.'
    WHEN 'packed' THEN 'Meal-kit sedang dikemas oleh ' || v_shop.name || '.'
    ELSE 'Paket diserahkan ke kurir (' || upper(COALESCE(p_courier, v_so.courier)) || ') dengan resi ' || btrim(p_tracking_number) || '.'
  END;
  INSERT INTO public.shipment_events (shipment_id, status, description, location)
  VALUES (v_shipment.id, p_next_status, v_description, v_shop.city);
  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (v_actor, 'shop_order.' || p_next_status, 'shop_orders', v_so.id::text,
    jsonb_build_object('status', v_so.status),
    jsonb_build_object('status', p_next_status, 'courier', COALESCE(p_courier, v_so.courier), 'tracking_number', COALESCE(p_tracking_number, v_so.tracking_number)));
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (v_order.user_id, 'Update Pesanan ' || v_order.order_number,
    'Pesanan dari ' || v_shop.name || ' kini berstatus "' || p_next_status || '".', 'info', '/orders/' || v_so.order_id::text);
  RETURN jsonb_build_object('success', true, 'status', p_next_status);
END;
$$;

REVOKE ALL ON FUNCTION public.update_shop_fulfillment(uuid, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_shop_fulfillment(uuid, text, text, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.submit_verified_order_review(
  p_order_item_id uuid,
  p_rating integer,
  p_shop_rating integer,
  p_comment text,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_item public.order_items%ROWTYPE;
  v_so public.shop_orders%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_shop public.shops%ROWTYPE;
  v_review public.shop_reviews%ROWTYPE;
  v_comment text := btrim(p_comment);
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Autentikasi diperlukan'; END IF;
  IF p_rating NOT BETWEEN 1 AND 5 OR p_shop_rating NOT BETWEEN 1 AND 5 OR length(v_comment) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Data ulasan tidak valid';
  END IF;
  SELECT * INTO v_item FROM public.order_items WHERE id = p_order_item_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item pesanan tidak ditemukan'; END IF;
  SELECT * INTO v_so FROM public.shop_orders WHERE id = v_item.shop_order_id;
  IF v_so.status <> 'completed' THEN RAISE EXCEPTION 'Ulasan hanya dapat diberikan setelah pesanan selesai'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_so.order_id;
  IF v_order.user_id <> v_actor THEN RAISE EXCEPTION 'Hanya pembeli terverifikasi yang dapat memberikan ulasan'; END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id = v_so.shop_id;

  INSERT INTO public.shop_reviews (shop_id, user_id, product_id, shop_order_id, order_item_id, rating, shop_rating, comment)
  VALUES (v_so.shop_id, v_actor, v_item.product_id, v_so.id, v_item.id, p_rating, p_shop_rating, v_comment)
  RETURNING * INTO v_review;
  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, after_data)
  VALUES (v_actor, 'review.submitted', 'shop_reviews', v_review.id::text,
    jsonb_build_object('product_id', v_item.product_id, 'shop_id', v_so.shop_id, 'rating', p_rating, 'shop_rating', p_shop_rating));
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (v_shop.owner_id, 'Ulasan Baru', 'Pembeli memberikan ulasan untuk ' || v_shop.name || '.', 'info', '/shop/dashboard/orders');
  RETURN to_jsonb(v_review);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_verified_order_review(uuid, integer, integer, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_verified_order_review(uuid, integer, integer, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_checkout_order_bundle(
  p_order jsonb,
  p_shop_orders jsonb,
  p_payment jsonb,
  p_actor_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order_id uuid;
  v_plan jsonb;
  v_line jsonb;
  v_shop_order_id uuid;
BEGIN
  IF p_actor_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_actor_id) THEN
    RAISE EXCEPTION 'Pelanggan checkout tidak valid';
  END IF;
  IF jsonb_typeof(p_shop_orders) <> 'array' OR jsonb_array_length(p_shop_orders) = 0 THEN
    RAISE EXCEPTION 'Keranjang tidak berisi toko yang dapat dipesan';
  END IF;

  INSERT INTO public.orders (
    order_number, user_id, address_snapshot, payment_method, payment_status,
    subtotal, shipping_total, grand_total, expires_at
  ) VALUES (
    p_order->>'order_number', p_actor_id, p_order->'address_snapshot', p_order->>'payment_method', 'unpaid',
    (p_order->>'subtotal')::numeric, (p_order->>'shipping_total')::numeric,
    (p_order->>'grand_total')::numeric, (p_order->>'expires_at')::timestamptz
  ) RETURNING id INTO v_order_id;

  FOR v_plan IN SELECT value FROM jsonb_array_elements(p_shop_orders) LOOP
    IF jsonb_typeof(v_plan->'lines') <> 'array' OR jsonb_array_length(v_plan->'lines') = 0 THEN
      RAISE EXCEPTION 'Rincian produk salah satu toko kosong';
    END IF;

    INSERT INTO public.shop_orders (
      order_id, shop_id, status, subtotal, shipping_cost, commission_rate, commission_amount, courier
    ) VALUES (
      v_order_id, (v_plan->>'shop_id')::uuid, 'awaiting_payment',
      (v_plan->>'subtotal')::numeric, (v_plan->>'shipping_cost')::numeric,
      (v_plan->>'commission_rate')::numeric, (v_plan->>'commission_amount')::numeric,
      v_plan->>'courier'
    ) RETURNING id INTO v_shop_order_id;

    FOR v_line IN SELECT value FROM jsonb_array_elements(v_plan->'lines') LOOP
      INSERT INTO public.order_items (
        shop_order_id, product_id, recipe_id, title_snapshot, kit_type_snapshot,
        serving_size, unit_price, quantity, line_total, weight_gram
      ) VALUES (
        v_shop_order_id, (v_line->>'product_id')::uuid, (v_line->>'recipe_id')::bigint,
        v_line->>'title_snapshot', v_line->>'kit_type_snapshot',
        (v_line->>'serving_size')::integer, (v_line->>'unit_price')::numeric,
        (v_line->>'quantity')::integer, (v_line->>'line_total')::numeric,
        (v_line->>'weight_gram')::integer
      );
    END LOOP;

    INSERT INTO public.shipments (shop_order_id, courier, status)
    VALUES (v_shop_order_id, v_plan->>'courier', 'pending');
  END LOOP;

  INSERT INTO public.payments (order_id, method, amount, status, va_number, qris_payload)
  VALUES (
    v_order_id, p_payment->>'method', (p_payment->>'amount')::numeric, 'pending',
    NULLIF(p_payment->>'va_number', ''), NULLIF(p_payment->>'qris_payload', '')
  );

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, after_data)
  VALUES (
    p_actor_id, 'order.created', 'orders', v_order_id::text,
    jsonb_build_object('order_number', p_order->>'order_number',
      'grand_total', (p_order->>'grand_total')::numeric, 'payment_method', p_order->>'payment_method')
  );

  RETURN v_order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_checkout_order_bundle(jsonb, jsonb, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_checkout_order_bundle(jsonb, jsonb, jsonb, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_mock_payment_checked(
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
  v_actor uuid := COALESCE((select auth.uid()), p_actor_id);
  v_order public.orders%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Autentikasi diperlukan'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan tidak ditemukan'; END IF;
  IF v_order.user_id <> v_actor AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_actor AND role = 'admin') THEN
    RAISE EXCEPTION 'Anda tidak berwenang membayar pesanan ini';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE order_id = p_order_id) THEN
    RAISE EXCEPTION 'Data pembayaran pesanan tidak ditemukan; pembayaran tidak diproses';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.shop_orders WHERE order_id = p_order_id) THEN
    RAISE EXCEPTION 'Rincian pesanan toko tidak ditemukan; pembayaran tidak diproses';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.shop_orders so
    WHERE so.order_id = p_order_id AND (
      NOT EXISTS (SELECT 1 FROM public.order_items oi WHERE oi.shop_order_id = so.id)
      OR NOT EXISTS (SELECT 1 FROM public.shipments sh WHERE sh.shop_order_id = so.id)
    )
  ) THEN
    RAISE EXCEPTION 'Rincian produk atau data pengiriman belum lengkap; pembayaran tidak diproses';
  END IF;
  RETURN public.confirm_mock_payment(p_order_id, v_actor, p_phone_number);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_mock_payment_checked(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_mock_payment_checked(uuid, uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cancel_paid_shop_order_checked(
  p_shop_order_id uuid,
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
  v_so public.shop_orders%ROWTYPE;
  v_shop public.shops%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Autentikasi diperlukan'; END IF;
  SELECT * INTO v_so FROM public.shop_orders WHERE id = p_shop_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan toko tidak ditemukan'; END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id = v_so.shop_id;
  IF v_shop.owner_id <> v_actor AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Anda tidak berwenang membatalkan pesanan toko ini';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE order_id = v_so.order_id) THEN
    RAISE EXCEPTION 'Data pembayaran pesanan tidak ditemukan; refund tidak diproses';
  END IF;
  PERFORM 1 FROM public.shipments WHERE shop_order_id = p_shop_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data pengiriman untuk pesanan ini tidak ditemukan; refund tidak diproses'; END IF;
  RETURN public.cancel_paid_shop_order(p_shop_order_id, p_reason, v_actor);
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_paid_shop_order_checked(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_paid_shop_order_checked(uuid, text, uuid) TO authenticated, service_role;
