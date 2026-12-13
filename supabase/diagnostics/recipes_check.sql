-- =============================================================================
-- Enaknyo Diagnostic Script: recipes_check.sql (Read-Only)
-- Run in Supabase SQL Editor to diagnose recipe visibility, status, slugs,
-- ingredient normalization, product coverage, and migration status (0001-0006).
-- =============================================================================

-- 1. Count of recipes_db rows grouped by status (including NULL)
SELECT
  COALESCE(status, '<NULL>') AS recipe_status,
  count(*) AS row_count
FROM public.recipes_db
GROUP BY status
ORDER BY row_count DESC;

-- 2a. Rows where slug IS NULL or empty
SELECT
  id,
  title,
  slug,
  status,
  user_id,
  created_at
FROM public.recipes_db
WHERE slug IS NULL OR btrim(slug) = '';

-- 2b. Duplicated slugs in recipes_db
SELECT
  slug,
  count(*) AS duplicate_count,
  array_agg(id ORDER BY id) AS recipe_ids
FROM public.recipes_db
WHERE slug IS NOT NULL
GROUP BY slug
HAVING count(*) > 1;

-- 3. Rows with user_id IS NULL vs NOT NULL, grouped by status
SELECT
  CASE WHEN user_id IS NULL THEN 'user_id IS NULL (system/legacy)' ELSE 'user_id IS NOT NULL (user submission)' END AS authorship,
  COALESCE(status, '<NULL>') AS recipe_status,
  count(*) AS row_count
FROM public.recipes_db
GROUP BY (user_id IS NULL), status
ORDER BY authorship, recipe_status;

-- 4. Recipes with zero rows in recipe_ingredients
SELECT
  r.id,
  r.title,
  r.slug,
  r.status,
  CASE
    WHEN jsonb_typeof(r.ingredients::jsonb) = 'array' THEN jsonb_array_length(r.ingredients::jsonb)
    ELSE 0
  END AS legacy_ingredients_count
FROM public.recipes_db r
LEFT JOIN public.recipe_ingredients ri ON ri.recipe_id = r.id
WHERE ri.id IS NULL
ORDER BY r.id;

-- 5. Recipes with zero active products (across approved, open shops)
SELECT
  r.id,
  r.title,
  r.slug,
  r.status,
  r.region
FROM public.recipes_db r
WHERE NOT EXISTS (
  SELECT 1
  FROM public.products p
  JOIN public.shops s ON s.id = p.shop_id
  WHERE p.recipe_id = r.id
    AND p.status = 'active'
    AND s.status = 'approved'
    AND s.is_open = true
    AND s.holiday_mode = false
)
ORDER BY r.id;

-- 6. Migration verification check (0001 to 0006 tables, views, and functions)
SELECT
  check_type,
  object_name,
  exists_in_db
FROM (
  SELECT 'table' AS check_type, tbl AS object_name,
    to_regclass('public.' || tbl) IS NOT NULL AS exists_in_db
  FROM unnest(ARRAY[
    'profiles', 'recipes_db', 'favorites', 'recipe_change_requests', 'recipes_archive',
    'shops', 'shop_documents', 'ingredients', 'recipe_ingredients', 'audit_logs', 'notifications',
    'products', 'product_images', 'shipping_settings', 'shop_payment_settings',
    'carts', 'cart_items', 'addresses', 'orders', 'shop_orders', 'order_items', 'payments', 'shipments', 'shipment_events',
    'shop_reviews', 'platform_settings', 'refunds', 'payouts', 'payout_ledger'
  ]) AS tbl

  UNION ALL

  SELECT 'view' AS check_type, vw AS object_name,
    to_regclass('public.' || vw) IS NOT NULL AS exists_in_db
  FROM unnest(ARRAY[
    'v_daily_revenue', 'v_monthly_revenue', 'v_top_selling_products', 'v_top_shops',
    'v_platform_gmv_summary', 'v_orders_by_status', 'v_low_stock_products',
    'v_shop_average_rating', 'v_product_average_rating', 'v_recipe_average_rating', 'v_sales_by_province'
  ]) AS vw

  UNION ALL

  SELECT 'function' AS check_type, fn AS object_name,
    EXISTS (
      SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = fn
    ) AS exists_in_db
  FROM unnest(ARRAY[
    'is_admin', 'get_shop_accepted_methods', 'confirm_mock_payment', 'expire_unpaid_orders',
    'settle_shop_order', 'cancel_paid_shop_order', 'auto_complete_delivered_orders', 'request_shop_payout'
  ]) AS fn
) checks
ORDER BY check_type, exists_in_db, object_name;
