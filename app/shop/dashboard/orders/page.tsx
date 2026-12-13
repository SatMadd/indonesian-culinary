import { requireApprovedShop } from '@/lib/auth/guards';
import ShopOrdersClient, { type ShopOrderRecord } from './ShopOrdersClient';

export default async function ShopOrdersPage() {
  const { supabase, shop } = await requireApprovedShop();

  const { data: shopOrders } = await supabase
    .from('shop_orders')
    .select(
      '*, orders(order_number, payment_status, address_snapshot, created_at), order_items(*), shipments(id, status, tracking_number, shipment_events(status, description, occurred_at))',
    )
    .eq('shop_id', shop.id)
    .order('created_at', { ascending: false });

  return <ShopOrdersClient initialOrders={(shopOrders as unknown as ShopOrderRecord[]) ?? []} />;
}
