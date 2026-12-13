import { Metadata } from 'next';
import { createClient } from '@/utils/supabase/server';
import { cookies } from 'next/headers';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import RecipeDetailClient from '@/components/RecipeDetailClient';
import type { Product, Recipe } from '@/types';
import { createAdminClient } from '@/utils/supabase/admin';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export type RecipeNotFoundReason = 'missing' | 'pending' | 'rejected';

async function getRecipeWithSellers(slug: string): Promise<{
  recipe: Recipe | null;
  notFoundReason: RecipeNotFoundReason | null;
  sellerProducts: Product[];
  recipeRating: { avg_rating: number; review_count: number } | null;
  shopRatings: Record<string, { avg_rating: number; review_count: number }>;
}> {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data, error } = await supabase
      .from('recipes_db')
      .select('*, recipe_ingredients(*, ingredients(*))')
      .eq('slug', slug)
      .maybeSingle();

    if (error || !data) {
      // Distinguish "does not exist" from "pending approval" without leaking any pending content
      let reason: RecipeNotFoundReason = 'missing';
      const admin = createAdminClient();
      if (admin) {
        const { data: statusRow } = await admin
          .from('recipes_db')
          .select('status')
          .eq('slug', slug)
          .maybeSingle();
        if (statusRow?.status === 'pending') reason = 'pending';
        else if (statusRow?.status === 'rejected') reason = 'rejected';
      }
      return {
        recipe: null,
        notFoundReason: reason,
        sellerProducts: [],
        recipeRating: null,
        shopRatings: {},
      };
    }

    const recipe = data as Recipe;

    const [{ data: productsData }, { data: recRating }] = await Promise.all([
      supabase
        .from('products')
        .select('*, shops!inner(id, name, slug, city, province, status, is_open, holiday_mode)')
        .eq('recipe_id', Number(recipe.id))
        .eq('status', 'active')
        .eq('shops.status', 'approved')
        .eq('shops.is_open', true)
        .eq('shops.holiday_mode', false)
        .order('price', { ascending: true }),
      supabase
        .from('v_recipe_average_rating')
        .select('avg_rating, review_count')
        .eq('recipe_id', Number(recipe.id))
        .maybeSingle(),
    ]);

    const sellerProducts = (productsData as Product[]) || [];
    const shopRatings: Record<string, { avg_rating: number; review_count: number }> = {};

    const shopIds = Array.from(new Set(sellerProducts.map((p) => p.shop_id)));
    if (shopIds.length > 0) {
      const { data: sRatings } = await supabase
        .from('v_shop_average_rating')
        .select('shop_id, avg_rating, review_count')
        .in('shop_id', shopIds);

      for (const row of (sRatings as Array<{ shop_id: string; avg_rating: number; review_count: number }>) || []) {
        shopRatings[row.shop_id] = {
          avg_rating: Number(row.avg_rating),
          review_count: Number(row.review_count),
        };
      }
    }

    return {
      recipe,
      notFoundReason: null,
      sellerProducts,
      recipeRating: recRating
        ? { avg_rating: Number(recRating.avg_rating), review_count: Number(recRating.review_count) }
        : null,
      shopRatings,
    };
  } catch (err) {
    console.error('Error fetching recipe from Supabase:', err);
    return {
      recipe: null,
      notFoundReason: 'missing',
      sellerProducts: [],
      recipeRating: null,
      shopRatings: {},
    };
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const { recipe } = await getRecipeWithSellers(slug);

  if (!recipe) {
    return { title: 'Resep Tidak Ditemukan | Enaknyo' };
  }

  return {
    title: `${recipe.title} - Resep Khas ${recipe.region} | Enaknyo`,
    description: recipe.description,
    openGraph: {
      title: `${recipe.title} - Enaknyo`,
      description: recipe.description,
      images: [{ url: recipe.image_url, width: 800, height: 600, alt: recipe.title }],
    },
  };
}

export default async function RecipePage({ params }: PageProps) {
  const { slug } = await params;
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const [{ recipe, notFoundReason, sellerProducts, recipeRating, shopRatings }, { data: authData }] =
    await Promise.all([getRecipeWithSellers(slug), supabase.auth.getUser()]);

  let canSellRecipe = false;
  if (authData?.user && recipe?.id) {
    const { data: ownShop } = await supabase
      .from('shops')
      .select('id, status')
      .eq('owner_id', authData.user.id)
      .maybeSingle();
    canSellRecipe = ownShop?.status === 'approved';
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <RecipeDetailClient
            recipe={recipe}
            slug={slug}
            notFoundReason={notFoundReason}
            sellerProducts={sellerProducts}
            recipeRating={recipeRating}
            shopRatings={shopRatings}
            canSellRecipe={canSellRecipe}
          />
        </main>
      </div>
    </div>
  );
}
