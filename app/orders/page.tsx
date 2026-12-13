import Link from 'next/link';
import { redirect } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import { formatIDR } from '@/lib/format';
import { Package, ArrowRight, Clock } from 'lucide-react';

interface OrdersPageProps {
  searchParams: Promise<{ status?: string }>;
}

const STATUS_TABS = [
  { key: 'all', label: 'Semua' },
  { key: 'unpaid', label: 'Belum Dibayar' },
  { key: 'paid', label: 'Sudah Dibayar' },
  { key: 'failed', label: 'Gagal' },
  { key: 'expired', label: 'Kedaluwarsa' },
];

export default async function CustomerOrdersPage({ searchParams }: OrdersPageProps) {
  const { supabase, user } = await getAuthContext();
  if (!user) {
    redirect('/login?next=/orders');
  }

  // Trigger expiration sweep for any overdue unpaid orders (best effort)
  await supabase.rpc('expire_unpaid_orders');

  const sp = await searchParams;
  const activeStatus = sp.status || 'all';

  let query = supabase
    .from('orders')
    .select('*, shop_orders(id, status, subtotal, shipping_cost, courier, shops(name, slug))')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (activeStatus !== 'all') {
    query = query.eq('payment_status', activeStatus);
  }

  const { data: orders } = await query;
  const orderList = orders ?? [];

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <div className="w-full max-w-4xl mx-auto py-6 flex flex-col gap-6">
            <div className="pb-4 border-b border-border">
              <h1 className="text-2xl font-semibold font-display text-ink">Pesanan Saya</h1>
              <p className="text-xs text-ink-muted">
                Pantau status pembayaran dan pengiriman meal-kit dari setiap toko.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {STATUS_TABS.map((t) => {
                const isActive = activeStatus === t.key;
                return (
                  <Link
                    key={t.key}
                    href={t.key === 'all' ? '/orders' : `/orders?status=${t.key}`}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                      isActive
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface border-border text-ink-muted hover:text-ink'
                    }`}
                  >
                    {t.label}
                  </Link>
                );
              })}
            </div>

            {orderList.length === 0 ? (
              <div className="bg-surface border border-border rounded-2xl p-12 text-center flex flex-col items-center gap-3">
                <Package className="w-12 h-12 text-ink-muted" />
                <p className="text-sm font-bold text-ink">Belum Ada Pesanan</p>
                <Link
                  href="/?tab=kit"
                  className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold"
                >
                  Belanja Meal-Kit
                </Link>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {orderList.map((ord: {
                  id: string;
                  order_number: string;
                  payment_status: string;
                  payment_method: string;
                  grand_total: number;
                  created_at: string;
                  shop_orders: Array<{
                    id: string;
                    status: string;
                    shops: { name: string; slug: string } | null;
                  }>;
                }) => (
                  <div
                    key={ord.id}
                    className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-mono font-extrabold text-ink">
                          {ord.order_number}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            ord.payment_status === 'paid'
                              ? 'bg-primary/15 text-primary'
                              : ord.payment_status === 'unpaid'
                              ? 'bg-secondary/15 text-secondary'
                              : 'bg-accent/15 text-accent'
                          }`}
                        >
                          {ord.payment_status}
                        </span>
                      </div>
                      <span className="text-xs text-ink-muted inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {new Date(ord.created_at).toLocaleDateString('id-ID')}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {(ord.shop_orders || []).map((so) => (
                        <span
                          key={so.id}
                          className="px-2.5 py-1 rounded-lg bg-surface-muted border border-border text-[11px] font-semibold text-ink"
                        >
                          {so.shops?.name}: <span className="text-primary uppercase">{so.status}</span>
                        </span>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <div>
                        <span className="text-[11px] text-ink-muted block">Total Pembayaran</span>
                        <span className="text-base font-extrabold font-mono text-primary">
                          {formatIDR(Number(ord.grand_total))}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {(ord.payment_status === 'unpaid' || ord.payment_status === 'failed') && (
                          <Link
                            href={`/payment/${ord.id}`}
                            className="px-4 py-2 rounded-xl bg-secondary text-white text-xs font-bold hover:bg-secondary/90"
                          >
                            Bayar Sekarang
                          </Link>
                        )}
                        <Link
                          href={`/orders/${ord.id}`}
                          className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-border hover:border-primary text-xs font-bold text-ink"
                        >
                          <span>Detail Pesanan</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
