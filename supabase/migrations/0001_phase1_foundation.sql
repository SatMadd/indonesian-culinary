-- Phase 1: Enterprise Multi-Vendor Meal-Kit Marketplace Foundation
-- Note: Keeps existing `recipes_db` table name per project requirement.

-- 1. Extend profiles.role to customer | shop_owner | admin
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'customer',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- Drop existing role check constraint(s) BEFORE migrating legacy 'user' roles to 'customer'
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_role_check;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.profiles
  ALTER COLUMN role SET DEFAULT 'customer';

UPDATE public.profiles
SET role = 'customer'
WHERE role IS NULL OR role NOT IN ('customer', 'shop_owner', 'admin');

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check CHECK (role IN ('customer', 'shop_owner', 'admin'));

-- Helper function for RLS (avoids recursive policy checks on profiles)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (select auth.uid())
      AND role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, anon;

-- 2. Shops table
CREATE TABLE IF NOT EXISTS public.shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  logo_url text,
  banner_url text,
  city text NOT NULL,
  province text NOT NULL,
  address text NOT NULL,
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
  rejection_reason text,
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  is_open boolean NOT NULL DEFAULT true,
  holiday_mode boolean NOT NULL DEFAULT false,
  commission_rate numeric(5,2) NOT NULL DEFAULT 5.00 CHECK (commission_rate >= 0 AND commission_rate <= 100),
  is_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shops_owner_id ON public.shops (owner_id);
CREATE INDEX IF NOT EXISTS idx_shops_status ON public.shops (status);
CREATE INDEX IF NOT EXISTS idx_shops_province_city ON public.shops (province, city);
CREATE INDEX IF NOT EXISTS idx_shops_slug ON public.shops (slug);

-- 3. Shop documents table
CREATE TABLE IF NOT EXISTS public.shop_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('nib', 'pirt', 'halal', 'other')),
  file_url text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_documents_shop_id ON public.shop_documents (shop_id);

-- 4. Normalized ingredients & recipe_ingredients
CREATE TABLE IF NOT EXISTS public.ingredients (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE,
  default_unit text,
  category text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.recipe_ingredients (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recipe_id bigint NOT NULL REFERENCES public.recipes_db(id) ON DELETE CASCADE,
  ingredient_id bigint NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  quantity numeric(10,3),
  unit text,
  notes text,
  is_included_in_kit boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_recipe_id ON public.recipe_ingredients (recipe_id);
CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_ingredient_id ON public.recipe_ingredients (ingredient_id);

-- 5. Audit logs table
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES auth.users(id),
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text NOT NULL,
  before_data jsonb,
  after_data jsonb,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);

-- 6. In-app notifications table
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  type text NOT NULL DEFAULT 'info' CHECK (type IN ('info', 'success', 'warning', 'error')),
  link text,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications (user_id, is_read, created_at DESC);

-- 7. Updated_at trigger for shops
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_shops_updated_at ON public.shops;
CREATE TRIGGER trg_shops_updated_at
  BEFORE UPDATE ON public.shops
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 8. Audit trigger on shops
CREATE OR REPLACE FUNCTION public.audit_shops_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid;
  v_action text;
  v_entity_id text;
  v_before jsonb;
  v_after jsonb;
BEGIN
  v_actor := COALESCE(
    (select auth.uid()),
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN COALESCE(NEW.reviewed_by, NEW.owner_id) ELSE OLD.owner_id END
  );

  IF TG_OP = 'INSERT' THEN
    v_action := 'shop.created';
    v_entity_id := NEW.id::text;
    v_before := NULL;
    v_after := to_jsonb(NEW);
  ELSIF TG_OP = 'UPDATE' THEN
    v_action := CASE
      WHEN OLD.status IS DISTINCT FROM NEW.status THEN 'shop.status_changed'
      ELSE 'shop.updated'
    END;
    v_entity_id := NEW.id::text;
    v_before := to_jsonb(OLD);
    v_after := to_jsonb(NEW);
  ELSE
    v_action := 'shop.deleted';
    v_entity_id := OLD.id::text;
    v_before := to_jsonb(OLD);
    v_after := NULL;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (v_actor, v_action, 'shops', v_entity_id, v_before, v_after);

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_shops_audit ON public.shops;
CREATE TRIGGER trg_shops_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.shops
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_shops_changes();

-- Prevent non-admin shop owners from modifying protected columns (status, commission_rate, reviewed_by, reviewed_at)
CREATE OR REPLACE FUNCTION public.guard_shop_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT public.is_admin() AND current_setting('role', true) NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    IF NEW.status IS DISTINCT FROM OLD.status
      OR NEW.commission_rate IS DISTINCT FROM OLD.commission_rate
      OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
      OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
      OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
      OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'Only administrators may modify shop verification status or commission settings';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_shops_guard_columns ON public.shops;
CREATE TRIGGER trg_shops_guard_columns
  BEFORE UPDATE ON public.shops
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_shop_protected_columns();

-- 9. Enable RLS on all Phase 1 & existing tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipes_db ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Profiles RLS
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = id OR public.is_admin());

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = id AND role = 'customer');

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = id OR public.is_admin())
  WITH CHECK (
    public.is_admin()
    OR ((select auth.uid()) = id AND role = (SELECT p.role FROM public.profiles p WHERE p.id = (select auth.uid())))
  );

-- recipes_db RLS
DROP POLICY IF EXISTS "recipes_db_public_read_approved" ON public.recipes_db;
CREATE POLICY "recipes_db_public_read_approved"
  ON public.recipes_db FOR SELECT
  TO anon, authenticated
  USING (
    status = 'approved'
    OR (select auth.uid()) = user_id
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "recipes_db_auth_insert" ON public.recipes_db;
CREATE POLICY "recipes_db_auth_insert"
  ON public.recipes_db FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND status = 'pending');

DROP POLICY IF EXISTS "recipes_db_admin_update" ON public.recipes_db;
CREATE POLICY "recipes_db_admin_update"
  ON public.recipes_db FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "recipes_db_admin_delete" ON public.recipes_db;
CREATE POLICY "recipes_db_admin_delete"
  ON public.recipes_db FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- Favorites RLS
DROP POLICY IF EXISTS "favorites_manage_own" ON public.favorites;
CREATE POLICY "favorites_manage_own"
  ON public.favorites FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- recipe_change_requests RLS
DROP POLICY IF EXISTS "change_requests_select_own_or_admin" ON public.recipe_change_requests;
CREATE POLICY "change_requests_select_own_or_admin"
  ON public.recipe_change_requests FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = requested_by OR public.is_admin());

DROP POLICY IF EXISTS "change_requests_insert_own" ON public.recipe_change_requests;
CREATE POLICY "change_requests_insert_own"
  ON public.recipe_change_requests FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = requested_by AND status = 'pending');

DROP POLICY IF EXISTS "change_requests_admin_update" ON public.recipe_change_requests;
CREATE POLICY "change_requests_admin_update"
  ON public.recipe_change_requests FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Shops RLS
DROP POLICY IF EXISTS "shops_public_read_approved" ON public.shops;
CREATE POLICY "shops_public_read_approved"
  ON public.shops FOR SELECT
  TO anon, authenticated
  USING (
    status = 'approved'
    OR (select auth.uid()) = owner_id
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "shops_owner_insert" ON public.shops;
CREATE POLICY "shops_owner_insert"
  ON public.shops FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = owner_id AND status = 'pending');

DROP POLICY IF EXISTS "shops_owner_or_admin_update" ON public.shops;
CREATE POLICY "shops_owner_or_admin_update"
  ON public.shops FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = owner_id OR public.is_admin())
  WITH CHECK ((select auth.uid()) = owner_id OR public.is_admin());

DROP POLICY IF EXISTS "shops_admin_delete" ON public.shops;
CREATE POLICY "shops_admin_delete"
  ON public.shops FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- Shop documents RLS
DROP POLICY IF EXISTS "shop_documents_select_owner_or_admin" ON public.shop_documents;
CREATE POLICY "shop_documents_select_owner_or_admin"
  ON public.shop_documents FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_id AND s.owner_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "shop_documents_insert_owner" ON public.shop_documents;
CREATE POLICY "shop_documents_insert_owner"
  ON public.shop_documents FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_id AND s.owner_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "shop_documents_admin_update" ON public.shop_documents;
CREATE POLICY "shop_documents_admin_update"
  ON public.shop_documents FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Ingredients RLS
DROP POLICY IF EXISTS "ingredients_public_read" ON public.ingredients;
CREATE POLICY "ingredients_public_read"
  ON public.ingredients FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "ingredients_auth_insert" ON public.ingredients;
CREATE POLICY "ingredients_auth_insert"
  ON public.ingredients FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "ingredients_admin_manage" ON public.ingredients;
CREATE POLICY "ingredients_admin_manage"
  ON public.ingredients FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Recipe ingredients RLS
DROP POLICY IF EXISTS "recipe_ingredients_read" ON public.recipe_ingredients;
CREATE POLICY "recipe_ingredients_read"
  ON public.recipe_ingredients FOR SELECT
  TO anon, authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.recipes_db r
      WHERE r.id = recipe_id
        AND (r.status = 'approved' OR r.user_id = (select auth.uid()))
    )
  );

DROP POLICY IF EXISTS "recipe_ingredients_insert_owner" ON public.recipe_ingredients;
CREATE POLICY "recipe_ingredients_insert_owner"
  ON public.recipe_ingredients FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.recipes_db r
      WHERE r.id = recipe_id AND r.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "recipe_ingredients_admin_manage" ON public.recipe_ingredients;
CREATE POLICY "recipe_ingredients_admin_manage"
  ON public.recipe_ingredients FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Audit logs RLS (readable by admin only)
DROP POLICY IF EXISTS "audit_logs_admin_read" ON public.audit_logs;
CREATE POLICY "audit_logs_admin_read"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Notifications RLS
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own"
  ON public.notifications FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- 10. Supabase Storage buckets & policies for shop documents & assets
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('shop-documents', 'shop-documents', false),
  ('shop-assets', 'shop-assets', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "shop_docs_storage_select" ON storage.objects;
CREATE POLICY "shop_docs_storage_select"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'shop-documents'
    AND (
      public.is_admin()
      OR (storage.foldername(name))[1] = (select auth.uid())::text
    )
  );

DROP POLICY IF EXISTS "shop_docs_storage_insert" ON storage.objects;
CREATE POLICY "shop_docs_storage_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'shop-documents'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "shop_docs_storage_update" ON storage.objects;
CREATE POLICY "shop_docs_storage_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'shop-documents'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'shop-documents'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "shop_assets_storage_public_read" ON storage.objects;
CREATE POLICY "shop_assets_storage_public_read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'shop-assets');

DROP POLICY IF EXISTS "shop_assets_storage_owner_insert" ON storage.objects;
CREATE POLICY "shop_assets_storage_owner_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'shop-assets'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "shop_assets_storage_owner_update" ON storage.objects;
CREATE POLICY "shop_assets_storage_owner_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'shop-assets'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'shop-assets'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );
