import { requireApprovedShop } from '@/lib/auth/guards';
import { getDefaultAnalyticsDateRange } from '@/lib/format';
import ShopAnalyticsClient from './ShopAnalyticsClient';

export default async function ShopAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { supabase, shop } = await requireApprovedShop();
  const sp = await searchParams;
  const defaults = getDefaultAnalyticsDateRange(30);
  const toDate = sp.to || defaults.toDate;
  const fromDate = sp.from || defaults.fromDate;

  const [
    { data: dailyRev },
    { data: topProducts },
    { data: statusDist },
    { data: provinceSales },
    { data: ratingRow },
    { data: lowStock },
  ] = await Promise.all([
    supabase
      .from('v_daily_revenue')
      .select('metric_date, gmv, commission_earned, net_shop_revenue, order_count')
      .eq('shop_id', shop.id)
      .gte('metric_date', fromDate)
      .lte('metric_date', toDate)
      .order('metric_date', { ascending: true }),
    supabase
      .from('v_top_selling_products')
      .select('product_title, total_qty, total_revenue')
      .eq('shop_id', shop.id)
      .order('total_revenue', { ascending: false })
      .limit(10),
    supabase
      .from('v_orders_by_status')
      .select('status, order_count')
      .eq('shop_id', shop.id),
    supabase
      .from('v_sales_by_province')
      .select('province, order_count, gmv')
      .eq('shop_id', shop.id),
    supabase
      .from('v_shop_average_rating')
      .select('avg_rating, review_count')
      .eq('shop_id', shop.id)
      .maybeSingle(),
    supabase
      .from('v_low_stock_products')
      .select('title, stock')
      .eq('shop_id', shop.id)
      .order('stock', { ascending: true }),
  ]);

  return (
    <ShopAnalyticsClient
      shopSlug={shop.slug}
      fromDate={fromDate}
      toDate={toDate}
      avgRating={Number(ratingRow?.avg_rating ?? 5)}
      dailyRevenue={(dailyRev ?? []).map((r: { metric_date: string; gmv: number; net_shop_revenue: number; order_count: number }) => ({
        metric_date: r.metric_date,
        gmv: Number(r.gmv || 0),
        net_shop_revenue: Number(r.net_shop_revenue || 0),
        order_count: Number(r.order_count || 0),
      }))}
      topProducts={(topProducts ?? []).map((p: { product_title: string; total_qty: number; total_revenue: number }) => ({
        product_title: p.product_title,
        total_qty: Number(p.total_qty || 0),
        total_revenue: Number(p.total_revenue || 0),
      }))}
      statusDistribution={(statusDist ?? []).map((s: { status: string; order_count: number }) => ({
        status: s.status,
        order_count: Number(s.order_count || 0),
      }))}
      salesByProvince={(provinceSales ?? []).map((pr: { province: string; order_count: number; gmv: number }) => ({
        province: pr.province,
        order_count: Number(pr.order_count || 0),
        gmv: Number(pr.gmv || 0),
      }))}
      lowStock={(lowStock ?? []).map((l: { title: string; stock: number }) => ({
        title: l.title,
        stock: Number(l.stock || 0),
      }))}
    />
  );
}
