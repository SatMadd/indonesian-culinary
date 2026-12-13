You are working on "Enaknyo", an existing Next.js 16 (App Router) + React 19 + TypeScript + Tailwind v4 + Supabase app (see PROJECT_SUMMARY.md). We are transforming it from a recipe website into an ENTERPRISE multi-vendor meal-kit marketplace for a university course (Sistem Informasi Enterprise).

CONCEPT
Shops sell raw or half-cooked ingredient kits based on recipes. Customers browse recipes and shop listings, add kits to a cart (items may come from multiple shops), pay, and track shipments. Domestic shipping (Indonesia) only. Payments are MOCK-UPS: no real gateway or API.

ROLES (profiles.role): customer, shop_owner, admin. Enforce with Supabase RLS, not only in the UI. A shop can only read/write its own rows.

KEY ARCHITECTURE DECISIONS
1. Recipe vs Product: `recipes` is shared catalog content with no owner shop. `products` is a shop's listing of a recipe (shop_id, recipe_id, price, stock, kit_type, serving_size, weight_gram, shelf_life_days, storage_info, allergens, halal_status, status). One recipe can be listed by many shops; one shop can list many recipes.
2. Recipe ingredients become relational: `ingredients` and `recipe_ingredients` (recipe_id, ingredient_id, quantity, unit, is_included_in_kit). Migrate the existing ingredients[] text arrays as best as possible, and keep the old column until migration is verified.
3. Order structure: `orders` (customer payment) -> `shop_orders` (one per shop, own status and shipment) -> `order_items`.
4. Platform holds payments. Shops configure payout bank account, accepted payment methods and shipping settings.
5. Remove the localStorage fallback/demo modes (FALLBACK_RECIPES merging, enaknyo_local_recipes, enaknyo_favorites guest mode). Supabase is the single source of truth.
6. Keep existing recipe moderation (pending/approved/rejected) and generalize it where useful.

RULES
- UI language: Indonesian (lang="id"). Currency: IDR, formatted with Intl.NumberFormat.
- Use Server Components and Server Actions by default; validate all inputs server-side (use zod).
- All schema changes go in versioned SQL files under /supabase/migrations, with RLS policies and indexes. Never edit the database ad hoc.
- Every money-related or status-changing action must write to `audit_logs` (actor, action, entity, before/after, timestamp).
- Status changes must follow a defined state machine; reject illegal transitions on the server.
- Reuse the existing design tokens, theme system and components. Keep dark mode working.
- Keep SUPABASE_SERVICE_ROLE_KEY server-side only.
- After each phase: run lint and build, fix errors, and summarize what changed, what to test manually, and any assumptions.

Do not start coding yet. First reply with an implementation plan for the phase I give you next.

PHASE 1: Foundation.

1. Database migrations:
   - Extend profiles.role to: customer | shop_owner | admin.
   - Create: shops (owner_id, name, slug, description, logo_url, banner_url, city, province, address, phone, status [pending|approved|rejected|suspended], rejection_reason, reviewed_by, reviewed_at, is_open, holiday_mode, commission_rate default 5.0, is_seed boolean), shop_documents (shop_id, type [nib|pirt|halal|other], file_url, status), ingredients, recipe_ingredients, audit_logs, notifications.
   - Write RLS: public can read approved shops and approved recipes; owners manage their own shop; admins manage everything; audit_logs readable by admin only.
   - Add an audit trigger on shops.
2. Migrate recipes: create ingredients and recipe_ingredients from existing ingredients[] data (parse quantity/unit where possible, else store the raw text as a note). Update types/index.ts.
3. Shop onboarding:
   - /register gets a "Daftar sebagai Toko" option, or a separate /shop/register page after login.
   - Form: shop name, slug (auto, unique), description, address, city, province, phone, document uploads (Supabase Storage).
   - Creates a shop with status 'pending'. Admin approves/rejects (with reason) in /admin (new "Verifikasi Toko" tab). On approval, set the owner's role to shop_owner.
   - Notify the owner (in-app notifications table + bell icon in Navbar).
4. Navigation: Navbar and Sidebar show role-based links (customer: orders, cart; shop_owner: Dashboard Toko; admin: Admin).
5. Remove the localStorage demo modes from write page, homepage query, RecipeCard, Sidebar and RecipeDetailClient. Favorites for guests should prompt login.

Deliver: migrations, updated types, UI, and a manual test checklist.

PHASE 2: Products and shop dashboard.

1. Migrations: products (see master context), product_images, shipping_settings per shop (origin city/province, enabled couriers, free_shipping_min), shop_payment_settings (accepted mock payment methods, payout_bank_name, payout_account_number, payout_account_holder). Add RLS so shop owners only access their own rows, and public can read active products of approved, open shops.
2. Shop dashboard at /shop/dashboard (guarded: role shop_owner and approved shop). Sub-pages:
   - Overview: today's orders, revenue, low-stock items.
   - Produk: list, create, edit, activate/deactivate. Creating a product = pick an existing approved recipe (searchable) + set price, stock, kit_type (raw | half_cooked), serving_size options (2/4/6 with price per variant), weight, shelf life, storage info, allergens, halal status, photos. Show the auto-generated kit contents from recipe_ingredients and let the shop mark which ingredients are NOT included.
   - Resep Saya: shops can also submit original recipes (existing moderation flow).
   - Pengaturan Toko: profile, banner/logo, opening status, holiday mode.
   - Pembayaran: accepted payment methods (Dana, ShopeePay, GoPay, OVO, QRIS, Virtual Account BCA/BNI/Mandiri, COD for same-city only) as toggles, and payout bank account.
   - Pengiriman: origin address, enabled couriers (JNE, J&T, SiCepat, Gojek/Grab Instant for same-city).
3. Public pages:
   - /shops (list with filters) and /shops/[slug] (profile + products).
   - Recipe detail page gets a section "Dijual oleh" listing shops selling this recipe, with price, rating placeholder and "Tambah ke keranjang".
   - Homepage gets a "Beli Kit" tab/filter and keeps existing recipe discovery. Add filters: shop, kit type, price range, province.
4. Seed script (/supabase/seed.sql or a script): create 10-12 fake shops with random realistic Indonesian names and cities across Java, Sumatra, Kalimantan, Sulawesi, Bali, Papua, etc. Assign existing recipes to shops so that one shop sells 3-6 recipes across different categories and some recipes are sold by 2-3 shops. Set is_seed = true on all seed data, and generate fake owner accounts documented in the README.

Deliver: migrations, pages, seed script, test checklist.

PHASE 3: Cart, checkout and MOCK payment (no real API).

1. Migrations: carts, cart_items (product_id, variant/serving_size, quantity), addresses, orders, shop_orders, order_items, payments, shipments, shipment_events. Define enums/state machines:
   - orders.payment_status: unpaid | paid | failed | expired | refunded
   - shop_orders.status: awaiting_payment | paid | confirmed | packed | shipped | delivered | completed | cancelled | refunded
   RLS: customers see only their orders; shop owners see only their shop_orders and related items.
2. Cart (/cart): persisted in DB for logged-in users. Items grouped by shop; change quantity; stock validation; remove; subtotal per shop; per-shop shipping cost; grand total. Cart badge in Navbar. Guests are redirected to login when adding to cart.
3. Buy now: on product/recipe detail, "Beli Sekarang" (direct checkout of one item) and "Tambah ke Keranjang".
4. Checkout (/checkout): select/add delivery address (province, city, postal code), choose a courier per shop, see a shipping fee computed by a simple in-app rate table (base fee + per-kg rate, by zone: same city / same island / different island). No external API. Only same-city shops can offer Gojek/Grab Instant and COD. Block checkout if any item is out of stock or the shop is closed. Payment methods shown = intersection of methods accepted by all shops in the cart.
5. Mock payment page (/payment/[orderId]):
   - Looks like a realistic payment screen for the chosen method (Dana, ShopeePay, GoPay, OVO: phone number + "Konfirmasi"; QRIS: fake QR image; Virtual Account: fake VA number with a countdown timer).
   - Buttons: "Bayar Sekarang" (simulates success after a 2-second loading state) and a small "Simulasikan Gagal/Kedaluwarsa" button for demo.
   - On success: show a success modal/popup, then redirect to /orders/[id]. On failure: show a failure popup with retry.
   - Server action `confirmMockPayment` must be idempotent (calling twice must not duplicate effects). It sets payments.status=paid, all shop_orders to 'paid', deducts product stock inside a transaction (use a Postgres function/RPC to avoid race conditions), clears purchased cart items, creates notifications for the customer and each shop, and writes audit_logs.
   - Unpaid orders expire after 24h (add a function that marks them expired and restores nothing since stock is only deducted on payment).
   - Clearly label the whole payment screen with a small "Mode Simulasi" badge.
6. Customer pages: /orders (list with status filters) and /orders/[id] (per shop_order: items, status timeline, shipment tracking, courier and tracking number once shipped, "Pesanan Diterima" button that moves to completed).

Deliver: migrations, RPC functions, pages, test checklist including a double-click payment test and a multi-shop cart test.

PHASE 5: Business intelligence and hardening.

1. Create SQL views (or materialized views) for: daily/monthly revenue, top-selling products, top shops, GMV, commission earned, orders by status, low-stock products, average rating per shop, sales by province.
2. Admin analytics page (/admin/analytics): KPI cards (GMV, orders, active shops, commission earned) and charts (revenue trend, top products, sales by province, order status distribution). Use a lightweight chart library such as recharts. Add date range filter and CSV export.
3. Shop analytics (/shop/dashboard/analytics): the same type of insights scoped to the shop only (enforced by RLS/views with security_invoker).
4. Hardening:
   - Zod validation on every server action; consistent error handling and toast messages.
   - Rate limiting on auth and payment actions (simple DB- or memory-based).
   - Loading states, empty states, error boundaries, responsive design checks.
   - Indexes on foreign keys and common filters.
   - Basic tests for the order state machine, stock deduction and the idempotent payment action.
   - Update README: architecture overview, setup, env vars, seed accounts, demo script.
   - Generate docs in /docs: ERD (Mermaid), architecture layers diagram (Mermaid), state diagrams for order and shop onboarding, and a list of use cases per role.

Deliver: SQL views, pages, tests, docs.

