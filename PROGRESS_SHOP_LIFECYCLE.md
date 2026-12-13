# Shop Lifecycle & Marketplace Fix — Progression Note

Created: 2026-12-14  
Purpose: Persistent checkpoint for multi-agent continuation in case of token/context exhaustion.

---

## Phase Status Overview

- [x] **Phase 0: Diagnose and Unblock** (Read-only live DB audit & native PG RLS reproduction completed; findings reported to user)
  - Root cause of `/checkout` RLS infinite recursion: `orders_select_own_or_shop_or_admin` ↔ `shop_orders_select` circular policy dependency affecting `orders`, `shop_orders`, `order_items`, `payments`, `shipments`, `shipment_events`, and `refunds`.
  - Root cause of `"Toko saya"` `profiles.role` staying `'customer'`: `approveShop()` used un-transactional `.upsert()` fallback without checking `{ error }`; `profiles_insert_own` RLS rejected admin `INSERT ... ON CONFLICT UPDATE`.
  - Storage bucket `shop-documents` is private (`public: false`); `file_url` stores relative path; `getShopDocumentSignedUrl` failed when `SUPABASE_SERVICE_ROLE_KEY` was unavailable and `activeShops` hid docs.
- [x] **Phase 1: One Shop State Machine & RLS Cycle Fix** (`0009` & `0010` SQL migrations, `/shop/status`, Navbar/Sidebar, dashboard guard)
- [x] **Phase 2: Documents** (Private bucket policies, signed URL action with admin fallback, inline image/PDF preview & per-doc approve/reject via `ShopDocumentViewerModal`)
- [x] **Phase 3: Shop Dashboard** (Overview checklist, full side nav, Product CRUD gating & `(shop_id, recipe_id, serving_size)` uniqueness, `/shops/[slug]` owner CTA, recipe `"Jual Resep Ini"`, self-purchase & closed/holiday enforcement)
- [x] **Phase 4: Owner Closure / Deletion** (`/shop/dashboard/settings` "Zona Berbahaya": `Tutup Toko` with open-order/unpaid-ledger/pending-payout checks + `Hapus Toko Permanen` when zero history + confirmation modal)
- [x] **Phase 5: Admin Monitoring** (`/admin` "Toko" tab with filters/search/KPIs, `/admin/shops/[id]` detail page, suspend/reactivate/force-close/commission/product-deactivate/doc-reupload actions, admin notifications)
- [x] **Phase 6: Verify** (Native Postgres 2-pass idempotency + `auth.users` trigger + RLS tests as customer/owner/admin + automated node tests + `tsc`/`lint`/`build` + delivery checklist)

---

## Key Architecture Decisions
- **SQL Migrations Only (`0009` + `0010`)**: Never modify `0001`–`0008` in place for live-applied schemas; ship idempotent `0009_fix_rls_and_shop_lifecycle.sql` and `0010_repair_shop_lifecycle_data.sql` + verify twice in a row on native PostgreSQL (`embedded-postgres`).
- **Shop Statuses**: `pending | approved | rejected | suspended | closed`.
  - Transitions: `pending -> approved | rejected`, `approved -> suspended | closed`, `suspended -> approved | closed`, `rejected -> pending`, `closed -> pending`.
- **Transactional RPCs**: `transition_shop_status(...)` and `delete_shop_permanently(...)` use server-side `now()`, `set_config('app.bypass_shop_guard', 'on', true)`, `sync_owner_shop_role`, `audit_logs`, and `notifications`.
- **Canonical Routes**: Keep `/shop/status` (new) alongside `/shop/register`, and `/shop/dashboard/settings` (canonical) with full sidebar navigation.
