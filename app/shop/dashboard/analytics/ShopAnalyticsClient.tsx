'use client';

import { useRouter } from 'next/navigation';
import { formatIDR } from '@/lib/format';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { HorizontalBarChart, RevenueTrendChart } from '@/components/charts/AnalyticsCharts';
import { Download, Wallet, ShoppingBag, Star, AlertTriangle } from 'lucide-react';

interface ShopAnalyticsClientProps {
  shopSlug: string;
  fromDate: string;
  toDate: string;
  avgRating: number;
  dailyRevenue: Array<{ metric_date: string; gmv: number; net_shop_revenue: number; order_count: number }>;
  topProducts: Array<{ product_title: string; total_qty: number; total_revenue: number }>;
  statusDistribution: Array<{ status: string; order_count: number }>;
  salesByProvince: Array<{ province: string; order_count: number; gmv: number }>;
  lowStock: Array<{ title: string; stock: number }>;
}

export default function ShopAnalyticsClient({
  shopSlug,
  fromDate,
  toDate,
  avgRating,
  dailyRevenue,
  topProducts,
  statusDistribution,
  salesByProvince,
  lowStock,
}: ShopAnalyticsClientProps) {
  const router = useRouter();

  const totalGmv = dailyRevenue.reduce((s, d) => s + d.gmv, 0);
  const totalNet = dailyRevenue.reduce((s, d) => s + d.net_shop_revenue, 0);
  const totalOrders = dailyRevenue.reduce((s, d) => s + d.order_count, 0);

  const handleFilterSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const f = String(fd.get('from') || fromDate);
    const t = String(fd.get('to') || toDate);
    router.push(`/shop/dashboard/analytics?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`);
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['Tanggal', 'GMV Toko (IDR)', 'Pendapatan Bersih (IDR)', 'Jumlah Pesanan'],
      dailyRevenue.map((d) => [d.metric_date, d.gmv, d.net_shop_revenue, d.order_count]),
    );
    downloadCsv(`enaknyo-${shopSlug}-analytics-${fromDate}-to-${toDate}.csv`, csv);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={handleFilterSubmit} className="flex flex-wrap items-center gap-2 text-xs">
          <label className="font-bold text-ink-muted">Dari:</label>
          <input
            type="date"
            name="from"
            defaultValue={fromDate}
            className="h-9 px-3 rounded-xl border border-border bg-bg text-ink font-mono"
          />
          <label className="font-bold text-ink-muted">Sampai:</label>
          <input
            type="date"
            name="to"
            defaultValue={toDate}
            className="h-9 px-3 rounded-xl border border-border bg-bg text-ink font-mono"
          />
          <button type="submit" className="px-4 h-9 rounded-xl bg-primary text-white font-bold cursor-pointer">
            Filter
          </button>
        </form>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl border border-border bg-surface-muted hover:border-primary text-xs font-bold text-ink cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-primary" />
          <span>Ekspor CSV</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-primary" />
            Pendapatan Bersih
          </span>
          <span className="text-xl font-extrabold font-mono text-primary">{formatIDR(totalNet)}</span>
          <span className="text-[10px] text-ink-muted">GMV: {formatIDR(totalGmv)}</span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <ShoppingBag className="w-3.5 h-3.5 text-secondary" />
            Total Pesanan Dibayar
          </span>
          <span className="text-xl font-extrabold font-mono text-ink">{totalOrders}</span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <Star className="w-3.5 h-3.5 text-secondary fill-secondary" />
            Rata-rata Rating Toko
          </span>
          <span className="text-xl font-extrabold font-mono text-ink">{avgRating.toFixed(1)} / 5.0</span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-accent" />
            Produk Stok Menipis
          </span>
          <span className="text-xl font-extrabold font-mono text-accent">{lowStock.length}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink">Tren Pendapatan Bersih Harian</h2>
          <RevenueTrendChart
            data={dailyRevenue.map((d) => ({ label: d.metric_date, value: d.net_shop_revenue }))}
          />
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink">Produk Kit Terlaris</h2>
          <HorizontalBarChart
            data={topProducts.map((p) => ({ label: `${p.product_title} (${p.total_qty} terjual)`, value: p.total_revenue }))}
            isCurrency
          />
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink">Penjualan per Provinsi Pembeli</h2>
          <HorizontalBarChart
            data={salesByProvince.map((pr) => ({ label: pr.province, value: pr.gmv }))}
            isCurrency
          />
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink">Distribusi Status Pesanan</h2>
          <HorizontalBarChart
            data={statusDistribution.map((s) => ({ label: s.status.toUpperCase(), value: s.order_count }))}
            isCurrency={false}
          />
        </div>
      </div>
    </div>
  );
}
