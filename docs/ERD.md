# Entity Relationship Diagram (ERD) — Enaknyo Marketplace

```mermaid
erDiagram
    profiles ||--o{ recipes_db : authors
    profiles ||--o{ shops : owns
    profiles ||--o{ favorites : saves
    profiles ||--o{ addresses : stores
    profiles ||--|| carts : owns
    profiles ||--o{ orders : places
    profiles ||--o{ notifications : receives
    profiles ||--o{ audit_logs : triggers
    profiles ||--o{ refunds : receives

    recipes_db ||--o{ recipe_ingredients : contains
    ingredients ||--o{ recipe_ingredients : referenced_in
    recipes_db ||--o{ products : basis_for
    recipes_db ||--o{ recipe_change_requests : has_requests

    shops ||--o{ shop_documents : uploads
    shops ||--|| shipping_settings : configures
    shops ||--|| shop_payment_settings : configures
    shops ||--o{ products : lists
    shops ||--o{ shop_orders : fulfills
    shops ||--o{ shop_reviews : receives
    shops ||--o{ payout_ledger : earns
    shops ||--o{ payouts : requests

    products ||--o{ product_images : displays
    products ||--o{ cart_items : added_to
    products ||--o{ order_items : ordered_in
    products ||--o{ shop_reviews : rated_in

    carts ||--o{ cart_items : contains

    orders ||--o{ shop_orders : splits_into
    orders ||--|| payments : paid_via
    shop_orders ||--o{ order_items : includes
    shop_orders ||--|| shipments : shipped_via
    shop_orders ||--o| refunds : refunded_via
    shop_orders ||--o| payout_ledger : settles_into
    order_items ||--o| shop_reviews : reviewed_once
    payouts ||--o{ payout_ledger : settles
    shipments ||--o{ shipment_events : tracks
```
