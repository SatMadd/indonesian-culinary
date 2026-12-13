'use client';

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { formatIDR } from '@/lib/format';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { HorizontalBarChart, RevenueTrendChart } from '@/components/charts/AnalyticsCharts';
import { Download, TrendingUp, ShoppingBag, Store, Percent } from 'lucide-react';

interface AdminAnalyticsClientProps {
  fromDate: string;
  toDate: string;
  summary: {
    total_gmv: number;
    total_commission: number;
    total_paid_orders: number;
    active_shops: number;
  };
  dailyRevenue: Array<{ metric_date: string; gmv: number; commission_earned: number; order_count: number }>;
  topProducts: Array<{ product_title: string; shop_name: string; total_qty: number; total_revenue: number }>;
  topShops: Array<{ shop_name: string; city: string; province: string; order_count: number; gmv: number; commission_earned: number }>;
  statusDistribution: Array<{ status: string; order_count: number; total_value: number }>;
  salesByProvince: Array<{ province: string; order_count: number; gmv: number }>;
  lowStock: Array<{ title: string; shop_name: string; stock: number }>;
}

export default function AdminAnalyticsClient({
  fromDate,
  toDate,
  summary,
  dailyRevenue,
  topProducts,
  topShops,
  statusDistribution,
  salesByProvince,
  lowStock,
}: AdminAnalyticsClientProps) {
  const router = useRouter();

  const aggregatedDaily = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of dailyRevenue) {
      map.set(row.metric_date, (map.get(row.metric_date) || 0) + row.gmv);
    }
    return Array.from(map.entries()).map(([label, value]) => ({ label, value }));
  }, [dailyRevenue]);

  const aggregatedStatus = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of statusDistribution) {
      map.set(row.status, (map.get(row.status) || 0) + row.order_count);
    }
    return Array.from(map.entries()).map(([label, value]) => ({ label: label.toUpperCase(), value }));
  }, [statusDistribution]);

  const aggregatedProvince = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of salesByProvince) {
      map.set(row.province, (map.get(row.province) || 0) + row.gmv);
    }
    return Array.from(map.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [salesByProvince]);

  const aggregatedProducts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of topProducts) {
      map.set(`${p.product_title} (${p.shop_name})`, (map.get(`${p.product_title} (${p.shop_name})`) || 0) + p.total_revenue);
    }
    return Array.from(map.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [topProducts]);

  const handleFilterSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const f = String(fd.get('from') || fromDate);
    const t = String(fd.get('to') || toDate);
    router.push(`/admin/analytics?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`);
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['Tanggal', 'GMV (IDR)', 'Komisi Platform (IDR)', 'Jumlah Pesanan'],
      dailyRevenue.map((d) => [d.metric_date, d.gmv, d.commission_earned, d.order_count]),
    );
    downloadCsv(`enaknyo-admin-analytics-${fromDate}-to-${toDate}.csv`, csv);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Date Filter + Export */}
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
          <button
            type="submit"
            className="px-4 h-9 rounded-xl bg-primary text-white font-bold cursor-pointer"
          >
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

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-primary" />
            Gross Merchandise Value
          </span>
          <span className="text-xl font-extrabold font-mono text-ink">
            {formatIDR(summary.total_gmv)}
          </span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <Percent className="w-3.5 h-3.5 text-secondary" />
            Komisi Platform
          </span>
          <span className="text-xl font-extrabold font-mono text-primary">
            {formatIDR(summary.total_commission)}
          </span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <ShoppingBag className="w-3.5 h-3.5 text-primary" />
            Pesanan Terbayar
          </span>
          <span className="text-xl font-extrabold font-mono text-ink">
            {summary.total_paid_orders}
          </span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-secondary" />
            Toko Aktif
          </span>
          <span className="text-xl font-extrabold font-mono text-ink">{summary.active_shops}</span>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink">Tren GMV Harian</h2>
          <RevenueTrendChart data={aggregatedDaily} />
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink">Produk Terlaris</h2>
          <HorizontalBarChart data={aggregatedProducts} isCurrency />
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink">Penjualan per Provinsi</h2>
          <HorizontalBarChart data={aggregatedProvince} isCurrency />
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink">Distribusi Status Pesanan Toko</h2>
          <HorizontalBarChart data={aggregatedStatus} isCurrency={false} />
        </div>
      </div>

      {/* Top Shops & Low Stock Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold text-ink">Top Toko Mitra</h2>
          {topShops.length === 0 ? (
            <p className="text-xs text-ink-muted">Belum ada data toko.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-border text-ink-muted">
                    <th className="py-2">Toko</th>
                    <th className="py-2">Kota</th>
                    <th className="py-2 text-right">Order</th>
                    <th className="py-2 text-right">GMV</th>
                  </tr>
                </thead>
                <tbody>
                  {topShops.map((s) => (
                    <tr key={s.shop_name} className="border-b border-border last:border-0">
                      <td className="py-2 font-bold text-ink">{s.shop_name}</td>
                      <td className="py-2 text-ink-muted">{s.city}</td>
                      <td className="py-2 text-right font-mono">{s.order_count}</td>
                      <td className="py-2 text-right font-mono font-bold text-primary">
                        {formatIDR(s.gmv)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold text-ink">Produk Stok Menipis (Semua Toko)</h2>
          {lowStock.length === 0 ? (
            <p className="text-xs text-ink-muted">Semua stok produk aman.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {lowStock.map((item, idx) => (
                <div
                  key={`${item.title}-${idx}`}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-surface-muted border border-border text-xs"
                >
                  <div className="min-w-0 pr-2">
                    <span className="font-bold text-ink block truncate">{item.title}</span>
                    <span className="text-[11px] text-ink-muted">{item.shop_name}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-accent/15 text-accent font-mono font-bold">
                    Stok {item.stock}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
