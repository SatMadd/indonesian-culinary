import Link from 'next/link';
import { requireShopAccess } from '@/lib/auth/guards';
import { formatIDR } from '@/lib/format';
import {
  Package,
  ShoppingBag,
  AlertTriangle,
  Wallet,
  Plus,
  ArrowRight,
  CheckCircle2,
  Circle,
} from 'lucide-react';

export default async function ShopDashboardOverviewPage() {
  const { supabase, shop, isSuspended } = await requireShopAccess();

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [
    { data: products },
    { data: todayOrders },
    { data: recentOrders },
    { data: paySettings },
    { data: shipSettings },
  ] = await Promise.all([
    supabase.from('products').select('id, title, stock, status, price').eq('shop_id', shop.id),
    supabase
      .from('shop_orders')
      .select('id, subtotal, shipping_cost, commission_amount, status, created_at')
      .eq('shop_id', shop.id)
      .gte('created_at', startOfDay.toISOString()),
    supabase
      .from('shop_orders')
      .select('id, order_id, status, subtotal, shipping_cost, courier, created_at')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false })
      .limit(5),
    supabase
      .from('shop_payment_settings')
      .select('payout_bank_name, payout_account_number, payout_account_holder')
      .eq('shop_id', shop.id)
      .maybeSingle(),
    supabase
      .from('shipping_settings')
      .select('enabled_couriers')
      .eq('shop_id', shop.id)
      .maybeSingle(),
  ]);

  const productList = products ?? [];
  const lowStockProducts = productList.filter((p: { stock: number }) => p.stock <= 5);
  const todayOrderList = (todayOrders ?? []).filter(
    (o: { status: string }) => !['awaiting_payment', 'cancelled', 'refunded'].includes(o.status),
  );
  const todayRevenue = todayOrderList.reduce(
    (sum: number, o: { subtotal: number; commission_amount: number }) =>
      sum + Number(o.subtotal || 0) - Number(o.commission_amount || 0),
    0,
  );

  const hasPayoutAccount = Boolean(
    paySettings?.payout_bank_name?.trim() && paySettings?.payout_account_number?.trim(),
  );
  const hasCourier =
    Array.isArray(shipSettings?.enabled_couriers) && shipSettings.enabled_couriers.length > 0;
  const hasFirstProduct = productList.length > 0;
  const isShopOpenReady = Boolean(shop.is_open && !shop.holiday_mode && !isSuspended);

  const checklist = [
    {
      label: 'Lengkapi rekening pencairan dana',
      done: hasPayoutAccount,
      href: '/shop/dashboard/payment',
      cta: 'Atur Pembayaran',
    },
    {
      label: 'Aktifkan minimal satu kurir pengiriman',
      done: hasCourier,
      href: '/shop/dashboard/shipping',
      cta: 'Atur Kurir',
    },
    {
      label: 'Tambahkan produk meal-kit pertama Anda',
      done: hasFirstProduct,
      href: '/shop/dashboard/products',
      cta: 'Tambah Produk',
    },
    {
      label: 'Pastikan status toko buka (tidak sedang libur)',
      done: isShopOpenReady,
      href: '/shop/dashboard/settings',
      cta: 'Pengaturan Toko',
    },
  ];
  const completedSteps = checklist.filter((c) => c.done).length;

  return (
    <div className="flex flex-col gap-6">
      {/* Status Banner */}
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`px-2.5 py-1 rounded-full font-bold ${
              isSuspended
                ? 'bg-accent/15 text-accent'
                : shop.is_open && !shop.holiday_mode
                ? 'bg-primary/15 text-primary'
                : 'bg-accent/15 text-accent'
            }`}
          >
            {isSuspended
              ? 'Ditangguhkan'
              : shop.holiday_mode
              ? 'Mode Libur'
              : shop.is_open
              ? 'Toko Buka'
              : 'Toko Tutup'}
          </span>
          <span className="text-ink-muted">
            {shop.city}, {shop.province} • Komisi Platform {shop.commission_rate}%
          </span>
        </div>
        {!isSuspended && (
          <Link
            href={`/shops/${shop.slug}`}
            className="text-xs font-bold text-primary hover:underline inline-flex items-center gap-1"
          >
            <span>Lihat Toko Publik</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>

      {/* Onboarding Checklist */}
      <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">
              Daftar Periksa Persiapan Toko ({completedSteps}/{checklist.length})
            </h2>
            <p className="text-[11px] text-ink-muted">
              Lengkapi rekening pencairan dan kurir sebelum mengaktifkan produk meal-kit pertama.
            </p>
          </div>
          {completedSteps === checklist.length && (
            <span className="px-2.5 py-1 rounded-full bg-primary/15 text-primary text-[10px] font-bold">
              Siap Berjualan
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {checklist.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center justify-between p-3 rounded-xl border text-xs transition-colors ${
                item.done
                  ? 'bg-primary/5 border-primary/25 text-ink'
                  : 'bg-surface-muted border-border hover:border-primary text-ink'
              }`}
            >
              <div className="flex items-center gap-2">
                {item.done ? (
                  <CheckCircle2 className="w-4 h-4 text-primary flex-shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-ink-muted flex-shrink-0" />
                )}
                <span className={item.done ? 'line-through text-ink-muted' : 'font-semibold'}>
                  {item.label}
                </span>
              </div>
              {!item.done && (
                <span className="text-[11px] font-bold text-primary flex-shrink-0 ml-2">
                  {item.cta} →
                </span>
              )}
            </Link>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <ShoppingBag className="w-3.5 h-3.5 text-primary" />
            Pesanan Hari Ini
          </span>
          <span className="text-2xl font-bold font-mono text-ink">{todayOrderList.length}</span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-secondary" />
            Pendapatan Bersih Hari Ini
          </span>
          <span className="text-2xl font-bold font-mono text-ink">{formatIDR(todayRevenue)}</span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5 text-primary" />
            Total Produk Kit
          </span>
          <span className="text-2xl font-bold font-mono text-ink">{productList.length}</span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-accent" />
            Stok Menipis (≤ 5)
          </span>
          <span className="text-2xl font-bold font-mono text-accent">{lowStockProducts.length}</span>
        </div>
      </div>

      {/* Low Stock & Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink">Produk Stok Menipis</h2>
            <Link
              href="/shop/dashboard/products"
              className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              Kelola Produk
            </Link>
          </div>
          {lowStockProducts.length === 0 ? (
            <p className="text-xs text-ink-muted py-4">Semua stok produk aman.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {lowStockProducts.map((p: { id: string; title: string; stock: number; price: number }) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between p-3 rounded-xl bg-surface-muted border border-border text-xs"
                >
                  <span className="font-semibold text-ink truncate pr-2">{p.title}</span>
                  <span className="font-mono font-bold text-accent">Sisa {p.stock}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink">Pesanan Terbaru</h2>
            <Link
              href="/shop/dashboard/orders"
              className="text-xs font-bold text-primary hover:underline"
            >
              Lihat Semua →
            </Link>
          </div>
          {!recentOrders || recentOrders.length === 0 ? (
            <p className="text-xs text-ink-muted py-4">Belum ada pesanan masuk.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {recentOrders.map(
                (o: { id: string; status: string; subtotal: number; courier: string }) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-surface-muted border border-border text-xs"
                  >
                    <div>
                      <span className="font-bold text-ink uppercase block">{o.status}</span>
                      <span className="text-[11px] text-ink-muted uppercase">{o.courier}</span>
                    </div>
                    <span className="font-mono font-bold text-ink">{formatIDR(o.subtotal)}</span>
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
