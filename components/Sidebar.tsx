'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import {
  BookMarked,
  ChevronRight,
  Heart,
  Sparkles,
  Store,
  ShoppingCart,
  Package,
  ShieldCheck,
  BarChart3,
  PlusCircle,
  AlertTriangle,
} from 'lucide-react';
import { getShopNavState, type MinimalShopNavInfo } from '@/lib/auth/shop-nav';
import type { Recipe, UserRole } from '@/types';

export default function Sidebar() {
  const [user, setUser] = useState<{ id: string } | null>(null);
  const [role, setRole] = useState<UserRole>('customer');
  const [ownShop, setOwnShop] = useState<MinimalShopNavInfo | null>(null);
  const [favorites, setFavorites] = useState<Recipe[]>([]);
  const [hasError, setHasError] = useState(false);
  const supabase = useMemo(() => createClient(), []);

  const userRef = useRef<{ id: string } | null>(null);

  const loadFavorites = useCallback(
    async (currentUser: { id: string } | null) => {
      if (!currentUser) {
        setFavorites([]);
        setHasError(false);
        return;
      }

      setHasError(false);
      try {
        const [{ data: profile }, { data: shopData }, { data: userFavs, error: favsError }] = await Promise.all([
          supabase.from('profiles').select('role').eq('id', currentUser.id).maybeSingle(),
          supabase.from('shops').select('id, slug, status, name').eq('owner_id', currentUser.id).maybeSingle(),
          supabase.from('favorites').select('recipe_id').eq('user_id', currentUser.id),
        ]);

        setRole((profile?.role as UserRole) || 'customer');
        setOwnShop((shopData as MinimalShopNavInfo | null) ?? null);

        if (favsError) {
          console.error('Failed to load DB favorites:', favsError);
          setHasError(true);
          return;
        }

        if (userFavs && userFavs.length > 0) {
          const favRecipeIds = userFavs.map((f: { recipe_id: number }) => Number(f.recipe_id));
          const { data: dbRecipes, error: dbRecipesError } = await supabase
            .from('recipes_db')
            .select('*')
            .in('id', favRecipeIds)
            .eq('status', 'approved');

          if (dbRecipesError) {
            console.error('Failed to load DB recipes:', dbRecipesError);
            setHasError(true);
            return;
          }

          setFavorites((dbRecipes as Recipe[]) || []);
        } else {
          setFavorites([]);
        }
      } catch (e) {
        console.error('Failed to load DB favorites:', e);
        setHasError(true);
      }
    },
    [supabase],
  );

  useEffect(() => {
    const checkUserAndFavs = async () => {
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();
      const mapped = currentUser ? { id: currentUser.id } : null;
      userRef.current = mapped;
      setUser(mapped);
      loadFavorites(mapped);
    };

    checkUserAndFavs();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event: unknown, session: { user?: { id: string } } | null) => {
      const mapped = session?.user ? { id: session.user.id } : null;
      userRef.current = mapped;
      setUser(mapped);
      if (!mapped) {
        setRole('customer');
        setOwnShop(null);
      }
      loadFavorites(mapped);
    });

    const handleFavChange = () => {
      loadFavorites(userRef.current);
    };
    window.addEventListener('favorites-updated', handleFavChange);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener('favorites-updated', handleFavChange);
    };
  }, [supabase, loadFavorites]);

  return (
    <aside className="fixed left-0 top-[56px] bottom-0 z-40 w-[175px] border-r border-border bg-surface p-4 hidden md:flex flex-col gap-3.5 overflow-y-auto transition-colors">
      {/* Public Links */}
      <Link
        href="/"
        className="flex items-center justify-between text-ink hover:text-primary transition-colors group"
      >
        <div className="flex items-center gap-2">
          <BookMarked className="w-4 h-4 text-ink-muted group-hover:text-primary" />
          <span className="text-xs font-semibold uppercase tracking-wider">Menu Utama</span>
        </div>
        <ChevronRight className="w-4 h-4 text-border group-hover:text-primary transition-transform group-hover:translate-x-0.5" />
      </Link>

      <Link
        href="/shops"
        className="flex items-center justify-between text-ink hover:text-primary transition-colors group"
      >
        <div className="flex items-center gap-2">
          <Store className="w-4 h-4 text-ink-muted group-hover:text-primary" />
          <span className="text-xs font-semibold uppercase tracking-wider">Jelajahi Toko</span>
        </div>
        <ChevronRight className="w-4 h-4 text-border group-hover:text-primary transition-transform group-hover:translate-x-0.5" />
      </Link>

      {/* Customer & Authenticated Links */}
      {user && (
        <>
          <div className="h-[1px] bg-border my-0.5" />
          <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
            Aktivitas Saya
          </span>

          <Link
            href="/cart"
            className="flex items-center justify-between text-ink hover:text-primary transition-colors group"
          >
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-ink-muted group-hover:text-primary" />
              <span className="text-xs font-semibold">Keranjang</span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-border group-hover:text-primary" />
          </Link>

          <Link
            href="/orders"
            className="flex items-center justify-between text-ink hover:text-primary transition-colors group"
          >
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-ink-muted group-hover:text-primary" />
              <span className="text-xs font-semibold">Pesanan Saya</span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-border group-hover:text-primary" />
          </Link>

          <Link
            href="/my-recipes"
            className="flex items-center justify-between text-ink hover:text-primary transition-colors group"
          >
            <div className="flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-ink-muted group-hover:text-primary" />
              <span className="text-xs font-semibold">Resep Saya</span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-border group-hover:text-primary" />
          </Link>
        </>
      )}

      {/* Shop Navigation derived from role & real shop status */}
      {user && (() => {
        const shopNav = getShopNavState(role, ownShop);
        if (!shopNav.primaryLabel || !shopNav.primaryHref) return null;
        return (
          <>
            <div className="h-[1px] bg-border my-0.5" />
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                Toko Saya
              </span>
              {shopNav.badge && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                    shopNav.tone === 'danger'
                      ? 'bg-accent/15 text-accent'
                      : shopNav.tone === 'warning'
                      ? 'bg-secondary/15 text-secondary'
                      : 'bg-surface-muted text-ink-muted'
                  }`}
                >
                  {shopNav.badge}
                </span>
              )}
            </div>

            {shopNav.suspendedNotice && (
              <div className="p-2 rounded-lg bg-accent/10 border border-accent/25 text-[10px] text-accent font-semibold flex items-start gap-1.5 leading-snug">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                <span>{shopNav.suspendedNotice}</span>
              </div>
            )}

            <Link
              href={shopNav.primaryHref}
              className={`flex items-center justify-between transition-colors group ${
                shopNav.tone === 'danger'
                  ? 'text-accent hover:text-accent/80'
                  : 'text-ink hover:text-primary'
              }`}
            >
              <div className="flex items-center gap-2">
                {ownShop ? (
                  <Store className="w-4 h-4 text-primary" />
                ) : (
                  <PlusCircle className="w-4 h-4 text-primary" />
                )}
                <span className="text-xs font-bold">{shopNav.primaryLabel}</span>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-border group-hover:text-primary" />
            </Link>

            {shopNav.secondaryLabel && shopNav.secondaryHref && (
              <Link
                href={shopNav.secondaryHref}
                className="flex items-center justify-between text-ink-muted hover:text-primary transition-colors group"
              >
                <div className="flex items-center gap-2">
                  <Store className="w-3.5 h-3.5" />
                  <span className="text-xs font-semibold">{shopNav.secondaryLabel}</span>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-border group-hover:text-primary" />
              </Link>
            )}
          </>
        );
      })()}

      {/* Admin Links */}
      {user && role === 'admin' && (
        <>
          <div className="h-[1px] bg-border my-0.5" />
          <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
            Administrasi
          </span>
          <Link
            href="/admin"
            className="flex items-center justify-between text-ink hover:text-primary transition-colors group"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary" />
              <span className="text-xs font-bold">Panel Admin</span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-border group-hover:text-primary" />
          </Link>
          <Link
            href="/admin/analytics"
            className="flex items-center justify-between text-ink hover:text-primary transition-colors group"
          >
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-secondary" />
              <span className="text-xs font-semibold">Analitik</span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-border group-hover:text-primary" />
          </Link>
        </>
      )}

      <div className="h-[1px] bg-border my-0.5" />

      {/* Collection Section */}
      {!user ? (
        <div className="rounded-xl border border-border bg-surface-muted p-3 flex flex-col gap-2 hover:border-primary transition-colors">
          <div className="flex items-center gap-1.5 text-xs font-bold text-accent">
            <Heart className="w-3.5 h-3.5 fill-current" />
            <span>Koleksi Resep</span>
          </div>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Untuk menyimpan resep favorit dan berbelanja meal-kit, silakan{' '}
            <Link href="/login" className="text-primary font-bold hover:underline">
              masuk atau daftar.
            </Link>
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-accent">
            <Heart className="w-3.5 h-3.5 fill-current" />
            <span>Koleksi Saya ({favorites.length})</span>
          </div>

          {hasError ? (
            <p className="text-[11px] leading-relaxed text-accent font-semibold italic">
              Gagal memuat koleksi
            </p>
          ) : favorites.length === 0 ? (
            <p className="text-[11px] leading-relaxed text-ink-muted italic">
              Belum ada resep yang disimpan. Klik ikon hati pada resep untuk menyimpan!
            </p>
          ) : (
            <div className="flex flex-col gap-1 max-h-[240px] overflow-y-auto pr-1">
              {favorites.map((recipe) => (
                <Link
                  key={recipe.slug}
                  href={`/recipes/${recipe.slug}`}
                  className="group flex flex-col gap-0.5 p-1.5 rounded-xl hover:bg-surface-muted text-[11px] font-medium text-ink-muted hover:text-ink transition-all border border-transparent hover:border-border"
                >
                  <span className="truncate block font-semibold text-ink group-hover:text-primary">
                    {recipe.title}
                  </span>
                  <span className="text-[9px] text-ink-muted font-normal">{recipe.region}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-auto rounded-xl border border-border bg-surface-muted p-3 flex flex-col gap-1.5">
        <div className="flex items-center gap-1 text-[10px] font-bold text-secondary">
          <Sparkles className="w-3 h-3 fill-current" />
          <span>Pasar Meal-Kit Nusantara</span>
        </div>
        <p className="text-[9px] leading-relaxed text-ink-muted">
          Masak hidangan otentik Indonesia dengan bahan terukur dari toko terpercaya!
        </p>
      </div>
    </aside>
  );
}
