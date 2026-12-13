import { notFound, redirect } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import OrderDetailClient, { type DetailedOrder } from './OrderDetailClient';
import type { ShopReview } from '@/types';

export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, user } = await getAuthContext();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/orders/${id}`)}`);
  }

  const { data: order } = await supabase
    .from('orders')
    .select(
      '*, shop_orders(*, shops(id, name, slug, city, province), order_items(*), shipments(*, shipment_events(*)))',
    )
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!order) {
    notFound();
  }

  const shopOrderIds = ((order as unknown as DetailedOrder).shop_orders || []).map((so) => so.id);
  let reviews: ShopReview[] = [];
  if (shopOrderIds.length > 0) {
    const { data: revData } = await supabase
      .from('shop_reviews')
      .select('*')
      .in('shop_order_id', shopOrderIds);
    reviews = (revData as ShopReview[]) ?? [];
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <OrderDetailClient
            order={order as unknown as DetailedOrder}
            existingReviews={reviews}
          />
        </main>
      </div>
    </div>
  );
}
