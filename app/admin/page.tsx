import { redirect } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import { createAdminClient } from '@/utils/supabase/admin';
import AdminDashboardClient, {
  type AdminOrderSummary,
  type AdminShopKpi,
  type AdminUserRecord,
} from './AdminDashboardClient';
import type { AuditLog, PayoutRequest, Recipe, Shop } from '@/types';
import { BarChart3 } from 'lucide-react';

export default async function AdminPage() {
  const { supabase, user, profile } = await getAuthContext();

  if (!user) {
    redirect('/login?next=/admin');
  }

  if (profile?.role !== 'admin') {
    redirect('/');
  }

  const adminClient = createAdminClient();
  const db = adminClient ?? supabase;

  const { data: pendingCRs } = await supabase
    .from('recipe_change_requests')
    .select('recipe_id')
    .eq('status', 'pending');
  const excludedIds = (pendingCRs ?? []).map((cr: { recipe_id: number }) => Number(cr.recipe_id));

  let recipeQuery = supabase
    .from('recipes_db')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: false });

  if (excludedIds.length > 0) {
    recipeQuery = recipeQuery.not('id', 'in', `(${excludedIds.join(',')})`);
  }

  const [
    { data: pendingRecipes },
    { data: pendingRequests },
    { data: allShopsData },
    { data: allOrders },
    { data: payouts },
    { data: defaultCommSetting },
    { data: profilesData },
    { data: auditLogs },
    { data: productsData },
    { data: shopOrdersData },
    { data: shopReviewsData },
  ] = await Promise.all([
    recipeQuery,
    supabase
      .from('recipe_change_requests')
      .select('*, recipes_db(*)')
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
    db
      .from('shops')
      .select('*, shop_documents(*)')
      .order('created_at', { ascending: false })
      .limit(200),
    db
      .from('orders')
      .select('*, shop_orders(*, shops(name, slug), order_items(*))')
      .order('created_at', { ascending: false })
      .limit(50),
    db
      .from('payouts')
      .select('*, shops(name, slug)')
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'default_commission_rate')
      .maybeSingle(),
    db.from('profiles').select('*').order('created_at', { ascending: false }).limit(100),
    db.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(100),
    db.from('products').select('id, shop_id, status, updated_at, created_at'),
    db.from('shop_orders').select('id, shop_id, subtotal, status, created_at'),
    db.from('shop_reviews').select('shop_id, rating, shop_rating, created_at'),
  ]);

  const allShops = ((allShopsData as Shop[]) ?? []);
  const pendingShops = allShops.filter((s) => s.status === 'pending');
  const activeShops = allShops.filter((s) => s.status === 'approved' || s.status === 'suspended');

  // Compute per-shop KPIs across all statuses
  const kpiMap: Record<string, AdminShopKpi> = {};
  const ensureKpi = (shopId: string): AdminShopKpi => {
    if (!kpiMap[shopId]) {
      kpiMap[shopId] = {
        shopId,
        productsCount: 0,
        activeProductsCount: 0,
        ordersCount: 0,
        gmv: 0,
        avgRating: null,
        reviewsCount: 0,
        lastActivityAt: null,
      };
    }
    return kpiMap[shopId];
  };
  const bumpActivity = (kpi: AdminShopKpi, ts?: string | null) => {
    if (!ts) return;
    if (!kpi.lastActivityAt || ts > kpi.lastActivityAt) {
      kpi.lastActivityAt = ts;
    }
  };

  for (const s of allShops) {
    const kpi = ensureKpi(s.id);
    bumpActivity(kpi, s.updated_at || s.created_at);
  }
  for (const p of (productsData ?? []) as Array<{
    id: string;
    shop_id: string;
    status: string;
    updated_at?: string;
    created_at?: string;
  }>) {
    const kpi = ensureKpi(p.shop_id);
    kpi.productsCount += 1;
    if (p.status === 'active') kpi.activeProductsCount += 1;
    bumpActivity(kpi, p.updated_at || p.created_at);
  }
  for (const so of (shopOrdersData ?? []) as Array<{
    id: string;
    shop_id: string;
    subtotal: number;
    status: string;
    created_at?: string;
  }>) {
    const kpi = ensureKpi(so.shop_id);
    kpi.ordersCount += 1;
    if (!['cancelled', 'refunded'].includes(so.status)) {
      kpi.gmv += Number(so.subtotal || 0);
    }
    bumpActivity(kpi, so.created_at);
  }

  const ratingAccum = new Map<string, { sum: number; count: number }>();
  for (const rev of (shopReviewsData ?? []) as Array<{
    shop_id: string;
    rating: number;
    shop_rating?: number | null;
    created_at?: string;
  }>) {
    const kpi = ensureKpi(rev.shop_id);
    const val = Number(rev.shop_rating ?? rev.rating ?? 0);
    if (val > 0) {
      const cur = ratingAccum.get(rev.shop_id) ?? { sum: 0, count: 0 };
      cur.sum += val;
      cur.count += 1;
      ratingAccum.set(rev.shop_id, cur);
    }
    bumpActivity(kpi, rev.created_at);
  }
  for (const [shopId, { sum, count }] of ratingAccum.entries()) {
    const kpi = ensureKpi(shopId);
    kpi.reviewsCount = count;
    kpi.avgRating = Number((sum / count).toFixed(2));
  }

  // Merge emails from Auth Admin API if available
  const emailById = new Map<string, string>();
  if (adminClient) {
    try {
      const { data: authList } = await adminClient.auth.admin.listUsers({ perPage: 100 });
      for (const u of authList?.users ?? []) {
        if (u.email) emailById.set(u.id, u.email);
      }
    } catch {
      // Ignore in offline/mocked environments
    }
  }

  const users: AdminUserRecord[] = ((profilesData ?? []) as Array<{
    id: string;
    display_name?: string | null;
    role: string;
    is_suspended?: boolean;
    suspended_reason?: string | null;
    created_at?: string;
  }>).map((p) => ({
    id: p.id,
    email: emailById.get(p.id) || null,
    display_name: p.display_name || null,
    role: (p.role as 'customer' | 'shop_owner' | 'admin') || 'customer',
    is_suspended: Boolean(p.is_suspended),
    suspended_reason: p.suspended_reason || null,
    created_at: p.created_at || '',
  }));

  const defaultRate = Number((defaultCommSetting?.value as { rate?: number } | null)?.rate ?? 5);

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />

      <div className="flex flex-1 pt-[56px]">
        <Sidebar />

        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <div className="w-full max-w-5xl mx-auto pt-6 flex justify-end">
            <Link
              href="/admin/analytics"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-border bg-surface hover:border-primary text-xs font-bold text-ink transition-colors"
            >
              <BarChart3 className="w-4 h-4 text-primary" />
              <span>Buka Analitik Platform</span>
            </Link>
          </div>
          <AdminDashboardClient
            pendingRecipes={(pendingRecipes as Recipe[]) ?? []}
            pendingRequests={pendingRequests ?? []}
            pendingShops={pendingShops}
            activeShops={activeShops}
            allShops={allShops}
            shopKpis={kpiMap}
            allOrders={(allOrders as unknown as AdminOrderSummary[]) ?? []}
            payouts={(payouts as PayoutRequest[]) ?? []}
            defaultCommissionRate={defaultRate}
            users={users}
            auditLogs={(auditLogs as AuditLog[]) ?? []}
          />
        </main>
      </div>
    </div>
  );
}
