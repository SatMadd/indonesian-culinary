'use client';

import { useState, useEffect, useMemo, Suspense, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import Hero from '@/components/Hero';
import RecipeCard from '@/components/RecipeCard';
import ProductCard, { type RatingSummary } from '@/components/ProductCard';
import SearchFilters from '@/components/SearchFilters';
import {
  fetchHomepageRecipes,
  hasActiveFilters,
  PAGE_SIZE,
  type HomepageFilters,
} from '@/lib/recipes/homepage-query';
import { INDONESIAN_PROVINCES } from '@/lib/constants/indonesia';
import type { Product, Recipe, Shop } from '@/types';
import {
  ChefHat,
  ArrowRight,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ShoppingBag,
} from 'lucide-react';

function buildPageUrl(searchParams: URLSearchParams, page: number): string {
  const params = new URLSearchParams(searchParams.toString());
  if (page <= 1) {
    params.delete('page');
  } else {
    params.set('page', String(page));
  }
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}

function HomepageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = searchParams.get('tab') === 'kit' ? 'kit' : 'resep';

  const searchQuery = searchParams.get('q') || '';
  const selectedRegion = searchParams.get('region') || '';
  const selectedDifficulty = searchParams.get('difficulty') || '';
  const selectedCategory = searchParams.get('category') || '';
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);

  // Kit filters
  const kitShopId = searchParams.get('shop') || '';
  const kitType = searchParams.get('kit_type') || '';
  const kitProvince = searchParams.get('province') || '';
  const minPrice = searchParams.get('minPrice') || '';
  const maxPrice = searchParams.get('maxPrice') || '';

  const filters: HomepageFilters = useMemo(
    () => ({ searchQuery, selectedRegion, selectedDifficulty, selectedCategory }),
    [searchQuery, selectedRegion, selectedDifficulty, selectedCategory],
  );

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [products, setProducts] = useState<Product[]>([]);
  const [productRatings, setProductRatings] = useState<Record<string, RatingSummary>>({});
  const [shopsList, setShopsList] = useState<Pick<Shop, 'id' | 'name' | 'city'>[]>([]);
  const [loading, setLoading] = useState(true);
  const supabase = useMemo(() => createClient(), []);

  const filtersActive = hasActiveFilters(filters);

  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      setLoading(true);
      try {
        if (activeTab === 'resep') {
          const { data, count, error } = await fetchHomepageRecipes(supabase, filters, page);
          if (cancelled) return;
          if (error || !data) {
            setRecipes([]);
            setTotalCount(0);
          } else {
            setRecipes(data);
            setTotalCount(count);
          }
        } else {
          // Load approved shops for filter dropdown
          const { data: shopsData } = await supabase
            .from('shops')
            .select('id, name, city')
            .eq('status', 'approved')
            .eq('is_open', true)
            .eq('holiday_mode', false)
            .order('name', { ascending: true });

          if (!cancelled && shopsData) {
            setShopsList(shopsData as Pick<Shop, 'id' | 'name' | 'city'>[]);
          }

          let prodQuery = supabase
            .from('products')
            .select(
              '*, shops!inner(id, name, slug, city, province, status, is_open, holiday_mode), recipes_db(id, title, slug, image_url), product_images(*)',
            )
            .eq('status', 'active')
            .eq('shops.status', 'approved')
            .eq('shops.is_open', true)
            .eq('shops.holiday_mode', false)
            .order('created_at', { ascending: false })
            .limit(40);

          if (searchQuery.trim()) {
            const q = `%${searchQuery.trim().replace(/[%_\\,]/g, (m) => `\\${m}`)}%`;
            prodQuery = prodQuery.or(`title.ilike.${q},description.ilike.${q}`);
          }
          if (kitShopId) {
            prodQuery = prodQuery.eq('shop_id', kitShopId);
          }
          if (kitType === 'raw' || kitType === 'half_cooked') {
            prodQuery = prodQuery.eq('kit_type', kitType);
          }
          if (kitProvince) {
            prodQuery = prodQuery.eq('shops.province', kitProvince);
          }
          if (minPrice && Number(minPrice) > 0) {
            prodQuery = prodQuery.gte('price', Number(minPrice));
          }
          if (maxPrice && Number(maxPrice) > 0) {
            prodQuery = prodQuery.lte('price', Number(maxPrice));
          }

          const { data: prodData } = await prodQuery;
          if (!cancelled) {
            const list = (prodData as Product[]) || [];
            setProducts(list);
            if (list.length > 0) {
              const { data: ratingsData } = await supabase
                .from('v_product_average_rating')
                .select('product_id, avg_rating, review_count')
                .in('product_id', list.map((p) => p.id));
              if (!cancelled && ratingsData) {
                const map: Record<string, RatingSummary> = {};
                for (const row of ratingsData as Array<{ product_id: string; avg_rating: number; review_count: number }>) {
                  map[row.product_id] = {
                    avg_rating: Number(row.avg_rating),
                    review_count: Number(row.review_count),
                  };
                }
                setProductRatings(map);
              }
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Error loading homepage:', err);
          setRecipes([]);
          setProducts([]);
          setTotalCount(0);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadData();
    return () => {
      cancelled = true;
    };
  }, [
    supabase,
    activeTab,
    filters,
    page,
    searchQuery,
    kitShopId,
    kitType,
    kitProvince,
    minPrice,
    maxPrice,
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const isFirstPage = page <= 1;
  const isLastPage = page >= totalPages;
  const showPagination = totalCount > PAGE_SIZE;

  const buildUrl = useCallback(
    (targetPage: number) => buildPageUrl(searchParams, targetPage),
    [searchParams],
  );

  const updateKitFilter = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', 'kit');
    if (value) params.set(key, value);
    else params.delete(key);
    router.push(`/?${params.toString()}`);
  };

  const categoriesList = [
    { name: 'Masakan Jawa', value: 'jawa' },
    { name: 'Masakan Padang', value: 'padang' },
    { name: 'Masakan Sunda', value: 'sunda' },
    { name: 'Masakan Betawi', value: 'betawi' },
    { name: 'Kue & Jajanan', value: 'kue' },
    { name: 'Lauk Pauk', value: 'lauk pauk' },
    { name: 'Sayuran', value: 'sayuran' },
    { name: 'Seafood', value: 'seafood' },
  ];

  return (
    <div className="flex flex-col gap-8 w-full max-w-5xl mx-auto py-6">
      <Hero />

      {/* Mode Switcher: Resep Nusantara vs Beli Kit */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-border rounded-2xl p-3">
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
              activeTab === 'resep'
                ? 'bg-primary text-white'
                : 'bg-surface-muted text-ink-muted hover:text-ink'
            }`}
          >
            <ChefHat className="w-4 h-4" />
            <span>Resep Nusantara</span>
          </Link>
          <Link
            href="/?tab=kit"
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
              activeTab === 'kit'
                ? 'bg-primary text-white'
                : 'bg-surface-muted text-ink-muted hover:text-ink'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Beli Kit</span>
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/shops"
            className="px-3 py-2 rounded-xl border border-border bg-surface-muted text-xs font-bold text-ink hover:border-primary"
          >
            Jelajahi Toko
          </Link>
          <Link
            href="/shop/register"
            className="px-3 py-2 rounded-xl border border-primary text-xs font-bold text-primary hover:bg-primary/10"
          >
            Buka Toko
          </Link>
        </div>
      </div>

      {activeTab === 'resep' ? (
        <>
          <SearchFilters
            currentRegion={selectedRegion}
            currentDifficulty={selectedDifficulty}
            currentSearch={searchQuery}
          />

          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-secondary" />
              <h2 className="text-lg font-medium font-display text-ink tracking-tight">
                Kategori Pilihan
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {categoriesList.map((cat) => {
                const isActive = selectedCategory.toLowerCase() === cat.value.toLowerCase();
                return (
                  <Link
                    key={cat.name}
                    href={isActive ? '/' : `/?category=${encodeURIComponent(cat.value)}`}
                    className={`flex items-center justify-center h-14 rounded-xl text-xs font-bold transition-all duration-300 cursor-pointer border ${
                      isActive
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface hover:border-primary border-border text-ink'
                    }`}
                  >
                    <span>{cat.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ChefHat className="w-5 h-5 text-secondary" />
                <h2 className="text-lg font-medium font-display text-ink tracking-tight">
                  {filtersActive ? 'Hasil Pencarian' : 'Katalog Resep Nusantara'}
                </h2>
              </div>
              {filtersActive && (
                <Link
                  href="/"
                  className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
                >
                  <span>Lihat Semua</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>

            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5">
                {[...Array(8)].map((_, i) => (
                  <div
                    key={i}
                    className="w-full h-[150px] rounded-xl bg-surface-muted animate-pulse border border-border"
                  />
                ))}
              </div>
            ) : recipes.length === 0 ? (
              <div className="w-full text-center py-12 bg-surface rounded-2xl border border-border p-8 flex flex-col items-center gap-3">
                <p className="text-sm text-ink-muted font-medium leading-relaxed">
                  Belum ada resep yang tersedia atau cocok dengan filter Anda di database.
                </p>
                <Link
                  href={filtersActive ? '/' : '/write'}
                  className="px-4 py-2 rounded-xl bg-primary text-white hover:bg-primary/90 text-xs font-bold transition-colors"
                >
                  {filtersActive ? 'Kembali ke Semua Resep' : 'Tulis Resep Pertama'}
                </Link>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5">
                  {recipes.map((recipe) => (
                    <RecipeCard key={recipe.slug} recipe={recipe} />
                  ))}
                </div>

                {showPagination && (
                  <div className="flex items-center justify-center gap-3 pt-2">
                    {isFirstPage ? (
                      <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border border-border bg-surface text-ink-muted opacity-50 cursor-not-allowed">
                        <ChevronLeft className="w-3.5 h-3.5" />
                        Sebelumnya
                      </span>
                    ) : (
                      <Link
                        href={buildUrl(page - 1)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border bg-surface border-border text-ink hover:border-primary"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        Sebelumnya
                      </Link>
                    )}

                    {isLastPage ? (
                      <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border border-border bg-surface text-ink-muted opacity-50 cursor-not-allowed">
                        Selanjutnya
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    ) : (
                      <Link
                        href={buildUrl(page + 1)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border bg-primary text-white border-primary hover:bg-primary/90"
                      >
                        Selanjutnya
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        /* Beli Kit Tab */
        <div className="flex flex-col gap-6">
          <div className="bg-surface border border-border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select
              value={kitShopId}
              onChange={(e) => updateKitFilter('shop', e.target.value)}
              className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
            >
              <option value="">Semua Toko</option>
              {shopsList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.city})
                </option>
              ))}
            </select>

            <select
              value={kitType}
              onChange={(e) => updateKitFilter('kit_type', e.target.value)}
              className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
            >
              <option value="">Semua Tipe Kit</option>
              <option value="raw">Bahan Segar Mentah</option>
              <option value="half_cooked">Setengah Matang</option>
            </select>

            <select
              value={kitProvince}
              onChange={(e) => updateKitFilter('province', e.target.value)}
              className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
            >
              <option value="">Semua Provinsi</option>
              {INDONESIAN_PROVINCES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <input
              type="number"
              placeholder="Harga Min (Rp)"
              value={minPrice}
              onChange={(e) => updateKitFilter('minPrice', e.target.value)}
              className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink font-mono"
            />

            <input
              type="number"
              placeholder="Harga Maks (Rp)"
              value={maxPrice}
              onChange={(e) => updateKitFilter('maxPrice', e.target.value)}
              className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink font-mono"
            />
          </div>

          <div className="flex items-center justify-between">
            <h2 className="text-lg font-medium font-display text-ink">
              Katalog Meal-Kit Tersedia ({products.length})
            </h2>
            {(kitShopId || kitType || kitProvince || minPrice || maxPrice || searchQuery) && (
              <Link href="/?tab=kit" className="text-xs font-bold text-accent hover:underline">
                Reset Filter Kit
              </Link>
            )}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5">
              {[...Array(8)].map((_, i) => (
                <div
                  key={i}
                  className="w-full h-[220px] rounded-2xl bg-surface-muted animate-pulse border border-border"
                />
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="bg-surface border border-border rounded-2xl p-10 text-center flex flex-col items-center gap-3">
              <ShoppingBag className="w-10 h-10 text-ink-muted" />
              <p className="text-sm font-bold text-ink">Belum Ada Paket Meal-Kit yang Cocok</p>
              <p className="text-xs text-ink-muted">
                Coba ubah filter toko, tipe kit, provinsi, atau rentang harga.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  rating={productRatings[product.id]}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Home() {
  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />

      <div className="flex flex-1 pt-[56px]">
        <Sidebar />

        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <Suspense
            fallback={
              <div className="w-full flex items-center justify-center py-24">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
              </div>
            }
          >
            <HomepageContent />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
