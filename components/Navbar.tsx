'use client';

import { useState, useEffect, useMemo, useSyncExternalStore, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import {
  Search,
  Plus,
  LogOut,
  Sun,
  Moon,
  Laptop,
  Bell,
  ShoppingCart,
  Store,
  ShieldCheck,
  CheckCheck,
  Menu,
  X,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { getShopNavState, type MinimalShopNavInfo } from '@/lib/auth/shop-nav';
import type { Notification, UserRole } from '@/types';

function SearchFormInner({
  initialQuery,
  activeTab,
  onSubmitted,
}: {
  initialQuery: string;
  activeTab: string;
  onSubmitted?: () => void;
}) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState(initialQuery);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (activeTab === 'kit') params.set('tab', 'kit');
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    const qs = params.toString();
    router.push(qs ? `/?${qs}` : '/');
    onSubmitted?.();
  };

  return (
    <form onSubmit={handleSearchSubmit} className="relative w-full">
      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
      <input
        type="text"
        placeholder="Cari resep, meal-kit, wilayah..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        className="w-full h-9 pl-10 pr-4 rounded-xl border border-border bg-bg text-sm placeholder-ink-muted focus:outline-none focus:border-primary focus:bg-surface transition-all text-ink"
      />
    </form>
  );
}

function SearchForm({ onSubmitted }: { onSubmitted?: () => void }) {
  const searchParams = useSearchParams();
  const q = searchParams.get('q') || '';
  const tab = searchParams.get('tab') || '';
  return <SearchFormInner key={`${tab}:${q}`} initialQuery={q} activeTab={tab} onSubmitted={onSubmitted} />;
}

export default function Navbar() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const [user, setUser] = useState<{ id: string; email?: string | null } | null>(null);
  const [role, setRole] = useState<UserRole>('customer');
  const [ownShop, setOwnShop] = useState<MinimalShopNavInfo | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cartCount, setCartCount] = useState(0);

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const shopNav = getShopNavState(role, ownShop);

  useEffect(() => {
    const loadUserContext = async (currentUser: { id: string; email?: string | null } | null) => {
      if (!currentUser) {
        setRole('customer');
        setOwnShop(null);
        setNotifications([]);
        setCartCount(0);
        return;
      }

      const [{ data: profile }, { data: shopData }, { data: notifs }, { data: cart }] = await Promise.all([
        supabase.from('profiles').select('role').eq('id', currentUser.id).maybeSingle(),
        supabase.from('shops').select('id, slug, status, name').eq('owner_id', currentUser.id).maybeSingle(),
        supabase
          .from('notifications')
          .select('*')
          .eq('user_id', currentUser.id)
          .order('created_at', { ascending: false })
          .limit(12),
        supabase.from('carts').select('id').eq('user_id', currentUser.id).maybeSingle(),
      ]);

      setRole((profile?.role as UserRole) || 'customer');
      setOwnShop((shopData as MinimalShopNavInfo | null) ?? null);
      setNotifications((notifs as Notification[]) || []);

      if (cart?.id) {
        const { data: items } = await supabase
          .from('cart_items')
          .select('quantity')
          .eq('cart_id', cart.id);
        const totalQty = (items || []).reduce(
          (sum: number, item: { quantity: number }) => sum + (item.quantity || 0),
          0,
        );
        setCartCount(totalQty);
      } else {
        setCartCount(0);
      }
    };

    const init = async () => {
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();
      const mapped = currentUser ? { id: currentUser.id, email: currentUser.email } : null;
      setUser(mapped);
      await loadUserContext(mapped);
    };
    init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event: unknown, session: { user?: { id: string; email?: string | null } } | null) => {
        const mapped = session?.user ? { id: session.user.id, email: session.user.email } : null;
        setUser(mapped);
        loadUserContext(mapped);
      },
    );

    const handleCartUpdated = async () => {
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();
      if (!currentUser) {
        setCartCount(0);
        return;
      }
      const { data: cart } = await supabase
        .from('carts')
        .select('id')
        .eq('user_id', currentUser.id)
        .maybeSingle();
      if (cart?.id) {
        const { data: items } = await supabase
          .from('cart_items')
          .select('quantity')
          .eq('cart_id', cart.id);
        setCartCount(
          (items || []).reduce((sum: number, item: { quantity: number }) => sum + (item.quantity || 0), 0),
        );
      } else {
        setCartCount(0);
      }
    };

    window.addEventListener('cart-updated', handleCartUpdated);
    return () => {
      subscription.unsubscribe();
      window.removeEventListener('cart-updated', handleCartUpdated);
    };
  }, [supabase]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setMobileMenuOpen(false);
    router.push('/');
    router.refresh();
  };

  const handleMarkAsRead = async (notif: Notification) => {
    if (!notif.is_read) {
      await supabase.from('notifications').update({ is_read: true }).eq('id', notif.id);
      setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n)));
    }
    setNotifOpen(false);
    if (notif.link) {
      router.push(notif.link);
    }
  };

  const handleMarkAllRead = async () => {
    if (!user || unreadCount === 0) return;
    await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('is_read', false);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const cycleTheme = () => {
    if (theme === 'system') setTheme('light');
    else if (theme === 'light') setTheme('dark');
    else setTheme('system');
  };

  const renderThemeIcon = () => {
    if (!mounted) return <Laptop className="w-4.5 h-4.5 opacity-0" />;
    if (theme === 'light') return <Sun className="w-4.5 h-4.5" />;
    if (theme === 'dark') return <Moon className="w-4.5 h-4.5" />;
    return <Laptop className="w-4.5 h-4.5" />;
  };

  const getThemeTitle = () => {
    if (theme === 'light') return 'Mode Terang (Klik untuk Gelap)';
    if (theme === 'dark') return 'Mode Gelap (Klik untuk Sistem)';
    return 'Mode Sistem (Klik untuk Terang)';
  };

  return (
    <>
      <nav className="fixed top-0 left-0 right-0 z-50 h-[56px] border-b border-border bg-surface/85 backdrop-blur-md px-4 md:px-6 flex items-center justify-between gap-3 transition-colors">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="md:hidden p-2 text-ink-muted hover:text-primary rounded-xl hover:bg-surface-muted cursor-pointer"
            aria-label="Menu Navigasi"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <Link href="/" className="flex items-center gap-2 flex-shrink-0">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-white font-bold text-lg">
              E
            </div>
            <span
              className="font-semibold text-xl tracking-tight text-ink"
              style={{ fontFamily: "'Fraunces', serif" }}
            >
              Enaknyo
            </span>
          </Link>
        </div>

        <div className="hidden lg:block w-[420px]">
          <Suspense fallback={<div className="w-full h-9 rounded-xl bg-surface-muted border border-border animate-pulse" />}>
            <SearchForm />
          </Suspense>
        </div>

        <div className="flex items-center gap-2 md:gap-3">
          {user && shopNav.primaryLabel && shopNav.primaryHref && (
            <Link
              href={shopNav.primaryHref}
              title={shopNav.suspendedNotice || shopNav.primaryLabel}
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 h-9 rounded-xl border text-xs font-bold transition-colors ${
                shopNav.tone === 'danger'
                  ? 'border-accent/40 bg-accent/10 text-accent hover:border-accent'
                  : shopNav.tone === 'warning'
                  ? 'border-secondary/40 bg-secondary/10 text-secondary hover:border-secondary'
                  : 'border-border bg-surface-muted hover:border-primary text-ink'
              }`}
            >
              <Store className="w-3.5 h-3.5 text-primary" />
              <span>{shopNav.primaryLabel}</span>
              {shopNav.badge && (
                <span className="px-1.5 py-0.5 rounded text-[9px] uppercase bg-background/80">
                  {shopNav.badge}
                </span>
              )}
            </Link>
          )}

          {user && shopNav.secondaryLabel && shopNav.secondaryHref && (
            <Link
              href={shopNav.secondaryHref}
              className="hidden xl:inline-flex items-center gap-1.5 px-3 h-9 rounded-xl border border-border bg-surface-muted hover:border-primary text-xs font-semibold text-ink-muted hover:text-ink transition-colors"
            >
              <span>{shopNav.secondaryLabel}</span>
            </Link>
          )}

          {user && role === 'admin' && (
            <Link
              href="/admin"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 h-9 rounded-xl border border-border bg-surface-muted hover:border-primary text-xs font-bold text-ink transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-primary" />
              <span>Admin</span>
            </Link>
          )}

          {user && (
            <Link
              href="/cart"
              className="relative p-2 text-ink-muted hover:text-primary hover:bg-surface-muted rounded-xl transition-all"
              title="Keranjang Belanja"
              aria-label="Keranjang Belanja"
            >
              <ShoppingCart className="w-4.5 h-4.5" />
              {cartCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-accent text-white text-[10px] font-bold flex items-center justify-center">
                  {cartCount > 99 ? '99+' : cartCount}
                </span>
              )}
            </Link>
          )}

          {user && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative p-2 text-ink-muted hover:text-primary hover:bg-surface-muted rounded-xl transition-all cursor-pointer"
                title="Notifikasi"
                aria-label="Notifikasi"
              >
                <Bell className="w-4.5 h-4.5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto rounded-2xl border border-border bg-surface shadow-xl p-3 flex flex-col gap-2 z-50">
                  <div className="flex items-center justify-between pb-2 border-b border-border">
                    <span className="text-xs font-bold text-ink">Notifikasi ({unreadCount})</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCheck className="w-3 h-3" />
                        Tandai dibaca
                      </button>
                    )}
                  </div>

                  {notifications.length === 0 ? (
                    <p className="text-xs text-ink-muted py-4 text-center">Belum ada notifikasi.</p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {notifications.map((notif) => (
                        <button
                          key={notif.id}
                          type="button"
                          onClick={() => handleMarkAsRead(notif)}
                          className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                            notif.is_read
                              ? 'bg-surface border-transparent hover:bg-surface-muted'
                              : 'bg-primary/5 border-primary/20 hover:bg-primary/10'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-ink">{notif.title}</span>
                            {!notif.is_read && <span className="w-2 h-2 rounded-full bg-primary flex-shrink-0" />}
                          </div>
                          <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">{notif.message}</p>
                          <span className="text-[10px] text-ink-muted/70 mt-1 block">
                            {new Date(notif.created_at).toLocaleDateString('id-ID')}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <button
            onClick={cycleTheme}
            className="p-2 text-ink-muted hover:text-primary hover:bg-surface-muted rounded-xl transition-all cursor-pointer"
            title={mounted ? getThemeTitle() : 'Ubah Tema'}
            aria-label="Toggle Theme"
          >
            {renderThemeIcon()}
          </button>

          {user ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-ink-muted hidden xl:inline">
                {user.email?.split('@')[0]}
              </span>
              <button
                onClick={handleLogout}
                className="p-2 text-ink-muted hover:text-accent hover:bg-surface-muted rounded-xl transition-all cursor-pointer"
                title="Keluar"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs md:text-sm">
              <Link href="/login" className="text-ink-muted hover:text-primary font-medium transition-colors px-2">
                Masuk
              </Link>
              <Link
                href="/register"
                className="px-3 py-1.5 rounded-xl border border-border text-ink hover:border-primary hover:text-primary font-medium transition-all"
              >
                Daftar
              </Link>
            </div>
          )}

          <Link
            href="/write"
            className="flex items-center gap-1.5 px-3 md:px-4 h-9 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs md:text-sm font-semibold transition-all active:scale-[0.98]"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Tulis Resep</span>
          </Link>
        </div>
      </nav>

      {/* Responsive Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-x-0 top-[56px] z-40 md:hidden bg-surface border-b border-border shadow-xl p-4 flex flex-col gap-3">
          <Suspense fallback={null}>
            <SearchForm onSubmitted={() => setMobileMenuOpen(false)} />
          </Suspense>

          <div className="grid grid-cols-2 gap-2 text-xs font-bold">
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className="p-2.5 rounded-xl bg-surface-muted border border-border text-ink"
            >
              Menu Utama
            </Link>
            <Link
              href="/shops"
              onClick={() => setMobileMenuOpen(false)}
              className="p-2.5 rounded-xl bg-surface-muted border border-border text-ink"
            >
              Jelajahi Toko
            </Link>

            {user && (
              <>
                <Link
                  href="/cart"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2.5 rounded-xl bg-surface-muted border border-border text-ink"
                >
                  Keranjang ({cartCount})
                </Link>
                <Link
                  href="/orders"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2.5 rounded-xl bg-surface-muted border border-border text-ink"
                >
                  Pesanan Saya
                </Link>
                <Link
                  href="/my-recipes"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2.5 rounded-xl bg-surface-muted border border-border text-ink"
                >
                  Resep Saya
                </Link>
                {shopNav.primaryLabel && shopNav.primaryHref && (
                  <Link
                    href={shopNav.primaryHref}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`p-2.5 rounded-xl border ${
                      shopNav.tone === 'danger'
                        ? 'bg-accent/10 border-accent/30 text-accent'
                        : 'bg-primary/10 border-primary/30 text-primary'
                    }`}
                  >
                    {shopNav.primaryLabel}
                    {shopNav.badge ? ` (${shopNav.badge})` : ''}
                  </Link>
                )}
                {shopNav.secondaryLabel && shopNav.secondaryHref && (
                  <Link
                    href={shopNav.secondaryHref}
                    onClick={() => setMobileMenuOpen(false)}
                    className="p-2.5 rounded-xl bg-surface-muted border border-border text-ink"
                  >
                    {shopNav.secondaryLabel}
                  </Link>
                )}
                {role === 'admin' && (
                  <>
                    <Link
                      href="/admin"
                      onClick={() => setMobileMenuOpen(false)}
                      className="p-2.5 rounded-xl bg-primary/10 border border-primary/30 text-primary"
                    >
                      Panel Admin
                    </Link>
                    <Link
                      href="/admin/analytics"
                      onClick={() => setMobileMenuOpen(false)}
                      className="p-2.5 rounded-xl bg-surface-muted border border-border text-ink"
                    >
                      Analitik Admin
                    </Link>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
