import { requireApprovedShop } from '@/lib/auth/guards';
import type { Product, Recipe } from '@/types';
import ProductsManagerClient from './ProductsManagerClient';

export default async function ShopProductsPage() {
  const { supabase, shop } = await requireApprovedShop();

  const [{ data: products }, { data: recipes }] = await Promise.all([
    supabase
      .from('products')
      .select('*, recipes_db(id, title, slug, image_url), product_images(*)')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false }),
    supabase
      .from('recipes_db')
      .select('*, recipe_ingredients(*, ingredients(*))')
      .eq('status', 'approved')
      .order('title', { ascending: true }),
  ]);

  return (
    <ProductsManagerClient
      shopId={shop.id}
      ownerId={shop.owner_id}
      initialProducts={(products as Product[]) ?? []}
      approvedRecipes={(recipes as Recipe[]) ?? []}
    />
  );
}
