-- =============================================================================
-- Enaknyo Diagnostic Script: shop_assignment_check.sql (Read-Only)
-- Verifies recipe-to-shop product coverage, shop catalog balance (3-6 recipes),
-- product data integrity, and seed flags.
-- =============================================================================

-- 1. Number of approved recipes with 0 active products (expected: 0)
SELECT
  count(*) AS approved_recipes_without_active_product
FROM public.recipes_db r
WHERE r.status = 'approved'
  AND NOT EXISTS (
    SELECT 1
    FROM public.products p
    JOIN public.shops s ON s.id = p.shop_id
    WHERE p.recipe_id = r.id
      AND p.status = 'active'
      AND s.status = 'approved'
      AND s.is_open = true
      AND s.holiday_mode = false
  );

-- List any approved recipes that still have 0 active products
SELECT r.id, r.title, r.slug, r.region
FROM public.recipes_db r
WHERE r.status = 'approved'
  AND NOT EXISTS (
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

-- 2. Distribution of approved recipes sold by 0, 1, 2, 3+ shops
SELECT
  CASE
    WHEN seller_count = 0 THEN '0 shops'
    WHEN seller_count = 1 THEN '1 shop'
    WHEN seller_count = 2 THEN '2 shops'
    ELSE '3+ shops'
  END AS shop_coverage_bucket,
  count(*) AS recipe_count
FROM (
  SELECT
    r.id,
    count(DISTINCT p.shop_id) AS seller_count
  FROM public.recipes_db r
  LEFT JOIN public.products p ON p.recipe_id = r.id AND p.status = 'active'
  LEFT JOIN public.shops s ON s.id = p.shop_id AND s.status = 'approved' AND s.is_open = true AND s.holiday_mode = false
  WHERE r.status = 'approved'
  GROUP BY r.id
) sub
GROUP BY 1
ORDER BY 1;

-- 3. Number of products and distinct recipes per shop (seed target: 3 to 6 recipes)
SELECT
  s.id AS shop_id,
  s.name AS shop_name,
  s.province,
  s.is_seed,
  count(p.id) AS total_products,
  count(DISTINCT p.recipe_id) AS distinct_recipes,
  count(DISTINCT r.region) AS distinct_regions
FROM public.shops s
LEFT JOIN public.products p ON p.shop_id = s.id AND p.status = 'active'
LEFT JOIN public.recipes_db r ON r.id = p.recipe_id
GROUP BY s.id, s.name, s.province, s.is_seed
ORDER BY distinct_recipes ASC, s.name;

-- 4. Approved shops with 0 products
SELECT s.id, s.name, s.slug, s.city, s.province, s.is_seed
FROM public.shops s
WHERE NOT EXISTS (SELECT 1 FROM public.products p WHERE p.shop_id = s.id AND p.status = 'active');

-- 5. Products with NULL or invalid required attributes
SELECT
  p.id,
  p.title,
  p.slug,
  p.price,
  p.stock,
  p.weight_gram,
  p.serving_size,
  p.kit_type,
  p.shelf_life_days,
  p.storage_info,
  p.halal_status
FROM public.products p
WHERE p.price IS NULL OR p.price <= 0
   OR p.stock IS NULL OR p.stock < 0
   OR p.weight_gram IS NULL OR p.weight_gram <= 0
   OR p.serving_size IS NULL OR p.serving_size <= 0
   OR p.kit_type IS NULL OR p.kit_type NOT IN ('raw', 'half_cooked')
   OR p.shelf_life_days IS NULL OR p.shelf_life_days <= 0
   OR p.storage_info IS NULL OR btrim(p.storage_info) = ''
   OR p.halal_status IS NULL OR p.halal_status NOT IN ('halal_certified', 'self_declared', 'non_halal');

-- 6. Products whose shop is not approved or not open
SELECT
  p.id AS product_id,
  p.title AS product_title,
  p.status AS product_status,
  s.name AS shop_name,
  s.status AS shop_status,
  s.is_open,
  s.holiday_mode
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
WHERE s.status <> 'approved' OR s.is_open = false OR s.holiday_mode = true;

-- 7. Duplicate (shop_id, recipe_id, serving_size) combinations
SELECT
  shop_id,
  recipe_id,
  serving_size,
  count(*) AS duplicate_count
FROM public.products
GROUP BY shop_id, recipe_id, serving_size
HAVING count(*) > 1;

-- 8. Verify seed rows have is_seed = true (check *.enaknyo.local shops or products belonging to seed shops)
SELECT
  'shops_missing_is_seed' AS check_name,
  count(*) AS invalid_count
FROM public.shops s
JOIN auth.users u ON u.id = s.owner_id
WHERE u.email LIKE 'toko.%@enaknyo.local' AND s.is_seed = false

UNION ALL

SELECT
  'products_missing_is_seed' AS check_name,
  count(*) AS invalid_count
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
WHERE s.is_seed = true AND p.is_seed = false;
