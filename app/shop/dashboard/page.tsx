import Link from 'next/link';
import { requireApprovedShop } from '@/lib/auth/guards';
import { formatIDR } from '@/lib/format';
import { Package, ShoppingBag, AlertTriangle, Wallet, Plus, ArrowRight } from 'lucide-react';

export default async function ShopDashboardOverviewPage() {
  const { supabase, shop } = await requireApprovedShop();

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [{ data: products }, { data: todayOrders }, { data: recentOrders }] = await Promise.all([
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

  return (
    <div className="flex flex-col gap-6">
      {/* Status Banner */}
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`px-2.5 py-1 rounded-full font-bold ${
              shop.is_open && !shop.holiday_mode
                ? 'bg-primary/15 text-primary'
                : 'bg-accent/15 text-accent'
            }`}
          >
            {shop.holiday_mode ? 'Mode Libur' : shop.is_open ? 'Toko Buka' : 'Toko Tutup'}
          </span>
          <span className="text-ink-muted">
            {shop.city}, {shop.province} • Komisi Platform {shop.commission_rate}%
          </span>
        </div>
        <Link
          href={`/shops/${shop.slug}`}
          className="text-xs font-bold text-primary hover:underline inline-flex items-center gap-1"
        >
          <span>Lihat Toko Publik</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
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

      {/* Low Stock & Quick Actions */}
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
                  <span className="font-bold text-ink truncate pr-2">{p.title}</span>
                  <span className="px-2 py-0.5 rounded bg-accent/15 text-accent font-mono font-bold flex-shrink-0">
                    Sisa {p.stock}
                  </span>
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
              Lihat Semua
            </Link>
          </div>
          {!recentOrders || recentOrders.length === 0 ? (
            <p className="text-xs text-ink-muted py-4">Belum ada pesanan masuk.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {recentOrders.map(
                (o: { id: string; status: string; subtotal: number; courier: string; created_at: string }) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-surface-muted border border-border text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-ink">#{o.id.slice(0, 8)}</span>
                      <span className="text-ink-muted ml-2 uppercase">{o.courier}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-primary">{formatIDR(Number(o.subtotal))}</span>
                      <span className="px-2 py-0.5 rounded bg-surface border border-border text-[10px] font-bold uppercase text-ink-muted">
                        {o.status}
                      </span>
                    </div>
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
