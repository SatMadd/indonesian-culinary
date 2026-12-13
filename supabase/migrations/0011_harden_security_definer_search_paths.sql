-- Harden existing SECURITY DEFINER functions without rewriting migrations that
-- have already been applied in the live Supabase project.

ALTER FUNCTION public.is_admin()
  SET search_path = public, pg_temp;
ALTER FUNCTION public.audit_shops_changes()
  SET search_path = public, pg_temp;
ALTER FUNCTION public.get_shop_accepted_methods(uuid)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.audit_products_changes()
  SET search_path = public, pg_temp;
ALTER FUNCTION public.confirm_mock_payment(uuid, uuid, text)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.expire_unpaid_orders()
  SET search_path = public, pg_temp;
ALTER FUNCTION public.settle_shop_order(uuid, uuid)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.cancel_paid_shop_order(uuid, text, uuid)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.auto_complete_delivered_orders(integer)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.request_shop_payout(uuid, uuid)
  SET search_path = public, pg_temp;
