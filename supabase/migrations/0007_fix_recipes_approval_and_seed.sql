-- =============================================================================
-- Migration 0007: Fix Legacy Recipe Approval, Seed FALLBACK_RECIPES,
--                 Enforce recipes_db Constraints & Re-run Ingredient Backfill
-- =============================================================================

-- 0. Ensure `category` column exists on recipes_db and recipes_archive
ALTER TABLE public.recipes_db
  ADD COLUMN IF NOT EXISTS category text;

ALTER TABLE public.recipes_archive
  ADD COLUMN IF NOT EXISTS category text;

-- 0b. Ensure slug is non-null, deduplicated, and UNIQUE BEFORE ON CONFLICT (slug)
UPDATE public.recipes_db
SET slug = lower(regexp_replace(COALESCE(NULLIF(btrim(title), ''), 'resep'), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || id::text
WHERE slug IS NULL OR btrim(slug) = '';

DO $$
DECLARE
  dup RECORD;
BEGIN
  FOR dup IN
    SELECT id, slug
    FROM (
      SELECT id, slug, row_number() OVER (PARTITION BY slug ORDER BY id) AS rn
      FROM public.recipes_db
    ) t
    WHERE t.rn > 1
  LOOP
    UPDATE public.recipes_db
    SET slug = dup.slug || '-' || dup.id::text
    WHERE id = dup.id;
  END LOOP;
END $$;

ALTER TABLE public.recipes_db
  ALTER COLUMN slug SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.recipes_db'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) ILIKE '%(slug)%'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'recipes_db'
      AND indexdef ILIKE '%UNIQUE INDEX%(slug)%'
  ) THEN
    ALTER TABLE public.recipes_db ADD CONSTRAINT recipes_db_slug_unique UNIQUE (slug);
  END IF;
END $$;

-- 1. Insert all 17 static FALLBACK_RECIPES from lib/data/recipes.ts if missing (by slug)
--    Set status = 'approved', user_id = NULL, author_name = 'Enaknyo'
--    Note: recipes_db.ingredients and recipes_db.steps are jsonb columns in the live schema.
INSERT INTO public.recipes_db (
  title, slug, description, image_url, region, prep_time, cook_time, servings,
  difficulty, is_popular, category, ingredients, steps, user_id, author_name, status, reviewed_at
)
VALUES
  (
    'Soto Ayam', 'soto-ayam',
    'Soto ayam hangat dengan kuah kuning yang gurih, taburan koya, seledri, dan perasan jeruk nipis.',
    'https://images.unsplash.com/photo-1541832676-9b763b0239ab?w=800&auto=format&fit=crop&q=80',
    'Jawa', 20, 40, 4, 'mudah', true, 'Lauk Pauk',
    to_jsonb(ARRAY['500 gram ayam kampung, potong 4 bagian','2 liter air','2 batang serai, memarkan','3 lembar daun jeruk','2 lembar daun salam','2 batang daun bawang, iris kasar','Bumbu Halus: 8 butir bawang merah, 5 siung bawang putih, 4 butir kemiri, 2 cm kunyit bakar, 2 cm jahe, 1 sdt ketumbar, 1/2 sdt merica bubuk','Bahan Pelengkap: soun seduh, kol iris tipis, telur rebus, seledri iris, bawang goreng, koya']),
    to_jsonb(ARRAY['Rebus ayam dalam air bersama daun salam dan serai hingga daging ayam empuk.','Tumis bumbu halus bersama daun jeruk hingga harum dan matang.','Masukkan tumisan bumbu ke dalam kuah rebusan ayam. Tambahkan garam, merica, dan gula secukupnya.','Keluarkan ayam dari kuah, tiriskan, lalu goreng sebentar hingga kecokelatan. Suwir-suwir daging ayam.','Tata bahan pelengkap dan suwiran ayam di dalam mangkuk saji.','Siram dengan kuah soto panas-panas. Taburi dengan bawang goreng, seledri, dan sajikan bersama jeruk nipis.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Ayam Kecap', 'ayam-kecap',
    'Ayam kecap manis gurih dengan saus kental yang meresap sempurna, cocok untuk menu harian keluarga.',
    'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?w=800&auto=format&fit=crop&q=80',
    'Sunda', 15, 25, 4, 'mudah', true, 'Lauk Pauk',
    to_jsonb(ARRAY['500 gram ayam, potong sesuai selera','5 sdm kecap manis','1 buah bawang bombay, iris memanjang','3 siung bawang putih, cincang halus','2 cm jahe, memarkan','2 batang daun bawang, iris serong','1 sdt garam','1/2 sdt merica bubuk','150 ml air','Minyak secukupnya untuk menggoreng']),
    to_jsonb(ARRAY['Lumuri ayam dengan garam dan merica bubuk, diamkan selama 10 menit.','Goreng ayam hingga setengah matang atau berkulit kecokelatan, lalu tiriskan.','Tumis bawang putih dan jahe hingga harum, lalu masukkan bawang bombay dan tumis hingga layu.','Masukkan ayam goreng, kecap manis, garam, merica bubuk, dan aduk rata.','Tuangkan air, masak dengan api sedang hingga kuah menyusut dan bumbu meresap sempurna.','Masukkan daun bawang sesaat sebelum diangkat, aduk sebentar, lalu sajikan hangat.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Rendang Daging', 'rendang-daging',
    'Rendang daging sapi khas Minangkabau yang kaya akan rempah-rempah asli dan dimasak perlahan hingga kering kecokelatan.',
    'https://images.unsplash.com/photo-1626804475315-9644b37a2fe4?w=800&auto=format&fit=crop&q=80',
    'Padang', 30, 180, 6, 'sulit', true, 'Lauk Pauk',
    to_jsonb(ARRAY['1 kg daging sapi khas luar, potong dadu agak besar','1.000 ml santan kental dari 3 butir kelapa','1.000 ml santan encer','2 batang serai, memarkan','4 lembar daun jeruk','2 lembar daun kunyit, robek-robek','2 buah asam kandis','Bumbu Halus: 150 gr bawang merah, 50 gr bawang putih, 200 gr cabai merah keriting, 3 cm jahe, 3 cm lengkuas, 2 cm kunyit bakar, 1 sdm ketumbar, 1/2 sdt pala bubuk, garam secukupnya']),
    to_jsonb(ARRAY['Rebus santan encer bersama bumbu halus, daun kunyit, serai, daun jeruk, dan asam kandis hingga mendidih.','Masukkan daging sapi, aduk perlahan agar daging tidak hancur dan santan tidak pecah.','Masak dengan api sedang hingga air santan menyusut setengahnya dan mengeluarkan minyak alami.','Tuangkan santan kental, kecilkan api kompor ke tingkat minimal.','Aduk terus secara berkala agar bagian bawah tidak gosong. Masak selama 3-4 jam hingga kuah mengering dan berwarna cokelat gelap.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Udang Asam Manis', 'udang-asam-manis',
    'Udang segar berbalut saus asam manis yang kental dan segar, disajikan dengan potongan wortel dan nanas.',
    'https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=800&auto=format&fit=crop&q=80',
    'Betawi', 15, 15, 3, 'mudah', true, 'Seafood',
    to_jsonb(ARRAY['350 gram udang ukuran sedang, kupas kulit sisakan ekor','1 sdm air jeruk nipis','1 buah bawang bombay, iris tipis','2 siung bawang putih, cincang halus','4 sdm saus tomat','2 sdm saus sambal','1 sdm kecap inggris','1/2 buah nanas kupas, potong kipas kecil','1/2 sdt maizena larutkan dengan sedikit air','Garam dan merica secukupnya']),
    to_jsonb(ARRAY['Lumuri udang dengan air jeruk nipis dan garam, diamkan selama 5 menit.','Tumis bawang putih dan bawang bombay hingga layu dan mengeluarkan aroma harum.','Masukkan udang, aduk cepat hingga udang berubah warna menjadi kemerahan.','Tambahkan saus tomat, saus sambal, kecap inggris, garam, dan merica bubuk. Aduk rata.','Masukkan potongan nanas dan tuangkan larutan maizena untuk mengentalkan saus.','Masak sebentar hingga saus meletup-letup, angkat, lalu segera sajikan.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Nasi Goreng Spesial', 'nasi-goreng-spesial',
    'Nasi goreng aromatik khas Indonesia dilengkapi dengan telur mata sapi, ayam suwir, bakso, dan kerupuk udang.',
    'https://images.unsplash.com/photo-1512058564366-18510be2db19?w=800&auto=format&fit=crop&q=80',
    'Jawa', 10, 15, 2, 'mudah', true, 'Masakan Jawa',
    to_jsonb(ARRAY['2 piring nasi dingin sisa semalam','2 butir telur (1 untuk dicampur, 1 untuk telur mata sapi)','5 butir bakso sapi, iris tipis','50 gram ayam suwir','2 sdm kecap manis','1 sdm saus tiram','1 batang daun bawang, iris halus','Bumbu Halus: 4 butir bawang merah, 2 siung bawang putih, 2 buah cabai merah keriting, 1 butir kemiri, 1/2 sdt terasi bakar, garam secukupnya']),
    to_jsonb(ARRAY['Tumis bumbu halus hingga harum dan benar-benar matang.','Sisihkan bumbu ke pinggir wajan, masukkan 1 butir telur di tengah wajan lalu buat orak-arik.','Masukkan bakso sapi dan ayam suwir, aduk rata dengan bumbu dan telur.','Masukkan nasi dingin, lalu tambahkan kecap manis, saus tiram, dan daun bawang.','Aduk cepat dengan api besar hingga nasi tercampur rata dan matang berasap (smoky).','Sajikan nasi goreng hangat dengan telur mata sapi, irisan mentimun, tomat, dan kerupuk.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Sambal Terasi', 'sambal-terasi',
    'Sambal khas Nusantara dengan rasa pedas pedas manis berkat terasi bakar pilihan dan cabai segar.',
    'https://images.unsplash.com/photo-1588166524941-3bf61a9c41db?w=800&auto=format&fit=crop&q=80',
    'Sunda', 10, 10, 5, 'mudah', true, 'Sayuran',
    to_jsonb(ARRAY['10 buah cabai merah keriting','8 buah cabai rawit merah (sesuai selera)','5 butir bawang merah','2 siung bawang putih','1 sdt terasi bakar beraroma kuat','1 buah tomat merah kecil','1 sdt gula merah sisir','1 sdt air jeruk limau','Minyak goreng dan garam secukupnya']),
    to_jsonb(ARRAY['Panaskan sedikit minyak, goreng cabai merah, cabai rawit, bawang merah, bawang putih, dan tomat hingga layu.','Angkat lalu ulek kasar bahan sambal yang sudah digoreng bersama terasi bakar.','Tambahkan gula merah dan garam, ulek kembali hingga merata.','Koreksi rasa, lalu beri kucuran air jeruk limau untuk sensasi segar.','Sambal siap disajikan sebagai pelengkap lalapan dan lauk pauk goreng.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Gado-Gado Betawi', 'gado-gado-betawi',
    'Salad khas Indonesia berisi sayuran rebus segar, tahu, tempe, kentang, disiram bumbu kacang gurih pedas.',
    'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=800&auto=format&fit=crop&q=80',
    'Betawi', 20, 20, 3, 'sedang', true, 'Sayuran',
    to_jsonb(ARRAY['150 gram sayuran: kangkung, taoge, kol (rebus terpisah)','1 buah kentang rebus, potong dadu','1 buah tahu goreng & 1 papan tempe goreng, potong-potong','1 buah mentimun, iris tipis segar','Bahan Bumbu Kacang: 150 gr kacang tanah goreng (haluskan), 2 siung bawang putih, 3 buah cabai rawit, 1 sdm gula merah sisir, 1 sdt air asam jawa, garam secukupnya, air hangat secukupnya','Pelengkap: kerupuk emping melinjo, telur rebus, bawang goreng']),
    to_jsonb(ARRAY['Ulek bawang putih, cabai rawit, dan garam di cobek hingga halus.','Tambahkan gula merah, lalu masukkan kacang tanah goreng yang sudah dihaluskan dan air asam jawa.','Tuangkan air hangat sedikit demi sedikit sambil diulek/diaduk hingga bumbu kacang mengental dan licin.','Tata sayuran rebus, kentang, tahu, tempe, dan mentimun di piring saji.','Siram dengan bumbu kacang di atasnya hingga merata.','Sajikan dengan telur rebus di atasnya, taburan bawang goreng, dan kerupuk emping.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Sate Ayam Madura', 'sate-ayam-madura',
    'Sate ayam bakar aromatik berbalut bumbu kacang halus khas Madura, disajikan dengan lontong dan acar.',
    'https://images.unsplash.com/photo-1529042410759-befb1204b468?w=800&auto=format&fit=crop&q=80',
    'Jawa', 25, 20, 4, 'sedang', true, 'Lauk Pauk',
    to_jsonb(ARRAY['500 gram dada ayam fillet, potong dadu kecil','Tusuk sate secukupnya','Bahan Saus Kacang: 200 gr kacang tanah goreng, 3 siung bawang putih, 4 butir bawang merah, 2 buah cabai merah keriting, 3 sdm kecap manis, garam, gula merah secukupnya, air hangat secukupnya','Bahan Olesan Sate: 2 sdm bumbu kacang, 2 sdm kecap manis, 1 sdm minyak goreng','Bahan Pelengkap: lontong, bawang goreng, irisan bawang merah segar, cabai rawit rebus']),
    to_jsonb(ARRAY['Tusuk potongan daging ayam ke tusuk sate (sekitar 4-5 potongan per tusuk).','Untuk saus kacang: Haluskan kacang tanah, bawang putih, bawang merah, cabai merah keriting dengan sedikit air hangat. Masak saus kacang dengan api kecil hingga mengeluarkan minyak alami, tambahkan kecap manis, garam, dan gula merah.','Campurkan bahan olesan sate di wadah datar. Lumuri sate ayam dengan bahan olesan secara merata.','Bakar sate di atas panggangan atau bara api sambil dibolak-balik hingga matang kecokelatan beraroma bakar.','Sajikan sate ayam di piring datar, siram dengan saus kacang hangat, beri kecap manis, bawang goreng, lontong, dan potongan cabai rawit.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Ayam Balado', 'ayam-balado',
    'Ayam goreng renyah yang dibalur dengan sambal balado khas Minang yang pedas, gurih, dan sedikit asam segar.',
    '/images/recipes/ayam-balado.jpg',
    'Padang', 15, 25, 4, 'mudah', false, 'Lauk Pauk',
    to_jsonb(ARRAY['1 ekor ayam (negeri atau kampung), potong menjadi 4-8 bagian','1-2 sdm air jeruk nipis','8 butir bawang merah, iris kasar','10 buah cabai merah keriting, ulek kasar','1 buah tomat merah, cincang','1 sdt garam','Minyak goreng secukupnya untuk menggoreng dan menumis']),
    to_jsonb(ARRAY['Baluri potongan ayam dengan campuran 1 sdm garam dan air jeruk nipis.','Diamkan sekitar 10 menit agar meresap, lalu tiriskan.','Goreng ayam dalam minyak panas dengan api sedang hingga matang kecokelatan. Angkat dan tiriskan.','Panaskan sekitar 5 sdm minyak sisa menggoreng ayam, tumis irisan bawang merah hingga layu dan harum.','Masukkan cabai merah ulek dan tomat cincang, aduk rata dan masak sampai cabai matang dan harum.','Tambahkan ayam goreng ke dalam tumisan bumbu, lalu aduk rata.','Beri sedikit air jeruk nipis dan garam secukupnya, lalu aduk hingga bumbu tercampur sempurna dan meresap.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Ayam Goreng Mentega', 'ayam-goreng-mentega',
    'Ayam goreng gurih berbalut saus mentega kental manis gurih dengan aroma bawang bombay yang harum.',
    '/images/recipes/ayam-goreng-mentega.jpg',
    'Betawi', 20, 30, 4, 'mudah', false, 'Lauk Pauk',
    to_jsonb(ARRAY['500 gram daging ayam, potong kecil-kecil dan cuci bersih','4 siung bawang putih, memarkan','3 cm kunyit bubuk','Kaldu ayam bubuk secukupnya','1/2 sdt ketumbar bubuk','1 sdt garam','Bahan Saus Mentega:','2 sdm mentega','4 sdm kecap manis','1 sdm saus tiram','1 sdm kecap asin','1 buah bawang bombay, iris melintang','4 siung bawang putih, cincang halus','2 buah cabai merah, iris serong','Daun bawang cincang secukupnya','1 sdt tepung maizena, larutkan dengan sedikit air','Garam dan merica bubuk secukupnya','Air secukupnya']),
    to_jsonb(ARRAY['Rebus (ungkep) ayam bersama bawang putih, kunyit bubuk, kaldu ayam, ketumbar, dan garam hingga bumbu meresap dan air menyusut.','Goreng ayam yang sudah diungkep dalam minyak panas sampai matang kecokelatan, lalu tiriskan.','Untuk saus: Lelehkan mentega di wajan, tumis bawang putih cincang dan bawang bombay hingga layu dan harum.','Tambahkan kecap manis, saus tiram, kecap asin, cabai merah iris, garam, dan merica bubuk. Tuang sedikit air dan aduk rata.','Tuangkan larutan maizena untuk mengentalkan saus, aduk hingga meletup-letup.','Masukkan ayam goreng ke dalam saus mentega, aduk rata hingga bumbu melapisi seluruh permukaan ayam.','Masukkan daun bawang cincang sesaat sebelum diangkat, aduk sebentar, lalu sajikan hangat.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Ayam Pop', 'ayam-pop',
    'Ayam kampung rebus air kelapa khas Minang yang lembut gurih, digoreng sebentar agar permukaannya tetap putih bersih.',
    '/images/recipes/ayam-pop.jpg',
    'Padang', 15, 35, 4, 'sedang', false, 'Lauk Pauk',
    to_jsonb(ARRAY['1 ekor ayam kampung (±800 gram), potong menjadi 4 bagian dan kupas kulitnya','300 ml air kelapa murni','4 siung bawang putih, haluskan','1/2 sdm jahe parut','1 sdt garam','Minyak goreng kelapa secukupnya untuk menggoreng']),
    to_jsonb(ARRAY['Campurkan air kelapa dengan bumbu halus (bawang putih, jahe parut, dan garam) di panci.','Masukkan potongan ayam kampung, lalu masak dengan api kecil.','Bolak-balik ayam secara berkala hingga daging mulai empuk dan air kelapa menyusut habis.','Angkat ayam dan biarkan mendingin.','Panaskan minyak kelapa dalam jumlah cukup banyak.','Goreng ayam sebentar saja (sekitar 5-10 detik per sisi, jangan sampai kecokelatan atau garing). Angkat dan tiriskan.','Sajikan ayam pop dengan pelengkap seperti sambal merah khas, irisan bawang merah segar, daun singkong rebus, dan kecap manis.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Gulai Tunjang', 'gulai-tunjang',
    'Gulai kikil sapi yang tebal dan empuk, dimasak lambat dalam kuah santan kaya rempah khas Padang.',
    '/images/recipes/gulai-tunjang.jpg',
    'Padang', 20, 60, 5, 'sedang', false, 'Lauk Pauk',
    to_jsonb(ARRAY['500 gram tunjang (kikil sapi), bersihkan dan rebus empuk','250 gram rebung muda, iris tipis dan rebus sebentar','1.5 liter santan (dari 1.5 butir kelapa parut)','4 sdt bumbu pemasak kambing bubuk khas Minang','Bumbu Halus:','60 gram cabai merah giling','8 butir bawang merah','5 siung bawang putih','1 cm jahe','1 cm lengkuas','1 cm kunyit bakar','Bahan Aromatik:','1 batang serai, memarkan','1 lembar daun kunyit, robek-robek','3 lembar daun jeruk purut','1 lembar daun salam']),
    to_jsonb(ARRAY['Tumis bumbu halus bersama bahan aromatik (serai, daun kunyit, daun jeruk, daun salam) hingga harum dan matang.','Masukkan bumbu pemasak kambing bubuk, aduk rata.','Tuangkan santan perlahan sambil diaduk terus agar santan tidak pecah.','Masukkan potongan tunjang and rebung rebus ke dalam kuah santan.','Masak dengan api sedang cenderung kecil sambil sesekali diaduk perlahan hingga santan menyusut, mengeluarkan minyak kemerahan, dan kuah mengental.','Koreksi rasa dengan garam, matikan api, lalu sajikan hangat.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Sayur Sop Baso Sosis', 'sayur-sop-baso-sosis',
    'Sup sayur wortel hangat yang simpel dan lezat dengan tambahan bakso sapi kenyal dan sosis ayam.',
    '/images/recipes/sayur-sop-baso-sosis.jpg',
    'Sunda', 10, 15, 3, 'mudah', false, 'Sayuran',
    to_jsonb(ARRAY['2 buah sosis, iris bulat','5 butir bakso sapi, iris tipis','3 buah wortel, potong bulat tipis','1 batang daun bawang, iris kasar','2 siung bawang merah, cincang halus','2 siung bawang putih, cincang halus','Kaldu bubuk secukupnya','Merica bubuk secukupnya','2 gelas air (500 ml)','Minyak goreng secukupnya untuk menumis']),
    to_jsonb(ARRAY['Potong wortel, daun bawang, bakso, dan sosis sesuai selera.','Tumis cincangan bawang merah dan bawang putih dalam sedikit minyak hingga layu dan harum. Angkat dan sisihkan.','Didihkan 2 gelas air dalam panci. Setelah mendidih, masukkan wortel dan masak hingga setengah matang.','Masukkan sosis, bakso, daun bawang, serta tumisan bawang merah dan putih ke dalam panci.','Bumbui dengan kaldu bubuk, garam, dan merica secukupnya.','Masak hingga semua bahan matang dan wortel empuk. Koreksi rasa, matikan kompor, lalu sajikan hangat.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Soto Betawi', 'soto-betawi',
    'Soto daging sapi legendaris khas Jakarta dengan kuah santan campur susu yang creamy dan gurih beraroma cengkih.',
    '/images/recipes/soto-betawi.jpg',
    'Betawi', 20, 50, 4, 'sedang', false, 'Lauk Pauk',
    to_jsonb(ARRAY['500 gram daging sapi (sengkel atau sandung lamur)','1 liter air','500 ml santan kental','300 ml susu sapi cair plain','3 lembar daun jeruk','5 butir cengkih','2 butir kapulaga','2 batang serai, memarkan','1 batang kecil kayu manis','3 cm lengkuas, memarkan','2 buah kentang, kupas dan potong-potong','3 batang daun bawang, iris halus','2 sdt garam','1 sdt gula pasir','3 sdm minyak untuk menumis bumbu','Bumbu Halus:','15 siung bawang merah','5 siung bawang putih','3 butir kemiri, disangrai','1 sdt merica butiran','1/2 sdt jintan','1 sdt ketumbar, disangrai','1 cm jahe','Bahan Pelengkap:','Emping melinjo goreng, jeruk nipis, irisan tomat segar, sambal rawit merah, bawang goreng secukupnya']),
    to_jsonb(ARRAY['Rebus daging sapi dalam air mendidih selama 5-10 menit hingga kotorannya keluar. Buang air rebusan pertama, lalu bilas daging bersih.','Rebus kembali daging dengan 1 liter air baru sampai setengah empuk. Potong dadu daging tersebut, sisakan air kaldunya di panci.','Panaskan minyak, tumis bumbu halus bersama daun jeruk, serai, dan lengkuas hingga matang kecokelatan dan wangi.','Masukkan tumisan bumbu ke dalam panci berisi rebusan daging dan kaldu.','Tambahkan cengkih, kapulaga, kayu manis, garam, dan gula pasir. Aduk merata.','Tuangkan santan kental dan susu cair perlahan. Masak dengan api sedang sambil diaduk berkala agar kuah tidak pecah hingga daging empuk.','Masukkan potongan kentang, masak hingga empuk, lalu tambahkan irisan daun bawang. Aduk sebentar, lalu angkat.','Sajikan soto Betawi panas-panas bersama irisan tomat, emping melinjo, jeruk nipis, sambal rawit, dan taburan bawang goreng.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Tumis Kangkung Tempe', 'tumis-kangkung-tempe',
    'Tumis kangkung sederhana yang unik dengan tambahan tempe hancur goreng gurih beraroma bawang putih.',
    '/images/recipes/tumis-kangkung-tempe.jpg',
    'Jawa', 10, 10, 2, 'mudah', false, 'Sayuran',
    to_jsonb(ARRAY['2 ikat kangkung segar, petik daunnya dan cuci bersih','1 papan tempe ukuran kecil','3 siung bawang merah','2 siung bawang putih','2 buah cabai rawit merah galak','3 buah cabai keriting merah','1 sdm kecap manis','1/2 sdt garam','1/2 sdt penyedap rasa','1/2 sdt gula pasir','Minyak goreng secukupnya untuk menggoreng tempe dan menumis']),
    to_jsonb(ARRAY['Haluskan bumbu (bawang merah, bawang putih, cabai rawit, cabai keriting).','Potong tempe, goreng hingga matang kecokelatan dan tiriskan.','Hancurkan/ulek kasar tempe goreng yang masih hangat, sisihkan.','Tumis bumbu halus di wajan hingga matang dan beraroma harum.','Masukkan tempe hancur ke dalam tumisan bumbu, aduk rata lalu beri sedikit air.','Masukkan kangkung bersih, bumbui dengan kecap manis, garam, penyedap rasa, dan gula pasir.','Aduk cepat menggunakan api besar hingga kangkung layu tapi warnanya tetap hijau segar. Angkat dan sajikan.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Rawon Daging Sapi', 'rawon-daging-sapi',
    'Sup daging sapi hitam legendaris khas Jawa Timur dengan cita rasa buah kluwek gurih berpadu aroma daun jeruk purut.',
    '/images/recipes/rawon.jpg',
    'Jawa', 20, 60, 4, 'sedang', false, 'Lauk Pauk',
    to_jsonb(ARRAY['500 gram daging sapi (sengkel atau sandung lamur)','1.5 liter air','5 buah kluwek, ambil isinya dan seduh air panas','6 siung bawang merah','4 siung bawang putih','3 butir kemiri, sangrai','2 cm kunyit','2 cm jahe','1 sdt ketumbar bubuk','1/2 sdt merica bubuk','3 cm lengkuas, memarkan','2 batang serai, memarkan','3 lembar daun jeruk purut','2 lembar daun salam','1 batang kayu manis kecil','2 butir kapulaga','2 batang daun bawang, iris kasar','Garam dan gula pasir secukupnya','Minyak secukupnya untuk menumis']),
    to_jsonb(ARRAY['Rebus daging sapi dalam 1.5 liter air mendidih hingga setengah empuk. Angkat daging, potong dadu kecil, saring air kaldunya dan didihkan kembali.','Haluskan bumbu (bawang merah, bawang putih, kemiri, kunyit, jahe, ketumbar, merica) beserta isi buah kluwek seduh.','Tumis bumbu halus bersama lengkuas, serai, daun jeruk, daun salam, kayu manis, dan kapulaga hingga bumbu matang tanak serta harum.','Masukkan tumisan bumbu ke dalam air kaldu rebusan daging sapi.','Masukkan kembali potongan daging sapi, tambahkan garam dan gula secukupnya.','Masak dengan api kecil agar bumbu kluwek meresap sempurna ke dalam serat daging.','Masukkan irisan daun bawang sesaat sebelum diangkat, aduk rata.','Sajikan rawon hangat bersama pelengkap wajib: nasi putih, taoge pendek segar, telur asin, jeruk nipis, sambal terasi, dan kerupuk udang.']),
    NULL, 'Enaknyo', 'approved', now()
  ),
  (
    'Opor Ayam Kuning', 'opor-ayam-kuning',
    'Hidangan ayam kuah santan kental gurih berwarna kekuningan, aroma serai dan kunyit yang khas menyatu sempurna.',
    '/images/recipes/opor-ayam.jpg',
    'Jawa', 15, 40, 4, 'mudah', false, 'Lauk Pauk',
    to_jsonb(ARRAY['500 gram daging ayam, potong sesuai selera dan cuci bersih','800 ml santan (dari 1 butir kelapa, pisahkan encer dan kental)','6 siung bawang merah','4 siung bawang putih','3 butir kemiri, sangrai','2 cm kunyit bakar','2 cm jahe','1 sdt ketumbar bubuk','1/2 sdt merica bubuk','2 lembar daun salam','3 lembar daun jeruk purut','2 batang serai, memarkan','Garam, gula, dan penyedap rasa secukupnya','Minyak secukupnya untuk menumis']),
    to_jsonb(ARRAY['Haluskan bumbu (bawang merah, bawang putih, kemiri, kunyit, jahe, ketumbar, merica).','Tumis bumbu halus bersama serai memar, daun salam, dan daun jeruk purut hingga harum dan matang.','Masukkan potongan daging ayam ke dalam tumisan, aduk rata hingga ayam berubah warna menjadi putih.','Tuangkan santan encer terlebih dahulu. Masak dengan api sedang hingga ayam mulai empuk dan bumbu meresap.','Tuangkan santan kental, beri garam, gula pasir, dan penyedap rasa secukupnya.','Kecilkan api, masak opor sambil diaduk-aduk secara berkala agar santan tidak pecah.','Setelah ayam benar-benar empuk dan kuah mengental berminyak, angkat opor.','Sajikan opor ayam dengan taburan bawang goreng gurih di atasnya.']),
    NULL, 'Enaknyo', 'approved', now()
  )
ON CONFLICT (slug) DO NOTHING;

-- 2. Approve legacy recipes explicitly without touching genuine post-migration user pending submissions.
--    Rule 1 (System/Unowned Legacy): user_id IS NULL AND (status IS NULL OR status = 'pending')
--    Rule 2 (Pre-Marketplace Legacy): created_at < '2026-12-13T00:00:00Z'::timestamptz AND (status IS NULL OR status = 'pending')
DO $$
DECLARE
  v_rule1_count integer;
  v_rule2_count integer;
  v_preserved_pending integer;
BEGIN
  SELECT count(*) INTO v_rule1_count
  FROM public.recipes_db
  WHERE user_id IS NULL AND (status IS NULL OR status = 'pending');

  SELECT count(*) INTO v_rule2_count
  FROM public.recipes_db
  WHERE user_id IS NOT NULL
    AND created_at < '2026-12-13T00:00:00Z'::timestamptz
    AND (status IS NULL OR status = 'pending');

  SELECT count(*) INTO v_preserved_pending
  FROM public.recipes_db
  WHERE user_id IS NOT NULL
    AND created_at >= '2026-12-13T00:00:00Z'::timestamptz
    AND status = 'pending';

  RAISE NOTICE 'Rule 1 (user_id IS NULL & NULL/pending) to approve: %', v_rule1_count;
  RAISE NOTICE 'Rule 2 (user_id NOT NULL, created < 2026-12-13 & NULL/pending) to approve: %', v_rule2_count;
  RAISE NOTICE 'Genuine user pending submissions preserved: %', v_preserved_pending;

  UPDATE public.recipes_db
  SET
    status = 'approved',
    reviewed_at = COALESCE(reviewed_at, now())
  WHERE (status IS NULL OR status = 'pending')
    AND (
      user_id IS NULL
      OR created_at < '2026-12-13T00:00:00Z'::timestamptz
    );
END $$;

-- 3. Enforce status NOT NULL DEFAULT 'pending' and status check constraint
UPDATE public.recipes_db
SET status = 'pending'
WHERE status IS NULL;

ALTER TABLE public.recipes_db
  ALTER COLUMN status SET DEFAULT 'pending',
  ALTER COLUMN status SET NOT NULL;

ALTER TABLE public.recipes_db
  DROP CONSTRAINT IF EXISTS recipes_db_status_check;

ALTER TABLE public.recipes_db
  ADD CONSTRAINT recipes_db_status_check CHECK (status IN ('pending', 'approved', 'rejected'));

-- 4. Re-run ingredient migration idempotently for any recipe missing recipe_ingredients (jsonb array)
DO $$
DECLARE
  rec RECORD;
  raw_line text;
  idx integer;
  cleaned text;
  m text[];
  qty_text text;
  qty_num numeric(10,3);
  unit_text text;
  ing_name text;
  note_text text;
  v_ingredient_id bigint;
BEGIN
  FOR rec IN
    SELECT r.id, r.ingredients
    FROM public.recipes_db r
    WHERE r.ingredients IS NOT NULL
      AND jsonb_typeof(r.ingredients::jsonb) = 'array'
      AND NOT EXISTS (SELECT 1 FROM public.recipe_ingredients ri WHERE ri.recipe_id = r.id)
  LOOP
    idx := 0;
    FOR raw_line IN
      SELECT elem
      FROM jsonb_array_elements_text(rec.ingredients::jsonb) AS elem
    LOOP
      idx := idx + 1;
      cleaned := btrim(raw_line);
      IF cleaned = '' THEN
        CONTINUE;
      END IF;

      qty_num := NULL;
      unit_text := NULL;
      note_text := NULL;
      ing_name := cleaned;

      m := regexp_match(
        cleaned,
        '^([0-9]+(?:\.[0-9]+|/[0-9]+)?)\s*(gram|gr|g|kg|ml|liter|l|sdm|sdt|siung|butir|buah|batang|lembar|cm|ekor|potong|ikat|bungkus|sachet|genggam|mangkok|gelas|keping|papan|ruas)\b\.?\s+(.+)$',
        'i'
      );

      IF m IS NOT NULL THEN
        qty_text := m[1];
        unit_text := lower(m[2]);
        ing_name := btrim(m[3]);

        IF qty_text LIKE '%/%' THEN
          qty_num := round(
            (split_part(qty_text, '/', 1)::numeric / NULLIF(split_part(qty_text, '/', 2)::numeric, 0)),
            3
          );
        ELSE
          qty_num := qty_text::numeric(10,3);
        END IF;

        IF position(',' IN ing_name) > 0 THEN
          note_text := btrim(substring(ing_name FROM position(',' IN ing_name) + 1));
          ing_name := btrim(substring(ing_name FROM 1 FOR position(',' IN ing_name) - 1));
        END IF;
      ELSE
        note_text := cleaned;
        ing_name := left(cleaned, 120);
      END IF;

      IF ing_name = '' THEN
        ing_name := left(cleaned, 120);
      END IF;

      INSERT INTO public.ingredients (name, default_unit)
      VALUES (lower(ing_name), unit_text)
      ON CONFLICT (name) DO UPDATE
        SET default_unit = COALESCE(public.ingredients.default_unit, EXCLUDED.default_unit)
      RETURNING id INTO v_ingredient_id;

      INSERT INTO public.recipe_ingredients (
        recipe_id, ingredient_id, quantity, unit, notes, is_included_in_kit, sort_order
      )
      VALUES (
        rec.id, v_ingredient_id, qty_num, unit_text, note_text, true, idx
      );
    END LOOP;
  END LOOP;
END $$;

-- 5. Confirm public RLS & explicit Data API SELECT grants on recipes_db, recipe_ingredients, ingredients
GRANT SELECT ON public.recipes_db, public.recipe_ingredients, public.ingredients TO anon, authenticated;

DROP POLICY IF EXISTS "recipes_db_public_read_approved" ON public.recipes_db;
CREATE POLICY "recipes_db_public_read_approved"
  ON public.recipes_db FOR SELECT
  TO anon, authenticated
  USING (
    status = 'approved'
    OR (select auth.uid()) = user_id
    OR public.is_admin()
  );
