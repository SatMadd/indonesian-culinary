-- Phase 5: Business Intelligence Views (security_invoker = true) & Hardening Indexes

-- Optional shop_reviews table to back v_shop_average_rating
CREATE TABLE IF NOT EXISTS public.shop_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shop_order_id uuid REFERENCES public.shop_orders(id) ON DELETE SET NULL,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_reviews_shop_id ON public.shop_reviews (shop_id);

ALTER TABLE public.shop_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "shop_reviews_public_read" ON public.shop_reviews;
CREATE POLICY "shop_reviews_public_read"
  ON public.shop_reviews FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "shop_reviews_customer_insert" ON public.shop_reviews;
CREATE POLICY "shop_reviews_customer_insert"
  ON public.shop_reviews FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

-- Additional helpful indexes for analytics & filters
CREATE INDEX IF NOT EXISTS idx_orders_paid_at ON public.orders (paid_at) WHERE payment_status = 'paid';
CREATE INDEX IF NOT EXISTS idx_shop_orders_shop_status ON public.shop_orders (shop_id, status);
CREATE INDEX IF NOT EXISTS idx_products_low_stock ON public.products (shop_id, stock) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_recipes_db_status_region ON public.recipes_db (status, region);

-- 1. Daily Revenue View
CREATE OR REPLACE VIEW public.v_daily_revenue
WITH (security_invoker = true) AS
SELECT
  date_trunc('day', o.paid_at)::date AS metric_date,
  so.shop_id,
  count(DISTINCT so.id)::integer AS order_count,
  COALESCE(sum(so.subtotal), 0)::numeric(14,2) AS gmv,
  COALESCE(sum(so.commission_amount), 0)::numeric(14,2) AS commission_earned,
  COALESCE(sum(so.subtotal - so.commission_amount), 0)::numeric(14,2) AS net_shop_revenue
FROM public.shop_orders so
JOIN public.orders o ON o.id = so.order_id
WHERE o.payment_status = 'paid'
  AND so.status NOT IN ('awaiting_payment', 'cancelled', 'refunded')
GROUP BY date_trunc('day', o.paid_at)::date, so.shop_id;

-- 2. Monthly Revenue View
CREATE OR REPLACE VIEW public.v_monthly_revenue
WITH (security_invoker = true) AS
SELECT
  date_trunc('month', o.paid_at)::date AS metric_month,
  so.shop_id,
  count(DISTINCT so.id)::integer AS order_count,
  COALESCE(sum(so.subtotal), 0)::numeric(14,2) AS gmv,
  COALESCE(sum(so.commission_amount), 0)::numeric(14,2) AS commission_earned,
  COALESCE(sum(so.subtotal - so.commission_amount), 0)::numeric(14,2) AS net_shop_revenue
FROM public.shop_orders so
JOIN public.orders o ON o.id = so.order_id
WHERE o.payment_status = 'paid'
  AND so.status NOT IN ('awaiting_payment', 'cancelled', 'refunded')
GROUP BY date_trunc('month', o.paid_at)::date, so.shop_id;

-- 3. Top-Selling Products View
CREATE OR REPLACE VIEW public.v_top_selling_products
WITH (security_invoker = true) AS
SELECT
  oi.product_id,
  so.shop_id,
  s.name AS shop_name,
  oi.title_snapshot AS product_title,
  COALESCE(sum(oi.quantity), 0)::integer AS total_qty,
  COALESCE(sum(oi.line_total), 0)::numeric(14,2) AS total_revenue
FROM public.order_items oi
JOIN public.shop_orders so ON so.id = oi.shop_order_id
JOIN public.orders o ON o.id = so.order_id
JOIN public.shops s ON s.id = so.shop_id
WHERE o.payment_status = 'paid'
  AND so.status NOT IN ('awaiting_payment', 'cancelled', 'refunded')
GROUP BY oi.product_id, so.shop_id, s.name, oi.title_snapshot;

-- 4. Top Shops View
CREATE OR REPLACE VIEW public.v_top_shops
WITH (security_invoker = true) AS
SELECT
  s.id AS shop_id,
  s.name AS shop_name,
  s.slug AS shop_slug,
  s.province,
  s.city,
  count(DISTINCT so.id)::integer AS order_count,
  COALESCE(sum(so.subtotal), 0)::numeric(14,2) AS gmv,
  COALESCE(sum(so.commission_amount), 0)::numeric(14,2) AS commission_earned
FROM public.shops s
LEFT JOIN public.shop_orders so ON so.shop_id = s.id AND so.status NOT IN ('awaiting_payment', 'cancelled', 'refunded')
LEFT JOIN public.orders o ON o.id = so.order_id AND o.payment_status = 'paid'
WHERE s.status = 'approved'
GROUP BY s.id, s.name, s.slug, s.province, s.city;

-- 5. Platform GMV & Commission Summary View
CREATE OR REPLACE VIEW public.v_platform_gmv_summary
WITH (security_invoker = true) AS
SELECT
  COALESCE(sum(so.subtotal), 0)::numeric(14,2) AS total_gmv,
  COALESCE(sum(so.commission_amount), 0)::numeric(14,2) AS total_commission,
  count(DISTINCT o.id)::integer AS total_paid_orders,
  (SELECT count(*)::integer FROM public.shops WHERE status = 'approved') AS active_shops
FROM public.orders o
JOIN public.shop_orders so ON so.order_id = o.id
WHERE o.payment_status = 'paid'
  AND so.status NOT IN ('awaiting_payment', 'cancelled', 'refunded');

-- 6. Orders by Status View
CREATE OR REPLACE VIEW public.v_orders_by_status
WITH (security_invoker = true) AS
SELECT
  so.shop_id,
  so.status,
  count(*)::integer AS order_count,
  COALESCE(sum(so.subtotal), 0)::numeric(14,2) AS total_value
FROM public.shop_orders so
GROUP BY so.shop_id, so.status;

-- 7. Low-Stock Products View
CREATE OR REPLACE VIEW public.v_low_stock_products
WITH (security_invoker = true) AS
SELECT
  p.id AS product_id,
  p.shop_id,
  s.name AS shop_name,
  p.title,
  p.stock,
  p.status
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
WHERE p.stock <= 5;

-- 8. Average Rating per Shop View
CREATE OR REPLACE VIEW public.v_shop_average_rating
WITH (security_invoker = true) AS
SELECT
  s.id AS shop_id,
  s.name AS shop_name,
  COALESCE(round(avg(r.rating)::numeric, 2), 5.00) AS avg_rating,
  count(r.id)::integer AS review_count
FROM public.shops s
LEFT JOIN public.shop_reviews r ON r.shop_id = s.id
WHERE s.status = 'approved'
GROUP BY s.id, s.name;

-- 9. Sales by Province View
CREATE OR REPLACE VIEW public.v_sales_by_province
WITH (security_invoker = true) AS
SELECT
  so.shop_id,
  COALESCE(o.address_snapshot->>'province', 'Tidak Diketahui') AS province,
  count(DISTINCT so.id)::integer AS order_count,
  COALESCE(sum(so.subtotal), 0)::numeric(14,2) AS gmv
FROM public.shop_orders so
JOIN public.orders o ON o.id = so.order_id
WHERE o.payment_status = 'paid'
  AND so.status NOT IN ('awaiting_payment', 'cancelled', 'refunded')
GROUP BY so.shop_id, COALESCE(o.address_snapshot->>'province', 'Tidak Diketahui');
