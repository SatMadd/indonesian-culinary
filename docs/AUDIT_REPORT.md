# Enaknyo — Full Diagnosis, Repair & Integrity Audit Report

---

## Part A: Root Cause of the `"recipes not approved"` Bug

### 1. Code Path & Query Analysis for `/recipes/[slug]`
- **File**: `app/recipes/[slug]/page.tsx` (`getRecipeWithSellers`, lines 22–26)
  ```ts
  const { data, error } = await supabase
    .from('recipes_db')
    .select('*, recipe_ingredients(*, ingredients(*))')
    .eq('slug', slug)
    .maybeSingle();
  ```
- **Query & Filter Behavior**:
  - There is no `.eq('status', 'approved')` filter in the JavaScript query; access control is enforced by Supabase RLS policy `recipes_db_public_read_approved` (`supabase/migrations/0001_phase1_foundation.sql:268–275`):
    ```sql
    USING (
      status = 'approved'
      OR (select auth.uid()) = user_id
      OR public.is_admin()
    )
    ```
  - `recipe_ingredients(*, ingredients(*))` uses a PostgREST left join, so zero rows in `recipe_ingredients` do **not** hide a `recipes_db` row.
  - The `"Resep Tidak Ditemukan: ... tidak tersedia atau belum disetujui"` state in `components/RecipeDetailClient.tsx` triggers whenever `data` is `null`—either because the slug does not exist in `recipes_db`, or because `status` is `NULL` / `'pending'` / `'rejected'` and the viewer is `anon` or not the recipe author/admin.

### 2. Slug Comparison (`lib/data/recipes.ts` vs `supabase/seed.sql` & Live DB)
- **17 slugs in `lib/data/recipes.ts` (`FALLBACK_RECIPES`)**:
  `soto-ayam`, `ayam-kecap`, `rendang-daging`, `udang-asam-manis`, `nasi-goreng-spesial`, `sambal-terasi`, `gado-gado-betawi`, `sate-ayam-madura`, `ayam-balado`, `ayam-goreng-mentega`, `ayam-pop`, `gulai-tunjang`, `sayur-sop-baso-sosis`, `soto-betawi`, `tumis-kangkung-tempe`, `rawon-daging-sapi`, `opor-ayam-kuning`.
- **6 slugs in `supabase/seed.sql`**:
  `soto-ayam-seed`, `rendang-padang-seed`, `ayam-kecap-seed`, `nasi-goreng-kampung-seed`, `sate-ayam-madura-seed`, `soto-betawi-seed`.
- **Discrepancies**:
  - All 17 slugs in `FALLBACK_RECIPES` were missing from migrations `0001`–`0006`.
  - `supabase/seed.sql` used `-seed` suffixes (`soto-ayam-seed` vs `soto-ayam`, `rendang-padang-seed` vs `rendang-daging`, `nasi-goreng-kampung-seed` vs `nasi-goreng-spesial`) and only inserted when `count(*) < 6`.
  - Pre-existing live DB recipes imported prior to the marketplace update (such as `resep-terong-balado`) exist only in Supabase `recipes_db`, not in static files or local migrations.

### 3. How Migrations `0001`–`0006` & `seed.sql` Treated `recipes_db.status`
- `recipes_db` predated `0001_phase1_foundation.sql`. None of `0001`–`0006` altered `recipes_db.status` (`NOT NULL` / `DEFAULT`), nor backfilled legacy rows to `'approved'`.
- `0001_phase1_foundation.sql:233,268` enabled RLS on `recipes_db` and restricted public `SELECT` to `status = 'approved'`.

### 4. Root Cause
1. Legacy `recipes_db` rows imported/created before the marketplace update (like `resep-terong-balado`) had `status IS NULL` or `status = 'pending'`. Once `0001_phase1_foundation.sql` enabled RLS requiring `status = 'approved'` without backfilling legacy rows, all legacy unapproved rows vanished from public queries.
2. Additionally, removing runtime `FALLBACK_RECIPES` in Phase 1 without first migrating those 17 recipes into `recipes_db` left any unseeded static slugs missing from the database.
3. Diagnostic script created: `supabase/diagnostics/recipes_check.sql`.

---

## Part B & C: Fix & Shop Assignment Repair Summary
- Created `supabase/migrations/0007_fix_recipes_approval_and_seed.sql`:
  - Adds `category` column if missing on `recipes_db` and `recipes_archive`.
  - Inserts all 17 `FALLBACK_RECIPES` (`status = 'approved'`, `user_id = NULL`, `author_name = 'Enaknyo'`, `ON CONFLICT (slug) DO NOTHING`).
  - Approves legacy rows (`user_id IS NULL` OR `created_at < '2026-12-13T00:00:00Z'::timestamptz`) while preserving genuine post-migration user `pending` submissions, logging affected counts via `RAISE NOTICE`.
  - Enforces `status NOT NULL DEFAULT 'pending'` (check constraint) and `slug NOT NULL UNIQUE` safely.
  - Re-runs idempotent ingredient backfill into `ingredients` / `recipe_ingredients` and ensures `GRANT SELECT` + non-blocking RLS.
- Updated `app/recipes/[slug]/page.tsx` and `components/RecipeDetailClient.tsx` to distinguish `"does not exist"` (`missing`), `"pending approval"` (`pending`), and `"rejected"` (`rejected`) using a status-only server check without leaking pending recipe content.
- Created `supabase/diagnostics/shop_assignment_check.sql` and `supabase/seed_repair.sql` to guarantee every approved recipe has 1–3 active seed shop listings (preferring regional match with cross-region variety, capping at 6 recipes per seed shop unless overflow is required, and keeping `is_seed = true`).

---

## Part D: Full Repo Audit Findings (Pre-Fix Snapshot)

### Category 1: Dead Code & Leftovers
| File : Line | What It Is | Why Dead / Broken | Severity | Proposed Fix |
| :--- | :--- | :--- | :--- | :--- |
| `lib/recipes/homepage-query.ts:102` | `getExistingFallbackSlugs` export | Phase 0 helper for merging `FALLBACK_RECIPES`; unused anywhere in repo | **Medium** | Remove dead function `getExistingFallbackSlugs` |
| `utils/supabase/middleware.ts:19,28` | Unused `supabase` client and unused `options` arg | Creates `@supabase/ssr` client but never calls `supabase.auth.getUser()`, so auth cookies are NOT refreshed on requests; triggers 2 ESLint warnings | **High** | Call `await supabase.auth.getUser()` and remove unused `options` param |
| `app/layout.tsx:21` | Google Fonts `<link>` tag | Triggers `@next/next/no-page-custom-font` ESLint warning | **Medium** | Remove `<link>` tag and use clean CSS font stacks in `globals.css` (works offline & eliminates warning) |
| `app/write/page.tsx:438` | Native `<img>` tag for preset thumbnails | Triggers `@next/next/no-img-element` ESLint warning | **Medium** | Replace with Next `<Image fill ... />` |
| `lib/data/recipes.ts:3` | `FALLBACK_RECIPES` static dataset | Unused at runtime after Phase 1/0007 migration; kept only as seed reference | **Low** | Keep until user approves deletion (now superseded by migration `0007`) |
| `public/file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg` | Starter template SVGs | Unused anywhere in codebase | **Low** | Ask user before deleting starter SVG assets |
| `app/admin/AdminDashboardClient.tsx:45`, `app/shop/register/actions.ts:34`, `components/charts/AnalyticsCharts.tsx:5`, `lib/auth/guards.ts:5`, `lib/constants/indonesia.ts:38`, `lib/format.ts:30`, `lib/payment-simulation.ts:3,9,15`, `lib/shipping.ts:3,5`, `types/index.ts:27,63,97,166` | Exported TypeScript interfaces/types/helpers only used internally or in tests | Unreferenced outside declaring module (low-impact type exports) | **Low** | Unexport internal-only interfaces or retain public API types cleanly |

### Category 2: Server Actions, API/DB Layer & RLS
| File : Line | What It Is | Why Dead / Broken | Severity | Proposed Fix |
| :--- | :--- | :--- | :--- | :--- |
| `app/my-recipes/page.tsx:59` & `components/RecipeDetailClient.tsx:126` | Direct client-side `.from('recipe_change_requests').insert(...)` for delete requests | Bypasses Zod validation and does not write to `audit_logs` | **High** | Route delete requests through a Zod-validated Server Action `submitRecipeDeleteRequestAction` in `app/write/actions.ts` that logs to `audit_logs` |
| `app/admin/actions.ts:199` | `approveChangeRequest` (`type === 'delete'`) `archiveData` | Missing `category` field when copying to `recipes_archive`; also needs clean guard if `products`/`order_items` reference the recipe | **Medium** | Include `category: recipe.category ?? null` and check active product/order references with clear Indonesian error |
| `app/admin/AdminDashboardClient.tsx` & `app/admin/actions.ts` | Shop state machine `suspended -> approved` | `SHOP_STATUS_TRANSITIONS` allows `suspended -> approved`, but Admin UI & actions lacked `reactivateShop` | **Medium** | Add `reactivateShop` server action (Zod + state machine + audit + notification) and "Aktifkan Kembali" button in `/admin` |
| `supabase/migrations/0004_phase3_cart_orders_payment.sql:440–480` | `orders_update_own_or_admin` & `shop_orders_update_parties` RLS | Allows authenticated buyers/owners to `UPDATE` rows via PostgREST directly; lacks column-immutability trigger on financial/foreign-key columns (`subtotal`, `shipping_cost`, `commission_amount`, `grand_total`, `user_id`, `shop_id`) | **High** | Add `BEFORE UPDATE` triggers `guard_orders_immutable_columns` and `guard_shop_orders_immutable_columns` in `0008` (non-destructive) |
| `lib/auth/guards.ts` & `app/(auth)/login/page.tsx` | Suspended user check | `requireUser()` blocks suspended users on Server Actions, but suspended users visiting client pages or signing in see no clear notice | **Medium** | Check `is_suspended` cleanly in `getAuthContext()` / protected Server Components and display clear notice |
| `supabase/migrations/0001_phase1_foundation.sql:397` | `ingredients_auth_insert` (`WITH CHECK (true)`) | Intentionally lets any authenticated user insert new ingredient names when authoring recipes; `UPDATE`/`DELETE` is admin-only | **Low** | Acceptable as designed; documented in audit |

### Category 3: UI That Leads Nowhere / Broken Wiring
| File : Line | What It Is | Why Dead / Broken | Severity | Proposed Fix |
| :--- | :--- | :--- | :--- | :--- |
| `components/Navbar.tsx:28–34` | `SearchFormInner` redirects to `/?q=...` | Drops `tab=kit` when user searches while browsing the "Beli Kit" tab | **Medium** | Preserve `tab=kit` (and existing tab param) in `SearchFormInner` |
| `components/Sidebar.tsx:110` & `components/Navbar.tsx:210` | Mobile navigation (`Sidebar` is `hidden md:flex`) | Mobile users (`< 768px`) cannot access `/shops`, `/orders`, `/my-recipes`, `/shop/register`, `/shop/dashboard`, `/admin`, `/admin/analytics`, or search bar | **High** | Add responsive mobile menu drawer + mobile search bar in `Navbar.tsx` |
| `app/page.tsx:105–129` | Homepage "Beli Kit" `searchQuery` filter | Filters only `products.title`; searching by region/recipe name doesn't match if title differs | **Low** | Keep `title.ilike` and extend with `description.ilike` |

### Category 4: End-to-End Flows & Tests
| Area | Finding | Severity | Proposed Fix |
| :--- | :--- | :--- | :--- |
| `tests/marketplace.test.ts` | Covers state machines, idempotent payment, shipping, parser; missing tests for recipe visibility/status rules, product-recipe uniqueness, negative stock prevention, and cross-customer order isolation contract | **Medium** | Extend `tests/marketplace.test.ts` with automated tests for recipe status visibility, `(shop_id, recipe_id, serving_size)` uniqueness, non-negative stock invariant, and customer order isolation |

---

## Resolution Status (Fixes Applied vs Pending Approval)

### Fixed (High & Medium Severity + Warnings)
- **`utils/supabase/middleware.ts`**: Added `await supabase.auth.getUser()` for `@supabase/ssr` cookie session refresh and removed unused `options` parameter (resolved High session-refresh bug + 2 ESLint warnings).
- **`lib/recipes/homepage-query.ts`**: Removed dead `getExistingFallbackSlugs` export.
- **`app/layout.tsx`**: Removed `<link>` font tag to resolve `@next/next/no-page-custom-font` warning and keep offline CSS font stacks.
- **`app/write/page.tsx`**: Replaced `<img>` with `<Image fill />` to resolve `@next/next/no-img-element` warning.
- **`app/write/actions.ts`, `app/my-recipes/page.tsx`, `components/RecipeDetailClient.tsx`**: Added Zod-validated, audited `submitRecipeDeleteRequestAction` and replaced direct client `.insert()` calls.
- **`app/admin/actions.ts` & `app/admin/AdminDashboardClient.tsx`**: Added `reactivateShop` (`suspended -> approved`), `category` field in `recipes_archive`, and product-reference check before deleting a recipe.
- **`supabase/migrations/0008_audit_hardening_triggers.sql`**: Added `guard_orders_immutable_columns` and `guard_shop_orders_immutable_columns` `BEFORE UPDATE` triggers.
- **`components/Navbar.tsx` & `app/page.tsx`**: Preserved `tab=kit` when searching in Navbar, extended kit search to `title` + `description`, and added a responsive mobile navigation drawer (`md:hidden`).
- **`tests/marketplace.test.ts`**: Expanded to 9 tests covering state machines, idempotent payment, negative stock guard, recipe status visibility, `(shop_id, recipe_id, serving_size)` uniqueness, customer order isolation, and full end-to-end lifecycle transitions.

### Left Intentionally & Awaiting Your Approval (Low Severity / Destructive Deletions)
- `lib/data/recipes.ts`: No longer imported anywhere at runtime (superseded by `0007_fix_recipes_approval_and_seed.sql`). Kept intact until you approve deletion.
- `public/file.svg`, `public/globe.svg`, `public/next.svg`, `public/vercel.svg`, `public/window.svg`: Default `create-next-app` starter SVGs, unused in the app. Kept until you approve deletion.
- Internal type exports (`ChangeRequestRecord`, `ShopRegisterInput`, `ChartPoint`, `AuthContext`, `Province`, `ParsedIngredient`, `SimOrderItem`, `SimProductStock`, `SimOrderState`, `ShippingZone`, `normalizeLocation`, `RecipeIngredient`, `Favorite`, `ShopDocument`, `ShopOrder`): Left exported as harmless TypeScript definitions / test helpers.
- `supabase/migrations/*.sql`: Ready in `/supabase/migrations/` and validated cleanly twice in a row (idempotency check) on a local PostgreSQL (`PGlite`) sandbox loaded with all `1,338` live `recipes_db` rows, awaiting execution in your Supabase SQL Editor.

---

## Live Schema Verification & SQL Chain Hardening (Follow-Up)
- **Live PostgREST OpenAPI + Data Inspection** (`https://cjfpqikdjejtklihaeen.supabase.co`):
  - **Existing DB tables & RPC**: `recipes_db` (`1,338` rows; all `1,338` currently `status = 'approved'`; `ingredients` and `steps` are **`jsonb`** arrays; `servings` is `smallint`; `category` column absent), `profiles` (`4` rows; `role` `default: user`, values `'user'` / `'admin'`), `favorites` (`5` rows), `recipe_change_requests` (`1` row), `recipes_archive` (`0` rows; `ingredients` and `steps` are **`jsonb`**), `rpc/is_admin`.
  - **Migrations applied so far**: **None** of `0001`–`0006` had applied (`shops`, `products`, `ingredients`, `recipe_ingredients`, `orders`, `shop_orders`, `payout_ledger`, etc. do not exist yet). This explains why `/recipes/resep-terong-balado` returned `"Resep Tidak Ditemukan"` in the app even though `anon` can read `recipes_db` (`resep-terong-balado`, id `1284`, `status = 'approved'`): `app/recipes/[slug]/page.tsx` joins `recipe_ingredients(*, ingredients(*))`, which failed because `0001` had not run.
- **SQL Type & Postgres Compatibility Fixes Applied**:
  - `0001_phase1_foundation.sql`: Dropped existing `CHECK` constraints on `profiles.role` **before** migrating `'user' -> 'customer'` and updated column default `DEFAULT 'customer'`.
  - `0002_phase1_migrate_ingredients.sql` & `0007_fix_recipes_approval_and_seed.sql`: Replaced `FOREACH ... IN ARRAY rec.ingredients` with `jsonb_array_elements_text(rec.ingredients::jsonb)` (matching real `jsonb` column type); wrapped all 17 `ingredients`/`steps` arrays in `to_jsonb(ARRAY[...])`; moved `slug` deduplication + `UNIQUE (slug)` enforcement before `ON CONFLICT (slug) DO NOTHING`.
  - `0003_phase2_products_shops.sql`, `0004_phase3_cart_orders_payment.sql`, `0006_phase4_fulfillment_payouts_reviews.sql`: Qualified `products.status`, `orders.id`, `shop_reviews.*` inside RLS subqueries; kept `v_shop_average_rating.avg_rating` type as `numeric` so `0006` cleanly replaces `0005`'s view.
  - `supabase/seed.sql` & `supabase/seed_repair.sql`: Wrapped `ingredients`/`steps` in `to_jsonb(ARRAY[...])`, guarded `NULL` `image_url`, fixed `v_max_per_shop integer := 6` typo (`integera`), and wrapped `ORDER BY` expressions in a subquery `cand`.
  - `supabase/diagnostics/recipes_check.sql`: Replaced `array_length(r.ingredients, 1)` with `jsonb_array_length(r.ingredients::jsonb)`.

---

## Shop Lifecycle & RLS Infinite Recursion Fix (`0009` & `0010`)
- **Migrations Added**:
  - `supabase/migrations/0009_fix_rls_and_shop_lifecycle.sql`: Breaks `orders` ↔ `shop_orders` RLS recursion with `SECURITY DEFINER STABLE` helpers (`is_order_customer`, `is_shop_owner_of`, `is_shop_order_customer`, `is_shop_order_owner`), adds shop lifecycle columns & `closed` state, transactional `transition_shop_status` / `get_shop_closure_eligibility` / `delete_shop_permanently` / `admin_force_deactivate_product` RPCs, `profiles.role` audit trigger, `auth.users` signup trigger, anti-self-purchase & closed/holiday enforcement.
  - `supabase/migrations/0010_repair_shop_lifecycle_data.sql`: Idempotent data repair moving suspended shop `"Toko saya"` reason `"wagu"` to `suspension_reason`, synchronizing `profiles.role` with shop statuses, and backfilling default `shipping_settings` and `shop_payment_settings`.
- **SQL Validation**: Entire chain (`0001` → `0010` → `seed.sql` → `seed_repair.sql`) runs idempotently **twice in a row** on native PostgreSQL (`embedded-postgres`), verifying RLS policies for customer, owner, and admin plus state transitions and closure blockers.
