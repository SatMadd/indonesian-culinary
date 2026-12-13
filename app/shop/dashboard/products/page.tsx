import { requireShopAccess } from '@/lib/auth/guards';
import type { Product, Recipe } from '@/types';
import ProductsManagerClient from './ProductsManagerClient';

export default async function ShopProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ recipeId?: string; create?: string }>;
}) {
  const { supabase, shop, isSuspended } = await requireShopAccess();
  const sp = await searchParams;
  const initialRecipeId = sp.recipeId ? Number(sp.recipeId) || undefined : undefined;
  const openCreate = sp.create === '1' || Boolean(initialRecipeId);

  const [{ data: products }, { data: recipes }, { data: paySettings }, { data: shipSettings }] =
    await Promise.all([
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
      supabase
        .from('shop_payment_settings')
        .select('payout_bank_name, payout_account_number')
        .eq('shop_id', shop.id)
        .maybeSingle(),
      supabase
        .from('shipping_settings')
        .select('enabled_couriers')
        .eq('shop_id', shop.id)
        .maybeSingle(),
    ]);

  const missingPrerequisites: string[] = [];
  if (!paySettings?.payout_bank_name?.trim() || !paySettings?.payout_account_number?.trim()) {
    missingPrerequisites.push('rekening pencairan (Pembayaran)');
  }
  if (!Array.isArray(shipSettings?.enabled_couriers) || shipSettings.enabled_couriers.length === 0) {
    missingPrerequisites.push('minimal 1 kurir pengiriman (Pengiriman)');
  }

  return (
    <ProductsManagerClient
      shopId={shop.id}
      ownerId={shop.owner_id}
      initialProducts={(products as Product[]) ?? []}
      approvedRecipes={(recipes as Recipe[]) ?? []}
      canActivateProducts={missingPrerequisites.length === 0}
      missingPrerequisites={missingPrerequisites}
      initialRecipeId={initialRecipeId}
      openCreate={openCreate}
      isSuspended={isSuspended}
    />
  );
}
