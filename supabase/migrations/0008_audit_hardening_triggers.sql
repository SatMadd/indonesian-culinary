-- =============================================================================
-- Migration 0008: Audit Hardening Triggers on orders and shop_orders
-- Prevents non-admin / non-service-role callers from tampering with immutable
-- financial totals or ownership columns via direct PostgREST updates.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.guard_orders_immutable_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT public.is_admin() AND current_setting('role', true) NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.order_number IS DISTINCT FROM OLD.order_number
      OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
      OR NEW.shipping_total IS DISTINCT FROM OLD.shipping_total
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
      RAISE EXCEPTION 'Unauthorized modification of immutable order financial fields';
    END IF;
    -- Direct REST client updates cannot set payment_status = 'paid' (must use confirm_mock_payment RPC)
    IF NEW.payment_status = 'paid' AND OLD.payment_status IS DISTINCT FROM 'paid' THEN
      RAISE EXCEPTION 'Order payment must be confirmed via confirm_mock_payment RPC';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_guard_columns ON public.orders;
CREATE TRIGGER trg_orders_guard_columns
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_orders_immutable_columns();

CREATE OR REPLACE FUNCTION public.guard_shop_orders_immutable_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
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

DROP TRIGGER IF EXISTS trg_shop_orders_guard_columns ON public.shop_orders;
CREATE TRIGGER trg_shop_orders_guard_columns
  BEFORE UPDATE ON public.shop_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_shop_orders_immutable_columns();
