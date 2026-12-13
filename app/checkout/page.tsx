import { redirect } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import CheckoutClient, { type CheckoutShopGroup, type AddressRecord } from './CheckoutClient';

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ buyNow?: string; serving?: string; qty?: string }>;
}) {
  const { supabase, user } = await getAuthContext();
  if (!user) {
    redirect('/login?next=/checkout');
  }

  const sp = await searchParams;
  const buyNowProductId = sp.buyNow || '';
  const buyNowServing = Math.max(1, parseInt(sp.serving || '2', 10) || 2);
  const buyNowQty = Math.max(1, parseInt(sp.qty || '1', 10) || 1);

  const { data: addressesData } = await supabase
    .from('addresses')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  const addresses = (addressesData as AddressRecord[]) ?? [];

  type RawLine = {
    productId: string;
    title: string;
    kitType: string;
    servingSize: number;
    quantity: number;
    unitPrice: number;
    weightGram: number;
    stock: number;
    status: string;
    shop: {
      id: string;
      owner_id?: string;
      name: string;
      slug: string;
      city: string;
      province: string;
      status: string;
      is_open: boolean;
      holiday_mode: boolean;
    };
  };

  const lines: RawLine[] = [];

  if (buyNowProductId) {
    const { data: prod } = await supabase
      .from('products')
      .select(
        'id, title, price, stock, kit_type, serving_size, serving_options, weight_gram, status, shops!inner(id, owner_id, name, slug, city, province, status, is_open, holiday_mode)',
      )
      .eq('id', buyNowProductId)
      .maybeSingle();

    if (prod) {
      const opts = (prod.serving_options as { serving_size: number; price: number; weight_gram: number }[] | null) || [];
      const matched = opts.find((o) => o.serving_size === buyNowServing);
      lines.push({
        productId: prod.id,
        title: prod.title,
        kitType: prod.kit_type,
        servingSize: buyNowServing,
        quantity: buyNowQty,
        unitPrice: Number(matched?.price ?? prod.price),
        weightGram: Number(matched?.weight_gram ?? prod.weight_gram),
        stock: prod.stock,
        status: prod.status,
        shop: prod.shops as unknown as RawLine['shop'],
      });
    }
  } else {
    const { data: cart } = await supabase
      .from('carts')
      .select('id')
      .eq('user_id', user.id)
      .maybeSingle();

    if (cart?.id) {
      const { data: cartItems } = await supabase
        .from('cart_items')
        .select(
          'serving_size, quantity, products!inner(id, title, price, stock, kit_type, serving_size, serving_options, weight_gram, status, shops!inner(id, owner_id, name, slug, city, province, status, is_open, holiday_mode))',
        )
        .eq('cart_id', cart.id);

      for (const ci of cartItems ?? []) {
        const prod = ci.products as unknown as {
          id: string;
          title: string;
          price: number;
          stock: number;
          kit_type: string;
          serving_size: number;
          serving_options: { serving_size: number; price: number; weight_gram: number }[] | null;
          weight_gram: number;
          status: string;
          shops: RawLine['shop'];
        };
        const opts = prod.serving_options || [];
        const matched = opts.find((o) => o.serving_size === ci.serving_size);
        lines.push({
          productId: prod.id,
          title: prod.title,
          kitType: prod.kit_type,
          servingSize: ci.serving_size,
          quantity: ci.quantity,
          unitPrice: Number(matched?.price ?? prod.price),
          weightGram: Number(matched?.weight_gram ?? prod.weight_gram),
          stock: prod.stock,
          status: prod.status,
          shop: prod.shops,
        });
      }
    }
  }

  const groupMap = new Map<string, CheckoutShopGroup>();
  for (const line of lines) {
    if (!groupMap.has(line.shop.id)) {
      const [{ data: shipSettings }, { data: methodsRpc }] = await Promise.all([
        supabase.from('shipping_settings').select('*').eq('shop_id', line.shop.id).maybeSingle(),
        supabase.rpc('get_shop_accepted_methods', { p_shop_id: line.shop.id }),
      ]);

      groupMap.set(line.shop.id, {
        shop: {
          ...line.shop,
          isOwnShop: line.shop.owner_id === user.id,
        },
        originCity: shipSettings?.origin_city || line.shop.city,
        originProvince: shipSettings?.origin_province || line.shop.province,
        enabledCouriers: shipSettings?.enabled_couriers || ['jne', 'jnt', 'sicepat'],
        freeShippingMin: shipSettings?.free_shipping_min ? Number(shipSettings.free_shipping_min) : null,
        acceptedMethods: (methodsRpc as string[] | null) || [
          'qris',
          'va_bca',
          'va_bni',
          'va_mandiri',
          'dana',
          'gopay',
          'ovo',
          'shopeepay',
        ],
        items: [],
        subtotal: 0,
        totalWeightGram: 0,
      });
    }

    const g = groupMap.get(line.shop.id)!;
    g.items.push(line);
    g.subtotal += line.unitPrice * line.quantity;
    g.totalWeightGram += line.weightGram * line.quantity;
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <CheckoutClient
            initialAddresses={addresses}
            shopGroups={Array.from(groupMap.values())}
            buyNow={
              buyNowProductId
                ? { productId: buyNowProductId, servingSize: buyNowServing, quantity: buyNowQty }
                : undefined
            }
          />
        </main>
      </div>
    </div>
  );
}
