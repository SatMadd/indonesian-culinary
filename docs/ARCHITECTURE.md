# Architecture Layers — Enaknyo Enterprise Meal-Kit Marketplace

```mermaid
flowchart TD
    subgraph Client["Presentation Layer (Next.js App Router + React 19 + Tailwind CSS v4)"]
        UI_Public["Public Pages: /, /recipes/slug, /shops, /shops/slug, /products/slug"]
        UI_Customer["Customer Pages: /cart, /checkout, /payment/orderId, /orders, /write"]
        UI_Shop["Shop Dashboard: /shop/register, /shop/dashboard/*"]
        UI_Admin["Admin Panel: /admin, /admin/analytics"]
    end

    subgraph Server["Application & Security Layer (Server Components + Server Actions)"]
        Proxy["proxy.ts (Supabase SSR Session Cookie Refresh)"]
        Guards["lib/auth/guards.ts (requireUser, requireRole, requireApprovedShop)"]
        Validation["Zod Schemas & lib/rate-limit.ts"]
        Domain["Domain Logic: lib/shipping.ts, lib/state-machines.ts, lib/format.ts"]
        AuditNotify["lib/audit.ts & lib/notifications.ts"]
    end

    subgraph Data["Data & Persistence Layer (Supabase PostgreSQL)"]
        RLS["Row-Level Security (customer, shop_owner, admin)"]
        RPC["Transactional RPCs: confirm_mock_payment, expire_unpaid_orders"]
        Triggers["DB Triggers: trg_shops_audit, trg_products_audit, trg_shops_guard_columns"]
        Views["BI Views (security_invoker = true): v_daily_revenue, v_top_shops, v_sales_by_province"]
        Storage["Supabase Storage: shop-documents (private), shop-assets, product-images"]
    end

    UI_Public --> Proxy
    UI_Customer --> Guards
    UI_Shop --> Guards
    UI_Admin --> Guards
    Guards --> Validation
    Validation --> Domain
    Domain --> AuditNotify
    Validation --> RLS
    Domain --> RPC
    AuditNotify --> RLS
    UI_Admin --> Views
    UI_Shop --> Views
    UI_Shop --> Storage
    RLS --> Triggers
```
