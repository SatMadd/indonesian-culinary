-- Phase 2: Products, Product Images, Shop Shipping & Payment Settings

-- 1. Products table (a shop's meal-kit listing of an approved recipe)
CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  recipe_id bigint NOT NULL REFERENCES public.recipes_db(id) ON DELETE RESTRICT,
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  price numeric(12,2) NOT NULL CHECK (price >= 0),
  stock integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
  kit_type text NOT NULL CHECK (kit_type IN ('raw', 'half_cooked')),
  serving_size integer NOT NULL DEFAULT 2 CHECK (serving_size > 0),
  serving_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  weight_gram integer NOT NULL DEFAULT 500 CHECK (weight_gram > 0),
  shelf_life_days integer NOT NULL DEFAULT 3 CHECK (shelf_life_days > 0),
  storage_info text NOT NULL DEFAULT 'Simpan di kulkas (2-5°C)',
  allergens text[] NOT NULL DEFAULT '{}',
  halal_status text NOT NULL DEFAULT 'self_declared' CHECK (halal_status IN ('halal_certified', 'self_declared', 'non_halal')),
  excluded_ingredient_ids bigint[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'draft')),
  is_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_shop_id ON public.products (shop_id);
CREATE INDEX IF NOT EXISTS idx_products_recipe_id ON public.products (recipe_id);
CREATE INDEX IF NOT EXISTS idx_products_status ON public.products (status);
CREATE INDEX IF NOT EXISTS idx_products_kit_type ON public.products (kit_type);
CREATE INDEX IF NOT EXISTS idx_products_price ON public.products (price);

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Product Images
CREATE TABLE IF NOT EXISTS public.product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_images_product_id ON public.product_images (product_id);

-- 3. Shop Shipping Settings
CREATE TABLE IF NOT EXISTS public.shipping_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL UNIQUE REFERENCES public.shops(id) ON DELETE CASCADE,
  origin_city text NOT NULL,
  origin_province text NOT NULL,
  enabled_couriers text[] NOT NULL DEFAULT ARRAY['jne', 'jnt', 'sicepat'],
  free_shipping_min numeric(12,2) CHECK (free_shipping_min IS NULL OR free_shipping_min >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shipping_settings_shop_id ON public.shipping_settings (shop_id);

DROP TRIGGER IF EXISTS trg_shipping_settings_updated_at ON public.shipping_settings;
CREATE TRIGGER trg_shipping_settings_updated_at
  BEFORE UPDATE ON public.shipping_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. Shop Payment Settings (private to shop owner & admin; payout bank info stays protected)
CREATE TABLE IF NOT EXISTS public.shop_payment_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL UNIQUE REFERENCES public.shops(id) ON DELETE CASCADE,
  accepted_methods text[] NOT NULL DEFAULT ARRAY['qris', 'va_bca', 'va_bni', 'va_mandiri', 'dana', 'gopay', 'ovo', 'shopeepay'],
  payout_bank_name text,
  payout_account_number text,
  payout_account_holder text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_payment_settings_shop_id ON public.shop_payment_settings (shop_id);

DROP TRIGGER IF EXISTS trg_shop_payment_settings_updated_at ON public.shop_payment_settings;
CREATE TRIGGER trg_shop_payment_settings_updated_at
  BEFORE UPDATE ON public.shop_payment_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Safe public RPC to expose only accepted_methods (never payout bank account numbers)
CREATE OR REPLACE FUNCTION public.get_shop_accepted_methods(p_shop_id uuid)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT accepted_methods FROM public.shop_payment_settings WHERE shop_id = p_shop_id),
    ARRAY['qris', 'va_bca', 'va_bni', 'va_mandiri', 'dana', 'gopay', 'ovo', 'shopeepay']::text[]
  );
$$;

REVOKE ALL ON FUNCTION public.get_shop_accepted_methods(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shop_accepted_methods(uuid) TO anon, authenticated;

-- 5. Audit trigger on products (status & price changes)
CREATE OR REPLACE FUNCTION public.audit_products_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid;
  v_action text;
BEGIN
  v_actor := COALESCE(
    (select auth.uid()),
    (SELECT s.owner_id FROM public.shops s WHERE s.id = COALESCE(NEW.shop_id, OLD.shop_id))
  );

  IF TG_OP = 'INSERT' THEN
    v_action := 'product.created';
    INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, after_data)
    VALUES (v_actor, v_action, 'products', NEW.id::text, to_jsonb(NEW));
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.status IS DISTINCT FROM NEW.status OR OLD.price IS DISTINCT FROM NEW.price THEN
      v_action := CASE WHEN OLD.status IS DISTINCT FROM NEW.status THEN 'product.status_changed' ELSE 'product.price_changed' END;
      INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
      VALUES (v_actor, v_action, 'products', NEW.id::text, to_jsonb(OLD), to_jsonb(NEW));
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data)
    VALUES (v_actor, 'product.deleted', 'products', OLD.id::text, to_jsonb(OLD));
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_products_audit ON public.products;
CREATE TRIGGER trg_products_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_products_changes();

-- 6. RLS Policies
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_payment_settings ENABLE ROW LEVEL SECURITY;

-- Products RLS
DROP POLICY IF EXISTS "products_public_read_active" ON public.products;
CREATE POLICY "products_public_read_active"
  ON public.products FOR SELECT
  TO anon, authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = products.shop_id
        AND (
          s.owner_id = (select auth.uid())
          OR (products.status = 'active' AND s.status = 'approved' AND s.is_open = true AND s.holiday_mode = false)
        )
    )
  );

DROP POLICY IF EXISTS "products_owner_manage" ON public.products;
CREATE POLICY "products_owner_manage"
  ON public.products FOR ALL
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_id AND s.owner_id = (select auth.uid()) AND s.status = 'approved'
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_id AND s.owner_id = (select auth.uid()) AND s.status = 'approved'
    )
  );

-- Product images RLS
DROP POLICY IF EXISTS "product_images_public_read" ON public.product_images;
CREATE POLICY "product_images_public_read"
  ON public.product_images FOR SELECT
  TO anon, authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.products p
      JOIN public.shops s ON s.id = p.shop_id
      WHERE p.id = product_id
        AND (
          s.owner_id = (select auth.uid())
          OR (p.status = 'active' AND s.status = 'approved' AND s.is_open = true AND s.holiday_mode = false)
        )
    )
  );

DROP POLICY IF EXISTS "product_images_owner_manage" ON public.product_images;
CREATE POLICY "product_images_owner_manage"
  ON public.product_images FOR ALL
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.products p
      JOIN public.shops s ON s.id = p.shop_id
      WHERE p.id = product_id AND s.owner_id = (select auth.uid())
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.products p
      JOIN public.shops s ON s.id = p.shop_id
      WHERE p.id = product_id AND s.owner_id = (select auth.uid())
    )
  );

-- Shipping settings RLS
DROP POLICY IF EXISTS "shipping_settings_public_read" ON public.shipping_settings;
CREATE POLICY "shipping_settings_public_read"
  ON public.shipping_settings FOR SELECT
  TO anon, authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_id AND (s.status = 'approved' OR s.owner_id = (select auth.uid()))
    )
  );

DROP POLICY IF EXISTS "shipping_settings_owner_manage" ON public.shipping_settings;
CREATE POLICY "shipping_settings_owner_manage"
  ON public.shipping_settings FOR ALL
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = (select auth.uid())
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = (select auth.uid())
    )
  );

-- Shop payment settings RLS (owner & admin only)
DROP POLICY IF EXISTS "shop_payment_settings_owner_manage" ON public.shop_payment_settings;
CREATE POLICY "shop_payment_settings_owner_manage"
  ON public.shop_payment_settings FOR ALL
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = (select auth.uid())
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = (select auth.uid())
    )
  );

-- Storage bucket for product images
INSERT INTO storage.buckets (id, name, public)
VALUES ('product-images', 'product-images', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "product_images_storage_public_read" ON storage.objects;
CREATE POLICY "product_images_storage_public_read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "product_images_storage_owner_insert" ON storage.objects;
CREATE POLICY "product_images_storage_owner_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "product_images_storage_owner_update" ON storage.objects;
CREATE POLICY "product_images_storage_owner_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );
