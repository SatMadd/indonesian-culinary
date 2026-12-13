-- =============================================================================
-- Enaknyo Idempotent Deterministic Shop Assignment Repair Script (seed_repair.sql)
-- Assigns any approved recipe with 0 active products to 1-3 seed shops,
-- preferring province/region affinity while maintaining cross-region variety
-- and capping seed shops at 6 recipes each (unless total recipes require overflow).
-- Safe to re-run repeatedly; creates no duplicates.
-- =============================================================================

DO $$
DECLARE
  v_recipe RECORD;
  v_shop RECORD;
  v_target_sellers integer;
  v_assigned_count integer;
  v_kit_type text;
  v_price numeric(12,2);
  v_weight integer;
  v_slug text;
  v_prod_id uuid;
  v_pass integer;
  v_max_per_shop integer := 6;
BEGIN
  -- 0. Ensure seed shops & their products consistently carry is_seed = true
  UPDATE public.shops s
  SET is_seed = true
  FROM auth.users u
  WHERE s.owner_id = u.id
    AND u.email LIKE 'toko.%@enaknyo.local'
    AND s.is_seed = false;

  UPDATE public.products p
  SET is_seed = true
  FROM public.shops s
  WHERE p.shop_id = s.id
    AND s.is_seed = true
    AND p.is_seed = false;

  -- Ensure every seed shop has shipping_settings and shop_payment_settings
  INSERT INTO public.shipping_settings (shop_id, origin_city, origin_province, enabled_couriers, free_shipping_min)
  SELECT s.id, s.city, s.province, ARRAY['jne', 'jnt', 'sicepat', 'gojek_instant', 'grab_instant'], 150000
  FROM public.shops s
  WHERE s.is_seed = true
    AND NOT EXISTS (SELECT 1 FROM public.shipping_settings ss WHERE ss.shop_id = s.id);

  INSERT INTO public.shop_payment_settings (shop_id, accepted_methods, payout_bank_name, payout_account_number, payout_account_holder)
  SELECT s.id, ARRAY['dana', 'shopeepay', 'gopay', 'ovo', 'qris', 'va_bca', 'va_bni', 'va_mandiri', 'cod'], 'BCA', '8000123499', s.name
  FROM public.shops s
  WHERE s.is_seed = true
    AND NOT EXISTS (SELECT 1 FROM public.shop_payment_settings sps WHERE sps.shop_id = s.id);

  -- 1. Repair every approved recipe that has 0 active products
  FOR v_recipe IN
    SELECT r.*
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
    ORDER BY r.is_popular DESC, r.id ASC
  LOOP
    -- Popular recipes get up to 3 shops; standard recipes get 1-2 shops deterministically
    v_target_sellers := CASE
      WHEN v_recipe.is_popular THEN 3
      WHEN (v_recipe.id % 2) = 0 THEN 2
      ELSE 1
    END;
    v_assigned_count := 0;

    -- Pass 1 respects <= 6 recipes per seed shop; Pass 2 relaxes cap only if needed so 0 recipes are left uncovered
    FOR v_pass IN 1..2 LOOP
      EXIT WHEN v_assigned_count >= v_target_sellers;

      FOR v_shop IN
        SELECT cand.*
        FROM (
          SELECT
            s.id,
            s.name,
            s.slug,
            s.city,
            s.province,
            (SELECT count(DISTINCT p2.recipe_id) FROM public.products p2 WHERE p2.shop_id = s.id AND p2.status = 'active') AS recipe_cnt,
            CASE
              WHEN lower(v_recipe.region) = 'padang' AND s.province IN ('Sumatera Barat', 'Sumatera Utara') THEN 0
              WHEN lower(v_recipe.region) = 'betawi' AND s.province = 'DKI Jakarta' THEN 0
              WHEN lower(v_recipe.region) = 'sunda' AND s.province = 'Jawa Barat' THEN 0
              WHEN lower(v_recipe.region) = 'jawa' AND s.province IN ('DI Yogyakarta', 'Jawa Timur', 'Jawa Tengah', 'DKI Jakarta') THEN 0
              WHEN lower(v_recipe.region) LIKE '%bali%' AND s.province = 'Bali' THEN 0
              WHEN lower(v_recipe.region) LIKE '%sulawesi%' AND s.province IN ('Sulawesi Selatan', 'Sulawesi Utara') THEN 0
              WHEN lower(v_recipe.region) LIKE '%kalimantan%' AND s.province = 'Kalimantan Timur' THEN 0
              WHEN lower(v_recipe.region) LIKE '%papua%' AND s.province = 'Papua' THEN 0
              ELSE 1
            END AS region_priority
          FROM public.shops s
          WHERE s.is_seed = true
            AND s.status = 'approved'
            AND s.is_open = true
            AND s.holiday_mode = false
            AND NOT EXISTS (
              SELECT 1 FROM public.products p_ex
              WHERE p_ex.shop_id = s.id AND p_ex.recipe_id = v_recipe.id
            )
        ) cand
        ORDER BY
          -- First slot prefers region match; subsequent slots allow cross-region variety
          CASE WHEN v_assigned_count = 0 THEN cand.region_priority ELSE 0 END ASC,
          cand.recipe_cnt ASC,
          md5(cand.id::text || '-' || v_recipe.id::text) ASC
      LOOP
        EXIT WHEN v_assigned_count >= v_target_sellers;
        IF v_pass = 1 AND v_shop.recipe_cnt >= v_max_per_shop THEN
          CONTINUE;
        END IF;

        v_kit_type := CASE WHEN ((v_recipe.id + v_assigned_count) % 2) = 0 THEN 'raw' ELSE 'half_cooked' END;
        v_price := 36000 + (((v_recipe.id * 4500) + (v_assigned_count * 6000)) % 54000);
        v_weight := 450 + (((v_recipe.id * 50) + (v_assigned_count * 75)) % 450);
        v_slug := v_shop.slug || '-' || v_recipe.slug;

        INSERT INTO public.products (
          shop_id, recipe_id, title, slug, description, price, stock, kit_type,
          serving_size, serving_options, weight_gram, shelf_life_days, storage_info,
          halal_status, status, is_seed
        )
        VALUES (
          v_shop.id,
          v_recipe.id,
          'Kit ' || v_recipe.title || ' - ' || v_shop.city,
          v_slug,
          'Paket bahan segar terukur untuk memasak ' || v_recipe.title || ' dari ' || v_shop.name || '.',
          v_price,
          20 + ((v_recipe.id + v_assigned_count) % 15),
          v_kit_type,
          2,
          jsonb_build_array(
            jsonb_build_object('serving_size', 2, 'price', v_price, 'weight_gram', v_weight),
            jsonb_build_object('serving_size', 4, 'price', round(v_price * 1.8), 'weight_gram', round(v_weight * 1.9)),
            jsonb_build_object('serving_size', 6, 'price', round(v_price * 2.5), 'weight_gram', round(v_weight * 2.8))
          ),
          v_weight,
          CASE WHEN v_kit_type = 'raw' THEN 3 ELSE 5 END,
          'Simpan di kulkas suhu 2-5°C segera setelah diterima',
          'halal_certified',
          'active',
          true
        )
        ON CONFLICT (slug) DO NOTHING
        RETURNING id INTO v_prod_id;

        IF v_prod_id IS NOT NULL THEN
          INSERT INTO public.product_images (product_id, image_url, is_primary, sort_order)
          VALUES (v_prod_id, COALESCE(NULLIF(btrim(v_recipe.image_url), ''), 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=800&auto=format&fit=crop&q=80'), true, 1);
          v_assigned_count := v_assigned_count + 1;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;

  -- 2. Top up any seed shop that currently has fewer than 3 distinct recipes
  FOR v_shop IN
    SELECT s.*
    FROM public.shops s
    WHERE s.is_seed = true
      AND s.status = 'approved'
      AND s.is_open = true
      AND s.holiday_mode = false
  LOOP
    SELECT count(DISTINCT p.recipe_id) INTO v_assigned_count
    FROM public.products p
    WHERE p.shop_id = v_shop.id AND p.status = 'active';

    WHILE v_assigned_count < 3 LOOP
      SELECT r.* INTO v_recipe
      FROM public.recipes_db r
      WHERE r.status = 'approved'
        AND NOT EXISTS (
          SELECT 1 FROM public.products p_ex
          WHERE p_ex.shop_id = v_shop.id AND p_ex.recipe_id = r.id
        )
      ORDER BY md5(v_shop.id::text || '-' || r.id::text)
      LIMIT 1;

      EXIT WHEN NOT FOUND;

      v_kit_type := CASE WHEN ((v_recipe.id + v_assigned_count) % 2) = 0 THEN 'raw' ELSE 'half_cooked' END;
      v_price := 38000 + (((v_recipe.id * 4000) + (v_assigned_count * 5000)) % 52000);
      v_weight := 500 + ((v_recipe.id * 40) % 400);
      v_slug := v_shop.slug || '-' || v_recipe.slug;

      INSERT INTO public.products (
        shop_id, recipe_id, title, slug, description, price, stock, kit_type,
        serving_size, serving_options, weight_gram, shelf_life_days, storage_info,
        halal_status, status, is_seed
      )
      VALUES (
        v_shop.id,
        v_recipe.id,
        'Kit ' || v_recipe.title || ' - ' || v_shop.city,
        v_slug,
        'Paket bahan segar terukur untuk memasak ' || v_recipe.title || ' dari ' || v_shop.name || '.',
        v_price,
        20,
        v_kit_type,
        2,
        jsonb_build_array(
          jsonb_build_object('serving_size', 2, 'price', v_price, 'weight_gram', v_weight),
          jsonb_build_object('serving_size', 4, 'price', round(v_price * 1.8), 'weight_gram', round(v_weight * 1.9)),
          jsonb_build_object('serving_size', 6, 'price', round(v_price * 2.5), 'weight_gram', round(v_weight * 2.8))
        ),
        v_weight,
        CASE WHEN v_kit_type = 'raw' THEN 3 ELSE 5 END,
        'Simpan di kulkas suhu 2-5°C segera setelah diterima',
        'halal_certified',
        'active',
        true
      )
      ON CONFLICT (slug) DO NOTHING
      RETURNING id INTO v_prod_id;

      IF v_prod_id IS NOT NULL THEN
        INSERT INTO public.product_images (product_id, image_url, is_primary, sort_order)
        VALUES (v_prod_id, COALESCE(NULLIF(btrim(v_recipe.image_url), ''), 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=800&auto=format&fit=crop&q=80'), true, 1);
      END IF;

      v_assigned_count := v_assigned_count + 1;
    END LOOP;
  END LOOP;
END $$;
