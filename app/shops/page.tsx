import Link from 'next/link';
import Image from 'next/image';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { INDONESIAN_PROVINCES } from '@/lib/constants/indonesia';
import type { Shop } from '@/types';
import { Store, MapPin, Search, Star } from 'lucide-react';

interface ShopsPageProps {
  searchParams: Promise<{ q?: string; province?: string; open?: string }>;
}

export default async function ShopsDirectoryPage({ searchParams }: ShopsPageProps) {
  const sp = await searchParams;
  const q = (sp.q || '').trim();
  const province = (sp.province || '').trim();
  const onlyOpen = sp.open === '1';

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  let query = supabase
    .from('shops')
    .select('*')
    .eq('status', 'approved')
    .order('created_at', { ascending: false });

  if (q) {
    query = query.or(`name.ilike.%${q}%,city.ilike.%${q}%,description.ilike.%${q}%`);
  }
  if (province) {
    query = query.eq('province', province);
  }
  if (onlyOpen) {
    query = query.eq('is_open', true).eq('holiday_mode', false);
  }

  const [{ data: shops }, { data: shopRatingsData }] = await Promise.all([
    query,
    supabase.from('v_shop_average_rating').select('shop_id, avg_rating, review_count'),
  ]);
  const shopList = (shops as Shop[]) ?? [];
  const ratingMap: Record<string, { avg_rating: number; review_count: number }> = {};
  for (const r of (shopRatingsData as Array<{ shop_id: string; avg_rating: number; review_count: number }>) ?? []) {
    ratingMap[r.shop_id] = { avg_rating: Number(r.avg_rating), review_count: Number(r.review_count) };
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <div className="w-full max-w-5xl mx-auto py-6 flex flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border">
              <div>
                <h1 className="text-2xl font-semibold font-display text-ink">
                  Direktori Toko Meal-Kit Nusantara
                </h1>
                <p className="text-xs text-ink-muted">
                  Temukan toko mitra terverifikasi di seluruh Indonesia yang menyediakan paket bahan masakan segar.
                </p>
              </div>
              <Link
                href="/shop/register"
                className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
              >
                Buka Toko Mitra
              </Link>
            </div>

            {/* Filter Form */}
            <form method="GET" className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  name="q"
                  defaultValue={q}
                  placeholder="Cari nama toko atau kota..."
                  className="w-full h-9 pl-9 pr-3 rounded-xl border border-border bg-bg text-xs text-ink"
                />
              </div>

              <select
                name="province"
                defaultValue={province}
                className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
              >
                <option value="">Semua Provinsi</option>
                {INDONESIAN_PROVINCES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink cursor-pointer">
                <input type="checkbox" name="open" value="1" defaultChecked={onlyOpen} className="accent-primary" />
                <span>Hanya yang Buka</span>
              </label>

              <button
                type="submit"
                className="px-4 h-9 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 cursor-pointer"
              >
                Terapkan
              </button>
              {(q || province || onlyOpen) && (
                <Link href="/shops" className="text-xs font-bold text-accent hover:underline">
                  Reset
                </Link>
              )}
            </form>

            {/* Shop Cards */}
            {shopList.length === 0 ? (
              <div className="bg-surface border border-border rounded-2xl p-10 text-center flex flex-col items-center gap-3">
                <Store className="w-10 h-10 text-ink-muted" />
                <p className="text-sm font-bold text-ink">Belum Ada Toko yang Cocok</p>
                <p className="text-xs text-ink-muted">
                  Coba ubah filter provinsi atau kata kunci pencarian Anda.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {shopList.map((shop) => (
                  <Link
                    key={shop.id}
                    href={`/shops/${shop.slug}`}
                    className="group bg-surface border border-border hover:border-primary rounded-2xl overflow-hidden flex flex-col transition-all"
                  >
                    <div className="relative h-28 bg-surface-muted">
                      {shop.banner_url ? (
                        <Image src={shop.banner_url} alt={shop.name} fill className="object-cover" />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-r from-primary/20 to-secondary/20" />
                      )}
                      <span
                        className={`absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          shop.is_open && !shop.holiday_mode
                            ? 'bg-primary text-white'
                            : 'bg-accent text-white'
                        }`}
                      >
                        {shop.holiday_mode ? 'Libur' : shop.is_open ? 'Buka' : 'Tutup'}
                      </span>
                    </div>

                    <div className="p-4 flex flex-col gap-2 flex-1">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center font-bold flex-shrink-0 overflow-hidden relative border border-border">
                          {shop.logo_url ? (
                            <Image src={shop.logo_url} alt={shop.name} fill className="object-cover" />
                          ) : (
                            <Store className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <h2 className="text-sm font-bold text-ink truncate group-hover:text-primary">
                            {shop.name}
                          </h2>
                          <p className="text-[11px] text-ink-muted flex items-center gap-1 truncate">
                            <MapPin className="w-3 h-3 text-secondary flex-shrink-0" />
                            <span>
                              {shop.city}, {shop.province}
                            </span>
                          </p>
                        </div>
                      </div>
                      <p className="text-xs text-ink-muted line-clamp-2">{shop.description}</p>
                      <div className="mt-auto pt-2 flex items-center gap-1 text-[11px] font-mono text-ink-muted">
                        <Star className="w-3.5 h-3.5 text-secondary fill-secondary" />
                        <span className="font-bold text-ink">
                          {(ratingMap[shop.id]?.avg_rating ?? 5).toFixed(1)}
                        </span>
                        <span>({ratingMap[shop.id]?.review_count ?? 0} ulasan)</span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
