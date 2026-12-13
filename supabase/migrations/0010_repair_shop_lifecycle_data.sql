-- =============================================================================
-- Migration 0010: Repair Existing Shop Lifecycle Data, Roles & Settings
-- Safe & idempotent: can be executed repeatedly without overwriting valid history.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.repair_shop_lifecycle_data()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_shop RECORD;
  v_user RECORD;
  v_first_approved_at timestamptz;
  v_first_approved_by uuid;
BEGIN
  PERFORM set_config('app.bypass_shop_guard', 'on', true);

  -- 1. Backfill missing profiles rows for existing auth.users
  INSERT INTO public.profiles (id, display_name, role)
  SELECT
    u.id,
    COALESCE(
      NULLIF(btrim(u.raw_user_meta_data->>'display_name'), ''),
      split_part(COALESCE(u.email, ''), '@', 1),
      'Pengguna Enaknyo'
    ),
    'customer'
  FROM auth.users u
  WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
  ON CONFLICT (id) DO NOTHING;

  -- 2. Move misplaced suspension reason out of rejection_reason (e.g., "Toko saya" -> "wagu")
  --    and backfill approved_at / approved_by from audit_logs where missing.
  FOR v_shop IN
    SELECT *
    FROM public.shops
    WHERE status IN ('approved', 'suspended', 'closed')
  LOOP
    SELECT al.created_at, al.actor_id
    INTO v_first_approved_at, v_first_approved_by
    FROM public.audit_logs al
    WHERE al.entity = 'shops'
      AND al.entity_id = v_shop.id::text
      AND (
        (al.action = 'shop.status_changed' AND al.after_data->>'status' = 'approved')
        OR al.action IN ('shop.approved', 'shop.transitioned')
      )
      AND (al.after_data IS NULL OR al.after_data->>'status' = 'approved')
    ORDER BY al.created_at ASC
    LIMIT 1;

    UPDATE public.shops
    SET
      approved_at = COALESCE(approved_at, v_first_approved_at, reviewed_at, created_at),
      approved_by = COALESCE(approved_by, v_first_approved_by, reviewed_by),
      suspension_reason = CASE
        WHEN status = 'suspended' AND suspension_reason IS NULL AND rejection_reason IS NOT NULL
          THEN rejection_reason
        ELSE suspension_reason
      END,
      suspended_at = CASE
        WHEN status = 'suspended' AND suspended_at IS NULL
          THEN COALESCE(reviewed_at, updated_at, now())
        ELSE suspended_at
      END,
      rejection_reason = CASE
        WHEN status IN ('approved', 'suspended') AND rejection_reason IS NOT NULL
          THEN NULL
        ELSE rejection_reason
      END,
      is_open = CASE
        WHEN status = 'closed' THEN false
        ELSE is_open
      END
    WHERE id = v_shop.id;

    -- Backfill missing default shipping_settings and shop_payment_settings
    INSERT INTO public.shipping_settings (shop_id, origin_city, origin_province)
    VALUES (v_shop.id, v_shop.city, v_shop.province)
    ON CONFLICT (shop_id) DO NOTHING;

    INSERT INTO public.shop_payment_settings (shop_id)
    VALUES (v_shop.id)
    ON CONFLICT (shop_id) DO NOTHING;
  END LOOP;

  -- 3. Sync profiles.role wherever role and shop status disagree (admins preserved)
  FOR v_user IN
    SELECT id FROM public.profiles WHERE role <> 'admin'
  LOOP
    PERFORM public.sync_owner_shop_role(v_user.id);
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.repair_shop_lifecycle_data() FROM PUBLIC, anon, authenticated;

SELECT public.repair_shop_lifecycle_data();
