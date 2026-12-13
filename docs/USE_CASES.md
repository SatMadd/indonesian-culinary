# Use Cases per Role — Enaknyo Marketplace

## 1. Guest (Pengunjung Belum Masuk)
- Menjelajahi katalog resep terkurasi (`/`), mencari berdasarkan kata kunci, wilayah, kategori, dan tingkat kesulitan.
- Menjelajahi katalog paket meal-kit (`/?tab=kit`) dengan filter toko, tipe kit (`raw` / `half_cooked`), provinsi, dan rentang harga.
- Melihat direktori toko (`/shops`), profil toko (`/shops/[slug]`), detail resep (`/recipes/[slug]`) termasuk daftar toko penjual & rating, serta detail produk kit (`/products/[slug]`) beserta ulasan pembeli terverifikasi.
- Diarahkan ke halaman masuk (`/login`) saat mencoba menyimpan favorit, menambah ke keranjang, atau menulis resep.

## 2. Customer (`customer`)
- Semua kemampuan Guest.
- Menyimpan dan menghapus resep favorit pada `Koleksi Saya` (disinkronkan ke database `favorites`).
- Menulis resep baru (`/write`), mengajukan perubahan atau penghapusan resep milik sendiri (`/my-recipes`).
- Mendaftar untuk membuka toko mitra (`/shop/register` atau opsi saat registrasi di `/register`).
- Mengelola keranjang belanja multi-toko (`/cart`), menambah produk atau langsung beli (`Beli Sekarang`).
- Mengelola alamat pengiriman Indonesia, memilih kurir per toko (termasuk pembatasan Gojek/Grab Instant & COD khusus satu kota), memilih metode pembayaran yang didukung semua toko, dan membuat pesanan (`/checkout`).
- Melakukan simulasi pembayaran (`/payment/[orderId]`) via E-Wallet, QRIS, Virtual Account, atau COD.
- Memantau status pengiriman, riwayat resi, mengonfirmasi penerimaan pesanan (`Pesanan Diterima`), dan memberi rating (1-5) + ulasan produk & toko untuk item yang sudah selesai (`/orders`, `/orders/[id]`).
- Menerima notifikasi in-app melalui ikon lonceng di Navbar.

## 3. Shop Owner (`shop_owner`)
- Semua kemampuan Customer.
- Mengakses `/shop/dashboard` (khusus pemilik dengan toko berstatus `approved`).
- Melihat ringkasan pesanan hari ini, pendapatan bersih, dan produk stok menipis (`/shop/dashboard`).
- Membuat, mengedit, mengaktifkan/menonaktifkan produk meal-kit dari resep yang disetujui (`/shop/dashboard/products`).
- Mengatur profil toko, status buka/tutup, mode libur (`/shop/dashboard/settings`), metode pembayaran & rekening pencairan (`/shop/dashboard/payment`), serta pengaturan pengiriman (`/shop/dashboard/shipping`).
- Mengelola pesanan masuk dengan tab per status: Terima/Tolak (refund simulasi + restore stok), Tandai Dikemas, Input Resi + Kurir, Simulasi Kurir bertahap, serta demo auto-complete (`/shop/dashboard/orders`).
- Memantau saldo tersedia, saldo tertunda, riwayat buku besar settlement, dan mengajukan pencairan dana simulasi (`/shop/dashboard/earnings`).
- Melihat analitik penjualan toko dan ekspor CSV (`/shop/dashboard/analytics`).

## 4. Administrator (`admin`)
- Memverifikasi pengajuan toko baru (`approve` / `reject` dengan alasan), meninjau dokumen legalitas (`NIB`, `P-IRT`, `Halal`), serta menangguhkan toko (`/admin`).
- Memoderasi kiriman resep baru dan usulan edit/hapus resep (`/admin`).
- Memantau seluruh pesanan platform dan detail per toko (`/admin` tab **Pesanan**).
- Menyetujui, menandai dibayar, atau menolak pengajuan payout toko (`/admin` tab **Payout**).
- Mengubah tarif komisi default platform maupun komisi per toko dengan catatan audit (`/admin` tab **Komisi**).
- Mengelola daftar pengguna, mengubah role (`customer` / `shop_owner` / `admin`), dan menangguhkan/mengaktifkan akun (`/admin` tab **Pengguna**).
- Memeriksa jejak audit seluruh transaksi & perubahan status melalui filter Audit Log (`/admin` tab **Audit Log**).
- Mengakses Business Intelligence platform dan ekspor CSV (`/admin/analytics`).
