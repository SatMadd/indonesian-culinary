# State Machines — Enaknyo Enterprise Marketplace

## 1. Shop Onboarding & Verification State Machine

```mermaid
stateDiagram-v2
    [*] --> pending : "Pemilik toko mengajukan pendaftaran (/shop/register)"
    pending --> approved : "Admin menyetujui (role -> shop_owner)"
    pending --> rejected : "Admin menolak (alasan wajib)"
    rejected --> pending : "Pemilik mengajukan ulang setelah perbaikan"
    approved --> suspended : "Admin menangguhkan toko"
    suspended --> approved : "Admin mengaktifkan kembali"
```

## 2. Order Payment State Machine

```mermaid
stateDiagram-v2
    [*] --> unpaid : "Pesanan dibuat di /checkout (batas 24 jam)"
    unpaid --> paid : "confirm_mock_payment (idempotent + potong stok)"
    unpaid --> failed : "Simulasi pembayaran gagal"
    failed --> paid : "Pembeli mencoba bayar ulang & berhasil"
    unpaid --> expired : "Kedaluwarsa > 24 jam (expire_unpaid_orders)"
    failed --> expired : "Kedaluwarsa > 24 jam"
    paid --> refunded : "Semua shop_order dibatalkan & di-refund"
```

## 3. Shop Order Fulfillment State Machine

```mermaid
stateDiagram-v2
    [*] --> awaiting_payment : "Pesanan dibuat"
    awaiting_payment --> paid : "Pembayaran terkonfirmasi"
    awaiting_payment --> cancelled : "Pesanan kedaluwarsa"
    paid --> confirmed : "Toko Terima Pesanan"
    paid --> refunded : "Toko Tolak (refund simulasi + restore stok)"
    confirmed --> packed : "Toko Tandai Dikemas"
    confirmed --> refunded : "Toko Batalkan (refund simulasi + restore stok)"
    packed --> shipped : "Toko input nomor resi & kurir"
    packed --> refunded : "Toko Batalkan (refund simulasi + restore stok)"
    shipped --> delivered : "Kurir / Simulasi Kurir tiba di tujuan"
    delivered --> completed : "Pembeli klik Pesanan Diterima atau auto-complete >3 hari (settle payout_ledger)"
```

## 4. Shop Payout State Machine

```mermaid
stateDiagram-v2
    [*] --> requested : "Toko mengajukan pencairan saldo pending (/shop/dashboard/earnings)"
    requested --> approved : "Admin menyetujui pencairan (/admin)"
    requested --> paid : "Admin langsung menandai dibayar"
    approved --> paid : "Admin menandai dibayar (payout_ledger -> paid)"
    requested --> rejected : "Admin menolak (saldo dikembalikan ke tersedia)"
    approved --> rejected : "Admin menolak (saldo dikembalikan ke tersedia)"
```
