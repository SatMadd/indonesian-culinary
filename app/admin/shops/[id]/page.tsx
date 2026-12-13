import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import { createAdminClient } from '@/utils/supabase/admin';
import AdminShopDetailClient from './AdminShopDetailClient';
import type { AuditLog, PayoutLedgerEntry, Product, Shop, ShopDocument } from '@/types';
import { ArrowLeft } from 'lucide-react';

export default async function AdminShopDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, user, profile } = await getAuthContext();

  if (!user) {
    redirect(`/login?next=/admin/shops/${id}`);
  }
  if (profile?.role !== 'admin') {
    redirect('/');
  }

  const adminClient = createAdminClient();
  const db = adminClient ?? supabase;

  const { data: shopData } = await db
    .from('shops')
    .select('*, shop_documents(*)')
    .eq('id', id)
    .maybeSingle();

  if (!shopData) {
    notFound();
  }

  const shop = shopData as Shop;

  const [
    { data: ownerProfile },
    { data: productsData },
    { data: ordersData },
    { data: reviewsData },
    { data: ledgerData },
    { data: auditData },
  ] = await Promise.all([
    db
      .from('profiles')
      .select('id, display_name, role, is_suspended')
      .eq('id', shop.owner_id)
      .maybeSingle(),
    db
      .from('products')
      .select('*, recipes_db(id, title, slug)')
      .eq('shop_id', id)
      .order('created_at', { ascending: false }),
    db
      .from('shop_orders')
      .select('id, order_id, status, subtotal, shipping_cost, commission_amount, courier, tracking_number, created_at, orders(order_number, payment_status)')
      .eq('shop_id', id)
      .order('created_at', { ascending: false })
      .limit(30),
    db
      .from('shop_reviews')
      .select('id, rating, shop_rating, comment, created_at, product_id, products(title)')
      .eq('shop_id', id)
      .order('created_at', { ascending: false })
      .limit(30),
    db
      .from('payout_ledger')
      .select('*')
      .eq('shop_id', id)
      .order('created_at', { ascending: false })
      .limit(30),
    db
      .from('audit_logs')
      .select('*')
      .eq('entity', 'shops')
      .eq('entity_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  let ownerEmail: string | null = null;
  if (adminClient && shop.owner_id) {
    try {
      const { data: authUser } = await adminClient.auth.admin.getUserById(shop.owner_id);
      ownerEmail = authUser?.user?.email ?? null;
    } catch {
      ownerEmail = null;
    }
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg pb-12">
          <div className="w-full max-w-5xl mx-auto pt-6 flex flex-col gap-4">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-muted hover:text-primary w-fit"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Panel Admin</span>
            </Link>

            <AdminShopDetailClient
              shop={shop}
              documents={(shop.shop_documents ?? []) as ShopDocument[]}
              owner={{
                id: shop.owner_id,
                displayName: (ownerProfile as { display_name?: string | null } | null)?.display_name || null,
                email: ownerEmail,
                role: (ownerProfile as { role?: string } | null)?.role || 'customer',
                isSuspended: Boolean((ownerProfile as { is_suspended?: boolean } | null)?.is_suspended),
              }}
              products={(productsData as unknown as Array<Product & { recipes_db?: { id: number; title: string; slug: string } | null }>) ?? []}
              recentOrders={
                (ordersData as unknown as Array<{
                  id: string;
                  order_id: string;
                  status: string;
                  subtotal: number;
                  shipping_cost: number;
                  commission_amount: number;
                  courier: string;
                  tracking_number: string | null;
                  created_at: string;
                  orders?: { order_number: string; payment_status: string } | null;
                }>) ?? []
              }
              reviews={
                (reviewsData as unknown as Array<{
                  id: string;
                  rating: number;
                  shop_rating: number | null;
                  comment: string | null;
                  created_at: string;
                  product_id: string | null;
                  products?: { title: string } | null;
                }>) ?? []
              }
              ledger={(ledgerData as PayoutLedgerEntry[]) ?? []}
              auditLogs={(auditData as AuditLog[]) ?? []}
            />
          </div>
        </main>
      </div>
    </div>
  );
}
