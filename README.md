# Enaknyo — Enterprise Multi-Vendor Meal-Kit Marketplace

**Enaknyo** (*Resep & Meal-Kit Kuliner Nusantara*) adalah platform web e-commerce meal-kit multi-vendor berbasis resep kuliner tradisional Indonesia. Pelanggan dapat menemukan resep terkurasi, membeli paket bahan segar atau setengah matang dari berbagai toko mitra di seluruh Indonesia dalam satu keranjang, melakukan checkout dengan perhitungan ongkir domestik per toko, membayar melalui simulator pembayaran, serta melacak pengiriman.

---

## 1. Arsitektur & Teknologi

- **Frontend & Full-Stack Framework**: Next.js `16.2.9` (App Router, Server Components, Server Actions, `proxy.ts`)
- **Bahasa & UI**: React `19.2.4`, TypeScript `^5`, Tailwind CSS v4, `next-themes` (Light / Dark / System), `lucide-react`
- **Validasi & Keamanan**: `zod` pada setiap Server Action, role-based guards (`customer`, `shop_owner`, `admin`), Supabase Row-Level Security (RLS), in-memory rate limiting, state machine transitions, serta `audit_logs` untuk aksi sensitif & transaksi.
- **Database, Auth & Storage**: Supabase PostgreSQL (`@supabase/supabase-js`, `@supabase/ssr`), Supabase Auth, Supabase Storage (`shop-documents`, `shop-assets`, `product-images`), serta PostgreSQL transactional RPC (`confirm_mock_payment`, `expire_unpaid_orders`) dan BI Views (`WITH (security_invoker = true)`).
- **Dokumentasi Arsitektur**: Lihat direktori `/docs`:
  - [ERD.md](docs/ERD.md)
  - [ARCHITECTURE.md](docs/ARCHITECTURE.md)
  - [STATE_MACHINES.md](docs/STATE_MACHINES.md)
  - [USE_CASES.md](docs/USE_CASES.md)

---

## 2. Variabel Lingkungan (`.env.local`)

Salin `.env.example` menjadi `.env.local` lalu isi nilai sesuai proyek Supabase Anda:

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

- **`NEXT_PUBLIC_SITE_URL`**: Digunakan sebagai URL dasar untuk tautan konfirmasi email (`emailRedirectTo` ke `/auth/callback`) dan redirect autentikasi.
  - **Lokal**: `http://localhost:3000`
  - **Deploy / Demo (mis. Vercel)**: ganti dengan domain publik aplikasi Anda, misalnya `https://enaknyo.vercel.app` (tanpa trailing slash). Jika tidak diisi, aplikasi otomatis memakai `window.location.origin` (klien) atau header `x-forwarded-host` / `host` (server).
  - **Supabase Dashboard (`Authentication -> URL Configuration`)**: Pastikan **Site URL** diset ke domain deploy utama dan tambahkan `https://<domain-anda>/auth/callback` serta `http://localhost:3000/auth/callback` ke **Redirect URLs**.

> **Catatan Keamanan**: `SUPABASE_SERVICE_ROLE_KEY` hanya digunakan di server (`utils/supabase/admin.ts`) dan tidak pernah dikirim ke browser.

---

## 3. Setup Database & Migrasi SQL

Jalankan file migrasi secara berurutan di Supabase SQL Editor (atau via Supabase CLI):

1. `supabase/migrations/0001_phase1_foundation.sql` — Ekstensi `profiles.role`, tabel `shops`, `shop_documents`, `ingredients`, `recipe_ingredients`, `audit_logs`, `notifications`, RLS, trigger audit, dan bucket storage.
2. `supabase/migrations/0002_phase1_migrate_ingredients.sql` — Migrasi teks `recipes_db.ingredients[]` ke tabel relasional `ingredients` & `recipe_ingredients`.
3. `supabase/migrations/0003_phase2_products_shops.sql` — Tabel `products`, `product_images`, `shipping_settings`, `shop_payment_settings`, RPC `get_shop_accepted_methods`, RLS, dan bucket `product-images`.
4. `supabase/migrations/0004_phase3_cart_orders_payment.sql` — Tabel `carts`, `cart_items`, `addresses`, `orders`, `shop_orders`, `order_items`, `payments`, `shipments`, `shipment_events`, RPC `confirm_mock_payment` (idempoten) dan `expire_unpaid_orders`, serta RLS.
5. `supabase/migrations/0005_phase5_analytics_views.sql` — Tabel `shop_reviews`, indeks performa, dan view analitik (`WITH (security_invoker = true)`).
6. `supabase/migrations/0006_phase4_fulfillment_payouts_reviews.sql` — Tabel `platform_settings`, `refunds`, `payouts`, `payout_ledger`, ekstensi ulasan pembeli terverifikasi (`v_product_average_rating`, `v_shop_average_rating`, `v_recipe_average_rating`), RPC `settle_shop_order`, `cancel_paid_shop_order`, `auto_complete_delivered_orders`, `request_shop_payout`, serta RLS.
7. `supabase/migrations/0007_fix_recipes_approval_and_seed.sql` — Memasukkan 17 resep awal ke `recipes_db`, menyetujui resep legacy (`user_id IS NULL` atau sebelum migrasi marketplace), menegakkan `NOT NULL`/`UNIQUE`, dan mengisi ulang `recipe_ingredients`.
8. `supabase/migrations/0008_audit_hardening_triggers.sql` — Trigger `BEFORE UPDATE` untuk melindungi kolom finansial `orders` dan `shop_orders` agar tidak diubah langsung oleh klien non-admin.
9. `supabase/migrations/0009_fix_rls_and_shop_lifecycle.sql` — Memutus infinite recursion RLS (`orders`/`shop_orders`/child tables) dengan fungsi helper `SECURITY DEFINER STABLE`, menambah status `closed` & kolom siklus hidup toko (`suspension_reason`, `closed_reason`, `approved_at`, `approved_by`, `suspended_at`, `closed_at`), trigger audit `profiles.role` & sinkronisasi user baru (`auth.users`), RPC transaksional (`transition_shop_status`, `delete_shop_permanently`, `admin_force_deactivate_product`, `get_shop_closure_eligibility`), aturan anti-pembelian produk toko sendiri, dan kebijakan hapus storage dokumen toko.
10. `supabase/migrations/0010_repair_shop_lifecycle_data.sql` — Skrip perbaikan idempoten data live: memindahkan alasan penangguhan lama ke `suspension_reason`, menyinkronkan `profiles.role` dengan status toko, serta membuat `shipping_settings` & `shop_payment_settings` default untuk toko `approved`/`suspended` yang belum memilikinya.
11. `supabase/seed.sql` — Data awal 11 toko mitra di berbagai provinsi Indonesia (`is_seed = true`) beserta resep dan produk meal-kit.
12. `supabase/seed_repair.sql` — Memastikan setiap resep `approved` memiliki minimal 1–3 penawaran kit di toko seed (maks. 6 resep per toko seed) dan setiap toko seed memiliki 3–6 produk aktif.

---

## 4. Akun Seed (Demo)

Setelah menjalankan `supabase/seed.sql`, tersedia 11 akun pemilik toko demo dengan kata sandi **`EnaknyoSeed123!`**:

| Email | Nama Toko | Kota / Provinsi |
| :--- | :--- | :--- |
| `toko.jakarta@enaknyo.local` | Dapur Betawi Harmoni | Jakarta Selatan, DKI Jakarta |
| `toko.bandung@enaknyo.local` | Saung Sunda Parahyangan | Kota Bandung, Jawa Barat |
| `toko.jogja@enaknyo.local` | Pawon Mataram Jogja | Kota Yogyakarta, DI Yogyakarta |
| `toko.surabaya@enaknyo.local` | Warung Rempah Suroboyo | Kota Surabaya, Jawa Timur |
| `toko.padang@enaknyo.local` | Ranah Minang Asli | Kota Padang, Sumatera Barat |
| `toko.medan@enaknyo.local` | Deli Kuliner Nusantara | Kota Medan, Sumatera Utara |
| `toko.bali@enaknyo.local` | Bumbu Dewata Ubud | Kab. Gianyar, Bali |
| `toko.balikpapan@enaknyo.local` | Borneo Rasa Segar | Kota Balikpapan, Kalimantan Timur |
| `toko.makassar@enaknyo.local` | Dapur Anging Mammiri | Kota Makassar, Sulawesi Selatan |
| `toko.manado@enaknyo.local` | Minahasa Spice Kitchen | Kota Manado, Sulawesi Utara |
| `toko.jayapura@enaknyo.local` | Cenderawasih Fresh Kit | Kota Jayapura, Papua |

---

## 5. Perintah NPM

```bash
npm install
npm run dev      # Menjalankan server pengembangan
npm run lint     # Menjalankan ESLint
npm run test     # Menjalankan unit test (state machine, shipping, payment idempotency)
npm run build    # Build produksi Next.js
```

---

## 6. Skenario Demo Enterprise

1. **Onboarding Toko**: Daftar akun di `/register` (centang *Daftar sebagai Toko*) atau buka `/shop/register`, isi profil & unggah dokumen verifikasi.
2. **Verifikasi Admin**: Masuk sebagai `admin`, buka `/admin` tab **Verifikasi Toko**, tinjau dokumen, lalu klik **Setujui Toko**. Pemilik toko otomatis berubah menjadi `shop_owner` dan mendapat notifikasi di lonceng Navbar.
3. **Katalog Produk Toko**: Masuk sebagai pemilik toko, buka `/shop/dashboard/products`, pilih resep, atur varian porsi (2/4/6), stok, dan tandai bahan yang tidak disertakan.
4. **Belanja Multi-Toko & Checkout**: Masuk sebagai `customer`, buka `/?tab=kit` atau `/shops`, tambahkan kit dari 2 toko berbeda ke `/cart`, lalu lanjut ke `/checkout` (pilih alamat, kurir per toko, serta metode pembayaran irisan).
5. **Simulasi Pembayaran Idempoten**: Pada `/payment/[orderId]`, klik **Bayar Sekarang** (stok berkurang atomik, keranjang dibersihkan, `audit_logs` tercatat).
6. **Pemenuhan, Simulasi Kurir & Pengembalian Dana**: Di `/shop/dashboard/orders`, toko dapat memfilter tab status, klik *Terima* (`confirmed`) -> *Tandai Dikemas* (`packed`) -> input nomor resi & kurir (`shipped`) -> klik **Simulasi Kurir** (`picked_up -> in_transit -> out_for_delivery -> delivered`), atau *Tolak/Batalkan* pesanan berbayar untuk memicu mock refund dan pengembalian stok otomatis.
7. **Konfirmasi Pembeli, Settlement & Ulasan Terverifikasi**: Pembeli klik **Pesanan Diterima** di `/orders/[id]` (atau toko memicu demo auto-complete), mencatat entri `payout_ledger` (bruto, komisi, bersih), lalu pembeli dapat memberi rating 1–5 dan ulasan per item produk & toko.
8. **Pencairan Dana & Panel Admin Lengkap**: Toko mengajukan payout di `/shop/dashboard/earnings`; admin mengelola tab **Verifikasi Toko**, **Toko** (direktori, filter, KPI, detail `/admin/shops/[id]`), **Pesanan**, **Payout**, **Komisi**, **Pengguna**, **Audit Log**, serta analitik di `/admin/analytics`.
9. **Penutupan & Pengajuan Ulang Toko**: Pemilik toko dapat menutup toko (tervalidasi nol pesanan terbuka/saldo/payout) atau menghapus toko permanen (nol riwayat) di `/shop/dashboard/settings`, melihat status di `/shop/status` (navigasi otomatis kembali ke `Buka Toko`), lalu mengajukan ulang kapan saja.
