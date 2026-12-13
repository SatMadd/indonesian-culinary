-- Phase 2 Marketplace Seed Script (Idempotent)
-- Creates 11 Indonesian seed shops (is_seed = true) across Jawa, Sumatera, Kalimantan, Sulawesi, Bali, and Papua,
-- along with fake owner accounts (password: EnaknyoSeed123!), shipping/payment settings,
-- approved seed recipes (if missing), and 3-6 meal-kit products per shop (popular recipes sold by 2-3 shops).

DO $$
DECLARE
  v_shop_defs jsonb := '[
    {"email":"toko.jakarta@enaknyo.local","name":"Dapur Betawi Harmoni","slug":"dapur-betawi-harmoni","city":"Jakarta Selatan","province":"DKI Jakarta","address":"Jl. Kemang Raya No. 18","phone":"081210000001","desc":"Spesialis soto, semur, dan hidangan rumahan Betawi & Nusantara siap masak."},
    {"email":"toko.bandung@enaknyo.local","name":"Saung Sunda Parahyangan","slug":"saung-sunda-parahyangan","city":"Kota Bandung","province":"Jawa Barat","address":"Jl. Dago Pakar No. 42","phone":"081210000002","desc":"Sayuran segar Lembang dan bumbu racik Sunda otentik."},
    {"email":"toko.jogja@enaknyo.local","name":"Pawon Mataram Jogja","slug":"pawon-mataram-jogja","city":"Kota Yogyakarta","province":"DI Yogyakarta","address":"Jl. Malioboro No. 88","phone":"081210000003","desc":"Paket gudeg, soto ayam, dan lauk Jawa tradisional."},
    {"email":"toko.surabaya@enaknyo.local","name":"Warung Rempah Suroboyo","slug":"warung-rempah-suroboyo","city":"Kota Surabaya","province":"Jawa Timur","address":"Jl. Darmo Permai No. 12","phone":"081210000004","desc":"Meal-kit Jawa Timuran lengkap dengan bumbu ulek segar."},
    {"email":"toko.padang@enaknyo.local","name":"Ranah Minang Asli","slug":"ranah-minang-asli","city":"Kota Padang","province":"Sumatera Barat","address":"Jl. Khatib Sulaiman No. 25","phone":"081210000005","desc":"Rendang, gulai, dan sambal lado Minangkabau langsung dari Padang."},
    {"email":"toko.medan@enaknyo.local","name":"Deli Kuliner Nusantara","slug":"deli-kuliner-nusantara","city":"Kota Medan","province":"Sumatera Utara","address":"Jl. Iskandar Muda No. 70","phone":"081210000006","desc":"Rempah khas Sumatera Utara dan hidangan Nusantara pilihan."},
    {"email":"toko.bali@enaknyo.local","name":"Bumbu Dewata Ubud","slug":"bumbu-dewata-ubud","city":"Kabupaten Gianyar","province":"Bali","address":"Jl. Raya Ubud No. 31","phone":"081210000007","desc":"Base genep Bali dan lauk Nusantara segar setiap hari."},
    {"email":"toko.balikpapan@enaknyo.local","name":"Borneo Rasa Segar","slug":"borneo-rasa-segar","city":"Kota Balikpapan","province":"Kalimantan Timur","address":"Jl. Jenderal Sudirman No. 55","phone":"081210000008","desc":"Mitra meal-kit terpercaya untuk wilayah Kalimantan."},
    {"email":"toko.makassar@enaknyo.local","name":"Dapur Anging Mammiri","slug":"dapur-anging-mammiri","city":"Kota Makassar","province":"Sulawesi Selatan","address":"Jl. Pettarani No. 14","phone":"081210000009","desc":"Paket masakan berkuah kaya rempah dari Sulawesi Selatan."},
    {"email":"toko.manado@enaknyo.local","name":"Minahasa Spice Kitchen","slug":"minahasa-spice-kitchen","city":"Kota Manado","province":"Sulawesi Utara","address":"Jl. Sam Ratulangi No. 99","phone":"081210000010","desc":"Bumbu rica-rica dan rempah segar Sulawesi Utara."},
    {"email":"toko.jayapura@enaknyo.local","name":"Cenderawasih Fresh Kit","slug":"cenderawasih-fresh-kit","city":"Kota Jayapura","province":"Papua","address":"Jl. Ahmad Yani No. 21","phone":"081210000011","desc":"Menghadirkan paket bahan masakan Nusantara hingga Timur Indonesia."}
  ]'::jsonb;

  v_item jsonb;
  v_user_id uuid;
  v_shop_id uuid;
  v_recipe_ids bigint[];
  v_recipe RECORD;
  v_shop_idx integer := 0;
  v_pick_idx integer;
  v_total_recipes integer;
  v_kit_type text;
  v_price numeric(12,2);
  v_slug text;
  v_prod_id uuid;
BEGIN
  -- 1. Ensure baseline approved recipes exist in recipes_db if empty
  IF (SELECT count(*) FROM public.recipes_db WHERE status = 'approved') < 6 THEN
    INSERT INTO public.recipes_db (title, slug, description, image_url, region, prep_time, cook_time, servings, ingredients, steps, is_popular, difficulty, status, author_name)
    VALUES
      (
        'Soto Ayam Lamongan',
        'soto-ayam-seed',
        'Soto ayam hangat kuah kuning gurih dengan taburan koya, seledri, dan jeruk nipis.',
        'https://images.unsplash.com/photo-1541832676-9b763b0239ab?w=800&auto=format&fit=crop&q=80',
        'Jawa', 20, 40, 4,
        to_jsonb(ARRAY['500 gram ayam kampung, potong 4 bagian', '2 liter air', '2 batang serai, memarkan', '3 lembar daun jeruk', '8 butir bawang merah', '5 siung bawang putih']),
        to_jsonb(ARRAY['Rebus ayam bersama serai dan daun salam hingga empuk.', 'Tumis bumbu halus hingga harum lalu masukkan ke kuah.', 'Sajikan hangat dengan koya dan jeruk nipis.']),
        true, 'mudah', 'approved', 'Chef Enaknyo'
      ),
      (
        'Rendang Daging Padang',
        'rendang-padang-seed',
        'Rendang daging sapi empuk dimasak perlahan dengan santan kental dan rempah Minang.',
        'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=800&auto=format&fit=crop&q=80',
        'Padang', 30, 120, 6,
        to_jsonb(ARRAY['1 kg daging sapi has dalam', '1 liter santan kental', '100 gram cabai merah keriting', '10 butir bawang merah', '6 siung bawang putih', '2 batang serai']),
        to_jsonb(ARRAY['Haluskan bumbu lalu tumis bersama serai dan daun kunyit.', 'Masukkan santan dan daging sapi, masak dengan api kecil hingga mengering dan berminyak.']),
        true, 'sulit', 'approved', 'Chef Enaknyo'
      ),
      (
        'Ayam Kecap Sunda',
        'ayam-kecap-seed',
        'Ayam kecap manis gurih dengan saus kental yang meresap sempurna untuk keluarga.',
        'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?w=800&auto=format&fit=crop&q=80',
        'Sunda', 15, 25, 4,
        to_jsonb(ARRAY['500 gram ayam potong', '5 sdm kecap manis', '1 buah bawang bombay', '3 siung bawang putih', '2 cm jahe', '150 ml air']),
        to_jsonb(ARRAY['Goreng ayam setengah matang.', 'Tumis bawang putih, jahe, dan bombay hingga layu, masukkan ayam dan kecap manis, masak hingga meresap.']),
        true, 'mudah', 'approved', 'Chef Enaknyo'
      ),
      (
        'Nasi Goreng Kampung',
        'nasi-goreng-kampung-seed',
        'Nasi goreng gurih dengan terasi, bawang merah, telur, dan acar segar.',
        'https://images.unsplash.com/photo-1603133872878-684f208fb84b?w=800&auto=format&fit=crop&q=80',
        'Jawa', 10, 15, 2,
        to_jsonb(ARRAY['400 gram nasi putih dingin', '2 butir telur ayam', '5 butir bawang merah', '3 siung bawang putih', '2 sdm kecap manis', '1 sdt terasi bakar']),
        to_jsonb(ARRAY['Tumis bumbu halus hingga harum, masukkan telur dan orak-arik.', 'Masukkan nasi dan kecap manis, aduk dengan api besar hingga berasap.']),
        true, 'mudah', 'approved', 'Chef Enaknyo'
      ),
      (
        'Sate Ayam Madura',
        'sate-ayam-madura-seed',
        'Sate ayam bakar dengan bumbu kacang gurih manis dan taburan bawang goreng.',
        'https://images.unsplash.com/photo-1529042410759-befb1204b468?w=800&auto=format&fit=crop&q=80',
        'Jawa', 25, 20, 4,
        to_jsonb(ARRAY['500 gram dada ayam fillet', '200 gram kacang tanah goreng', '4 siung bawang putih', '4 sdm kecap manis', '2 buah jeruk limau']),
        to_jsonb(ARRAY['Tusuk daging ayam, lumuri kecap.', 'Haluskan kacang goreng dan bumbu untuk saus, bakar sate hingga matang kecokelatan.']),
        true, 'sedang', 'approved', 'Chef Enaknyo'
      ),
      (
        'Soto Betawi Susu',
        'soto-betawi-seed',
        'Soto daging khas Betawi berkuah santan dan susu evaporasi yang gurih lembut.',
        'https://images.unsplash.com/photo-1547592166-23ac45744acd?w=800&auto=format&fit=crop&q=80',
        'Betawi', 25, 60, 4,
        to_jsonb(ARRAY['500 gram daging sapi sandung lamur', '250 ml santan cair', '200 ml susu evaporasi', '2 batang serai', '3 butir kapulaga', '2 buah kentang goreng']),
        to_jsonb(ARRAY['Rebus daging hingga empuk.', 'Tumis bumbu halus dan rempah, tuang ke kuah kaldu bersama santan dan susu.']),
        false, 'sedang', 'approved', 'Chef Enaknyo'
      )
    ON CONFLICT (slug) DO NOTHING;
  END IF;

  SELECT array_agg(id ORDER BY id) INTO v_recipe_ids
  FROM public.recipes_db
  WHERE status = 'approved';

  v_total_recipes := COALESCE(array_length(v_recipe_ids, 1), 0);

  -- 2. Create seed owner users, shops, settings, and products
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_shop_defs) LOOP
    v_shop_idx := v_shop_idx + 1;

    SELECT id INTO v_user_id FROM auth.users WHERE email = v_item->>'email' LIMIT 1;

    IF v_user_id IS NULL THEN
      v_user_id := gen_random_uuid();
      INSERT INTO auth.users (
        id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at
      )
      VALUES (
        v_user_id,
        '00000000-0000-0000-0000-000000000000',
        'authenticated',
        'authenticated',
        v_item->>'email',
        crypt('EnaknyoSeed123!', gen_salt('bf')),
        now(),
        '',
        '',
        '',
        '',
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('display_name', v_item->>'name'),
        now(),
        now()
      );
    END IF;

    INSERT INTO public.profiles (id, display_name, role)
    VALUES (v_user_id, v_item->>'name', 'shop_owner')
    ON CONFLICT (id) DO UPDATE SET role = 'shop_owner', display_name = EXCLUDED.display_name;

    INSERT INTO public.shops (
      owner_id, name, slug, description, city, province, address, phone,
      status, is_open, holiday_mode, commission_rate, is_seed, reviewed_at
    )
    VALUES (
      v_user_id,
      v_item->>'name',
      v_item->>'slug',
      v_item->>'desc',
      v_item->>'city',
      v_item->>'province',
      v_item->>'address',
      v_item->>'phone',
      'approved',
      true,
      false,
      5.00,
      true,
      now()
    )
    ON CONFLICT (slug) DO UPDATE SET is_seed = true, status = 'approved'
    RETURNING id INTO v_shop_id;

    INSERT INTO public.shipping_settings (shop_id, origin_city, origin_province, enabled_couriers, free_shipping_min)
    VALUES (
      v_shop_id,
      v_item->>'city',
      v_item->>'province',
      ARRAY['jne', 'jnt', 'sicepat', 'gojek_instant', 'grab_instant'],
      150000
    )
    ON CONFLICT (shop_id) DO NOTHING;

    INSERT INTO public.shop_payment_settings (shop_id, accepted_methods, payout_bank_name, payout_account_number, payout_account_holder)
    VALUES (
      v_shop_id,
      ARRAY['dana', 'shopeepay', 'gopay', 'ovo', 'qris', 'va_bca', 'va_bni', 'va_mandiri', 'cod'],
      'BCA',
      '80001234' || lpad(v_shop_idx::text, 2, '0'),
      v_item->>'name'
    )
    ON CONFLICT (shop_id) DO NOTHING;

    -- Assign 3 to 5 recipes per shop so recipes overlap across 2-3 shops
    IF v_total_recipes > 0 THEN
      FOR v_pick_idx IN 0..(LEAST(4, v_total_recipes - 1)) LOOP
        SELECT * INTO v_recipe
        FROM public.recipes_db
        WHERE id = v_recipe_ids[((v_shop_idx + v_pick_idx - 1) % v_total_recipes) + 1];

        v_kit_type := CASE WHEN (v_shop_idx + v_pick_idx) % 2 = 0 THEN 'raw' ELSE 'half_cooked' END;
        v_price := 38000 + ((v_shop_idx * 3000 + v_pick_idx * 7000) % 55000);
        v_slug := (v_item->>'slug') || '-' || v_recipe.slug;

        INSERT INTO public.products (
          shop_id, recipe_id, title, slug, description, price, stock, kit_type,
          serving_size, serving_options, weight_gram, shelf_life_days, storage_info,
          halal_status, status, is_seed
        )
        VALUES (
          v_shop_id,
          v_recipe.id,
          'Kit ' || v_recipe.title || ' - ' || (v_item->>'city'),
          v_slug,
          'Paket bahan lengkap untuk memasak ' || v_recipe.title || ' oleh ' || (v_item->>'name') || '.',
          v_price,
          25,
          v_kit_type,
          2,
          jsonb_build_array(
            jsonb_build_object('serving_size', 2, 'price', v_price, 'weight_gram', 550),
            jsonb_build_object('serving_size', 4, 'price', round(v_price * 1.8), 'weight_gram', 1050),
            jsonb_build_object('serving_size', 6, 'price', round(v_price * 2.5), 'weight_gram', 1550)
          ),
          550,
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
      END LOOP;
    END IF;
  END LOOP;
END $$;
