import { redirect } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import CartClient from './CartClient';

export interface CartItemWithProduct {
  id: string;
  product_id: string;
  serving_size: number;
  quantity: number;
  products: {
    id: string;
    title: string;
    slug: string;
    price: number;
    stock: number;
    kit_type: 'raw' | 'half_cooked';
    serving_size: number;
    serving_options: { serving_size: number; price: number; weight_gram: number }[] | null;
    weight_gram: number;
    status: string;
    shops: {
      id: string;
      name: string;
      slug: string;
      city: string;
      province: string;
      is_open: boolean;
      holiday_mode: boolean;
      status: string;
    };
    product_images: { image_url: string }[];
    recipes_db: { image_url: string } | null;
  };
}

export default async function CartPage() {
  const { supabase, user } = await getAuthContext();
  if (!user) {
    redirect('/login?next=/cart');
  }

  const { data: cart } = await supabase
    .from('carts')
    .select('id')
    .eq('user_id', user.id)
    .maybeSingle();

  let items: CartItemWithProduct[] = [];
  if (cart?.id) {
    const { data } = await supabase
      .from('cart_items')
      .select(
        'id, product_id, serving_size, quantity, products(id, title, slug, price, stock, kit_type, serving_size, serving_options, weight_gram, status, shops(id, name, slug, city, province, is_open, holiday_mode, status), product_images(image_url), recipes_db(image_url))',
      )
      .eq('cart_id', cart.id)
      .order('created_at', { ascending: true });

    items = (data as unknown as CartItemWithProduct[]) ?? [];
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <CartClient initialItems={items} />
        </main>
      </div>
    </div>
  );
}
