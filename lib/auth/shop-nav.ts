import type { ShopStatus } from '@/lib/state-machines';
import type { UserRole } from '@/types';

export interface MinimalShopNavInfo {
  id: string;
  slug: string;
  status: ShopStatus;
  name?: string;
}

export interface ShopNavState {
  primaryLabel: string | null;
  primaryHref: string | null;
  secondaryLabel: string | null;
  secondaryHref: string | null;
  tone: 'primary' | 'warning' | 'danger' | 'muted';
  badge: string | null;
  suspendedNotice: string | null;
}

export function getShopNavState(
  role: UserRole,
  shop: MinimalShopNavInfo | null,
): ShopNavState {
  if (!shop) {
    if (role === 'admin') {
      return {
        primaryLabel: null,
        primaryHref: null,
        secondaryLabel: null,
        secondaryHref: null,
        tone: 'muted',
        badge: null,
        suspendedNotice: null,
      };
    }
    return {
      primaryLabel: 'Buka Toko',
      primaryHref: '/shop/register',
      secondaryLabel: null,
      secondaryHref: null,
      tone: 'primary',
      badge: null,
      suspendedNotice: null,
    };
  }

  switch (shop.status) {
    case 'pending':
      return {
        primaryLabel: 'Status Toko',
        primaryHref: '/shop/status',
        secondaryLabel: null,
        secondaryHref: null,
        tone: 'warning',
        badge: 'Menunggu',
        suspendedNotice: null,
      };
    case 'rejected':
      return {
        primaryLabel: 'Ajukan Ulang',
        primaryHref: '/shop/register',
        secondaryLabel: 'Status Toko',
        secondaryHref: '/shop/status',
        tone: 'danger',
        badge: 'Ditolak',
        suspendedNotice: null,
      };
    case 'approved':
      return {
        primaryLabel: 'Dashboard Toko',
        primaryHref: '/shop/dashboard',
        secondaryLabel: 'Halaman Toko',
        secondaryHref: `/shops/${shop.slug}`,
        tone: 'primary',
        badge: null,
        suspendedNotice: null,
      };
    case 'suspended':
      return {
        primaryLabel: 'Dashboard Toko',
        primaryHref: '/shop/dashboard',
        secondaryLabel: 'Status Toko',
        secondaryHref: '/shop/status',
        tone: 'danger',
        badge: 'Ditangguhkan',
        suspendedNotice: 'Toko ditangguhkan — mode baca saja',
      };
    case 'closed':
      return {
        primaryLabel: 'Buka Toko',
        primaryHref: '/shop/status',
        secondaryLabel: null,
        secondaryHref: null,
        tone: 'muted',
        badge: 'Ditutup',
        suspendedNotice: null,
      };
  }
}
