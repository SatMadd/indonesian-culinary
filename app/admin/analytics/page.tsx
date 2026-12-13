import Link from 'next/link';
import { redirect } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import { getDefaultAnalyticsDateRange } from '@/lib/format';
import AdminAnalyticsClient from './AdminAnalyticsClient';
import { ArrowLeft } from 'lucide-react';

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { supabase, user, profile } = await getAuthContext();
  if (!user) redirect('/login?next=/admin/analytics');
  if (profile?.role !== 'admin') redirect('/');

  const sp = await searchParams;
  const defaults = getDefaultAnalyticsDateRange(30);
  const toDate = sp.to || defaults.toDate;
  const fromDate = sp.from || defaults.fromDate;

  const [
    { data: summary },
    { data: dailyRev },
    { data: topProducts },
    { data: topShops },
    { data: statusDist },
    { data: provinceSales },
    { data: lowStock },
  ] = await Promise.all([
    supabase.from('v_platform_gmv_summary').select('*').maybeSingle(),
    supabase
      .from('v_daily_revenue')
      .select('metric_date, gmv, commission_earned, order_count')
      .gte('metric_date', fromDate)
      .lte('metric_date', toDate)
      .order('metric_date', { ascending: true }),
    supabase
      .from('v_top_selling_products')
      .select('product_title, shop_name, total_qty, total_revenue')
      .order('total_revenue', { ascending: false })
      .limit(10),
    supabase.from('v_top_shops').select('*').order('gmv', { ascending: false }).limit(10),
    supabase.from('v_orders_by_status').select('status, order_count, total_value'),
    supabase.from('v_sales_by_province').select('province, order_count, gmv'),
    supabase.from('v_low_stock_products').select('*').order('stock', { ascending: true }).limit(10),
  ]);

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <div className="w-full max-w-5xl mx-auto py-6 flex flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border">
              <div>
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1 text-xs font-bold text-ink-muted hover:text-primary mb-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali ke Panel Admin</span>
                </Link>
                <h1 className="text-2xl font-semibold font-display text-ink">
                  Business Intelligence & Analitik Platform
                </h1>
              </div>
            </div>

            <AdminAnalyticsClient
              fromDate={fromDate}
              toDate={toDate}
              summary={{
                total_gmv: Number(summary?.total_gmv || 0),
                total_commission: Number(summary?.total_commission || 0),
                total_paid_orders: Number(summary?.total_paid_orders || 0),
                active_shops: Number(summary?.active_shops || 0),
              }}
              dailyRevenue={(dailyRev ?? []).map((r: { metric_date: string; gmv: number; commission_earned: number; order_count: number }) => ({
                metric_date: r.metric_date,
                gmv: Number(r.gmv || 0),
                commission_earned: Number(r.commission_earned || 0),
                order_count: Number(r.order_count || 0),
              }))}
              topProducts={(topProducts ?? []).map((p: { product_title: string; shop_name: string; total_qty: number; total_revenue: number }) => ({
                product_title: p.product_title,
                shop_name: p.shop_name,
                total_qty: Number(p.total_qty || 0),
                total_revenue: Number(p.total_revenue || 0),
              }))}
              topShops={(topShops ?? []).map((s: { shop_name: string; city: string; province: string; order_count: number; gmv: number; commission_earned: number }) => ({
                shop_name: s.shop_name,
                city: s.city,
                province: s.province,
                order_count: Number(s.order_count || 0),
                gmv: Number(s.gmv || 0),
                commission_earned: Number(s.commission_earned || 0),
              }))}
              statusDistribution={(statusDist ?? []).map((st: { status: string; order_count: number; total_value: number }) => ({
                status: st.status,
                order_count: Number(st.order_count || 0),
                total_value: Number(st.total_value || 0),
              }))}
              salesByProvince={(provinceSales ?? []).map((pr: { province: string; order_count: number; gmv: number }) => ({
                province: pr.province,
                order_count: Number(pr.order_count || 0),
                gmv: Number(pr.gmv || 0),
              }))}
              lowStock={(lowStock ?? []).map((ls: { title: string; shop_name: string; stock: number }) => ({
                title: ls.title,
                shop_name: ls.shop_name,
                stock: Number(ls.stock || 0),
              }))}
            />
          </div>
        </main>
      </div>
    </div>
  );
}
