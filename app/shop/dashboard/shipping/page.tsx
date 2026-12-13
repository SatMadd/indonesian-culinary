import { requireApprovedShop } from '@/lib/auth/guards';
import ShopShippingClient from './ShopShippingClient';

export default async function ShopShippingPage() {
  const { supabase, shop } = await requireApprovedShop();

  const { data: settings } = await supabase
    .from('shipping_settings')
    .select('*')
    .eq('shop_id', shop.id)
    .maybeSingle();

  return (
    <ShopShippingClient
      initialOriginCity={settings?.origin_city || shop.city}
      initialOriginProvince={settings?.origin_province || shop.province}
      initialCouriers={settings?.enabled_couriers || ['jne', 'jnt', 'sicepat']}
      initialFreeShippingMin={settings?.free_shipping_min ? Number(settings.free_shipping_min) : 0}
    />
  );
}
