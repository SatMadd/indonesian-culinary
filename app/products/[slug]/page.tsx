import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import ProductDetailClient from '@/components/ProductDetailClient';
import type { Product, ShopReview } from '@/types';

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { data: productData } = await supabase
    .from('products')
    .select(
      '*, shops(*), recipes_db(*, recipe_ingredients(*, ingredients(*))), product_images(*)',
    )
    .eq('slug', slug)
    .maybeSingle();

  if (!productData) {
    notFound();
  }

  const product = productData as Product;

  const [{ data: prodRating }, { data: shopRating }, { data: reviews }] = await Promise.all([
    supabase
      .from('v_product_average_rating')
      .select('avg_rating, review_count')
      .eq('product_id', product.id)
      .maybeSingle(),
    supabase
      .from('v_shop_average_rating')
      .select('avg_rating, review_count')
      .eq('shop_id', product.shop_id)
      .maybeSingle(),
    supabase
      .from('shop_reviews')
      .select('*')
      .eq('product_id', product.id)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <ProductDetailClient
            product={product}
            productRating={
              prodRating
                ? { avg_rating: Number(prodRating.avg_rating), review_count: Number(prodRating.review_count) }
                : null
            }
            shopRating={
              shopRating
                ? { avg_rating: Number(shopRating.avg_rating), review_count: Number(shopRating.review_count) }
                : null
            }
            reviews={(reviews as ShopReview[]) ?? []}
          />
        </main>
      </div>
    </div>
  );
}
