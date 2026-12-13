'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Package,
  ChefHat,
  Settings,
  CreditCard,
  Truck,
  ClipboardList,
  BarChart3,
  Wallet,
} from 'lucide-react';

const NAV_ITEMS = [
  { href: '/shop/dashboard', label: 'Ringkasan', icon: LayoutDashboard, exact: true },
  { href: '/shop/dashboard/products', label: 'Produk', icon: Package },
  { href: '/shop/dashboard/orders', label: 'Pesanan', icon: ClipboardList },
  { href: '/shop/dashboard/earnings', label: 'Pendapatan', icon: Wallet },
  { href: '/shop/dashboard/recipes', label: 'Resep Saya', icon: ChefHat },
  { href: '/shop/dashboard/settings', label: 'Pengaturan Toko', icon: Settings },
  { href: '/shop/dashboard/payment', label: 'Pembayaran', icon: CreditCard },
  { href: '/shop/dashboard/shipping', label: 'Pengiriman', icon: Truck },
  { href: '/shop/dashboard/analytics', label: 'Analitik', icon: BarChart3 },
];

export default function ShopDashboardNav({ shopName }: { shopName: string }) {
  const pathname = usePathname();

  return (
    <div className="flex flex-col gap-4 pb-4 border-b border-border">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
            Dashboard Mitra Toko
          </span>
          <h1 className="text-2xl font-semibold font-display text-ink">{shopName}</h1>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {NAV_ITEMS.map((item) => {
          const isActive = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                isActive
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface border-border text-ink-muted hover:text-ink hover:border-primary'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
