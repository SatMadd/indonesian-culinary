import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import ProductCard, { type RatingSummary } from '@/components/ProductCard';
import type { Product, Shop } from '@/types';
import { MapPin, Phone, Store, ArrowLeft, Star, Plus, Settings, LayoutDashboard } from 'lucide-react';

export default async function ShopDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const [{ data: shopData }, { data: authData }] = await Promise.all([
    supabase
      .from('shops')
      .select('*')
      .eq('slug', slug)
      .eq('status', 'approved')
      .maybeSingle(),
    supabase.auth.getUser(),
  ]);

  if (!shopData) {
    notFound();
  }

  const shop = shopData as Shop;
  const isOwner = Boolean(authData?.user && authData.user.id === shop.owner_id);

  const [{ data: productsData }, { data: shopRating }] = await Promise.all([
    supabase
      .from('products')
      .select('*, shops(id, name, slug, city, province), recipes_db(id, title, slug, image_url), product_images(*)')
      .eq('shop_id', shop.id)
      .eq('status', 'active')
      .order('created_at', { ascending: false }),
    supabase
      .from('v_shop_average_rating')
      .select('avg_rating, review_count')
      .eq('shop_id', shop.id)
      .maybeSingle(),
  ]);

  const products = (productsData as Product[]) ?? [];
  const productRatings: Record<string, RatingSummary> = {};
  if (products.length > 0) {
    const { data: prData } = await supabase
      .from('v_product_average_rating')
      .select('product_id, avg_rating, review_count')
      .in('product_id', products.map((p) => p.id));
    for (const row of (prData as Array<{ product_id: string; avg_rating: number; review_count: number }>) ?? []) {
      productRatings[row.product_id] = {
        avg_rating: Number(row.avg_rating),
        review_count: Number(row.review_count),
      };
    }
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <div className="w-full max-w-5xl mx-auto py-6 flex flex-col gap-6">
            <Link
              href="/shops"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-muted hover:text-primary self-start"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Semua Toko</span>
            </Link>

            {/* Shop Profile Header */}
            <div className="bg-surface border border-border rounded-2xl overflow-hidden">
              <div className="relative h-40 bg-surface-muted">
                {shop.banner_url ? (
                  <Image src={shop.banner_url} alt={shop.name} fill className="object-cover" />
                ) : (
                  <div className="w-full h-full bg-gradient-to-r from-primary/25 to-secondary/25" />
                )}
              </div>

              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-4">
                  <div className="w-16 h-16 rounded-2xl bg-primary/15 text-primary flex items-center justify-center border border-border relative overflow-hidden flex-shrink-0">
                    {shop.logo_url ? (
                      <Image src={shop.logo_url} alt={shop.name} fill className="object-cover" />
                    ) : (
                      <Store className="w-7 h-7" />
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h1 className="text-xl font-semibold font-display text-ink">{shop.name}</h1>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          shop.is_open && !shop.holiday_mode
                            ? 'bg-primary/15 text-primary'
                            : 'bg-accent/15 text-accent'
                        }`}
                      >
                        {shop.holiday_mode ? 'Mode Libur' : shop.is_open ? 'Buka' : 'Tutup'}
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted max-w-xl">{shop.description}</p>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-ink-muted mt-1">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-secondary" />
                        {shop.city}, {shop.province}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-secondary" />
                        {shop.phone}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono font-bold text-ink">
                        <Star className="w-3.5 h-3.5 text-secondary fill-secondary" />
                        {Number(shopRating?.avg_rating ?? 5).toFixed(1)} ({Number(shopRating?.review_count ?? 0)} ulasan)
                      </span>
                    </div>
                  </div>
                </div>

                {isOwner && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/shop/dashboard/products?create=1"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Produk</span>
                    </Link>
                    <Link
                      href="/shop/dashboard/settings"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-surface-muted text-ink text-xs font-bold hover:border-primary"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>Edit Toko</span>
                    </Link>
                    <Link
                      href="/shop/dashboard"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-surface-muted text-ink text-xs font-bold hover:border-primary"
                    >
                      <LayoutDashboard className="w-3.5 h-3.5" />
                      <span>Dashboard</span>
                    </Link>
                  </div>
                )}
              </div>
            </div>

            {/* Active Products */}
            <div className="flex flex-col gap-4">
              <h2 className="text-lg font-semibold font-display text-ink">
                Katalog Meal-Kit ({products.length})
              </h2>

              {products.length === 0 ? (
                <div className="bg-surface border border-border rounded-2xl p-10 text-center flex flex-col items-center gap-3">
                  <p className="text-sm font-bold text-ink">
                    {isOwner
                      ? 'Toko Anda Belum Memiliki Produk Aktif'
                      : 'Toko ini belum memiliki produk meal-kit aktif saat ini.'}
                  </p>
                  {isOwner && (
                    <>
                      <p className="text-xs text-ink-muted max-w-md">
                        Pilih resep Nusantara terkurasi dan atur harga, stok, serta varian porsi untuk mulai berjualan.
                      </p>
                      <Link
                        href="/shop/dashboard/products?create=1"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Tambah Produk Pertama</span>
                      </Link>
                    </>
                  )}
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
          </div>
        </main>
      </div>
    </div>
  );
}
