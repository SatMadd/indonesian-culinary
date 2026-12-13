# Enaknyo Enterprise Transformation — Progression Note

> **ALL PHASES COMPLETE & AUDITED (Phases 1, 2, 3, 4, and 5).**
> Note: The target Supabase instance (`cjfpqikdjejtklihaeen.supabase.co`) is unreachable from this offline environment, so SQL migrations `0001`–`0006` and `supabase/seed.sql` are ready to be executed in the Supabase SQL Editor or via Supabase CLI.

---

## Status Overview

- **Completed Phases**: Phase 1 (Foundation), Phase 2 (Products & Shop Dashboard), Phase 3 (Cart, Checkout & Mock Payment), Phase 4 (Fulfillment, Payouts, Admin & Reviews), Phase 5 (Business Intelligence & Hardening)
- **Table Decision**: Kept `recipes_db` per user instruction.

---

## Phase Checklist

### Phase 1: Foundation
- [x] `supabase/migrations/0001_phase1_foundation.sql` & `0002_phase1_migrate_ingredients.sql`
- [x] Shop onboarding (`/shop/register`, `/register` toggle) & Admin "Verifikasi Toko" tab
- [x] Notification bell + role-based navigation in `Navbar` & `Sidebar`
- [x] Removed `localStorage` / `FALLBACK_RECIPES` demo modes

### Phase 2: Products & Shop Dashboard
- [x] `supabase/migrations/0003_phase2_products_shops.sql`
- [x] `/shop/dashboard` (overview, products, recipes, settings, payment, shipping)
- [x] Public `/shops`, `/shops/[slug]`, `/products/[slug]`, homepage "Beli Kit" tab & recipe "Dijual oleh"
- [x] `supabase/seed.sql` (11 Indonesian seed shops with `is_seed = true`)

### Phase 3: Cart, Checkout & Mock Payment
- [x] `supabase/migrations/0004_phase3_cart_orders_payment.sql` (`confirm_mock_payment` RPC, `expire_unpaid_orders`, hardened RLS)
- [x] `/cart`, `/checkout`, `/payment/[orderId]` ("Mode Simulasi"), `/orders`, `/orders/[id]`

### Phase 4: Fulfillment, Payouts, Admin & Reviews
- [x] `supabase/migrations/0006_phase4_fulfillment_payouts_reviews.sql` (`platform_settings`, `refunds`, `payouts`, `payout_ledger`, verified `shop_reviews`, rating views, RPCs `settle_shop_order`, `cancel_paid_shop_order`, `auto_complete_delivered_orders`, `request_shop_payout`)
- [x] `/shop/dashboard/orders` (status tabs, Terima/Tolak with mock refund & stock restore, Tandai Dikemas, Resi + Courier, Simulasi Kurir steps, Demo Auto-Complete)
- [x] `/shop/dashboard/earnings` (available balance, pending payout, paid total, payout ledger, request mock payout)
- [x] `/admin` extended with tabs: Verifikasi Toko, Moderasi Resep, Usulan Edit, Pesanan, Payout, Komisi (default + per-shop), Pengguna (role + suspend), Audit Log viewer
- [x] Verified buyer reviews (1-5 product & shop rating, 1 per `order_item`) + live average ratings on ProductCard, ProductDetail, RecipeDetail, and Shop pages

### Phase 5: Business Intelligence & Hardening
- [x] `supabase/migrations/0005_phase5_analytics_views.sql` (`security_invoker = true`)
- [x] `/admin/analytics` & `/shop/dashboard/analytics` (SVG charts, date filter, CSV export)
- [x] Hardening: Zod validation, rate limiting, error/loading boundaries, `tests/marketplace.test.ts`, `/docs` Mermaid diagrams, `README.md`

---

## End-to-End Manual Test Checklist (Full Enterprise Flow)

1. **Apply Migrations & Seed**: Run `0001` through `0006` in `supabase/migrations/` and `supabase/seed.sql` in Supabase.
2. **Shop Onboarding**: Register an account at `/register` with *"Daftar sebagai Toko"* checked -> complete `/shop/register` with NIB/P-IRT/Halal upload -> verify shop appears in `/admin` **Verifikasi Toko**.
3. **Admin Approval**: Sign in as `admin` -> approve shop in `/admin` -> verify owner's `profiles.role` updates to `shop_owner`, owner receives notification bell alert, and `audit_logs` records `shop.approved`.
4. **Product Listing**: Sign in as `shop_owner` -> configure bank & shipping in `/shop/dashboard/payment` and `/shop/dashboard/shipping` -> create a meal-kit product in `/shop/dashboard/products` (choose approved recipe, set 2/4/6 variants, stock, excluded ingredients).
5. **Multi-Shop Order & Idempotent Mock Payment**: Sign in as `customer` -> add kits from 2 shops to `/cart` -> proceed to `/checkout` -> select address, per-shop courier (test same-city Instant/COD rules), and intersected payment method -> complete `/payment/[orderId]` (double-click *Bayar Sekarang* to confirm idempotency & single stock deduction).
6. **Fulfillment & Refund**:
   - In `/shop/dashboard/orders`: test *Terima Pesanan* -> *Tandai Dikemas* -> input resi + courier -> *Kirim* -> click *Simulasi Kurir* (`picked_up` -> `in_transit` -> `out_for_delivery` -> `delivered`).
   - Also test *Tolak / Batalkan* on a separate paid order and verify `refunds` row creation + stock restoration.
7. **Customer Completion, Settlement & Reviews**:
   - On `/orders/[id]`, click *Pesanan Diterima* (`delivered -> completed`) -> verify `payout_ledger` entry created with `gross`, `commission_amount`, and `net_amount`.
   - Submit a verified buyer rating & review (`1–5`) on the completed order item -> verify updated average ratings appear on `ProductCard`, `/products/[slug]`, `/recipes/[slug]`, `/shops`, and `/shops/[slug]`.
8. **Payout & Admin Controls**:
   - On `/shop/dashboard/earnings`, verify available balance and click *Ajukan Pencairan*.
   - On `/admin`: approve/mark paid in **Payout** tab (verify `payout_ledger.status = 'paid'`), adjust default/per-shop rate in **Komisi**, verify order in **Pesanan**, test role/suspend in **Pengguna**, and inspect all entries in **Audit Log**.
9. **BI Analytics**: Verify KPIs, charts, date filters, and CSV export on `/shop/dashboard/analytics` and `/admin/analytics`.
