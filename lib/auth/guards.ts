import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import type { Profile, Shop, UserRole } from '@/types';

export interface AuthContext {
  supabase: ReturnType<typeof createClient>;
  user: { id: string; email?: string | null } | null;
  profile: Profile | null;
}

export async function getAuthContext(): Promise<AuthContext> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { supabase, user: null, profile: null };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  return {
    supabase,
    user: { id: user.id, email: user.email },
    profile: (profile as Profile | null) ?? null,
  };
}

export async function requireUser() {
  const ctx = await getAuthContext();
  if (!ctx.user) {
    throw new Error('Silakan masuk terlebih dahulu.');
  }
  if (ctx.profile?.is_suspended) {
    throw new Error(
      `Akun Anda sedang ditangguhkan${ctx.profile.suspended_reason ? `: ${ctx.profile.suspended_reason}` : '.'}`,
    );
  }
  return {
    supabase: ctx.supabase,
    user: ctx.user,
    profile: ctx.profile,
  };
}

export async function requireRole(allowedRoles: UserRole[]) {
  const ctx = await requireUser();
  const role: UserRole = (ctx.profile?.role as UserRole) ?? 'customer';
  if (!allowedRoles.includes(role)) {
    throw new Error('Anda tidak memiliki izin untuk melakukan tindakan ini.');
  }
  return { ...ctx, role };
}

export async function requireShopAccess(): Promise<{
  supabase: ReturnType<typeof createClient>;
  user: { id: string; email?: string | null };
  profile: Profile | null;
  shop: Shop;
  isSuspended: boolean;
}> {
  const ctx = await requireUser();
  const { data: shop, error } = await ctx.supabase
    .from('shops')
    .select('*')
    .eq('owner_id', ctx.user.id)
    .maybeSingle();

  if (error || !shop) {
    throw new Error('Toko Anda belum terdaftar.');
  }

  if (shop.status !== 'approved' && shop.status !== 'suspended') {
    throw new Error(`Toko Anda berstatus "${shop.status}" dan belum dapat mengakses dashboard.`);
  }

  return {
    supabase: ctx.supabase,
    user: ctx.user,
    profile: ctx.profile,
    shop: shop as Shop,
    isSuspended: shop.status === 'suspended',
  };
}

export async function requireApprovedShop(): Promise<{
  supabase: ReturnType<typeof createClient>;
  user: { id: string; email?: string | null };
  profile: Profile | null;
  shop: Shop;
}> {
  const access = await requireShopAccess();

  if (access.shop.status !== 'approved') {
    if (access.shop.status === 'suspended') {
      throw new Error(
        `Toko Anda sedang ditangguhkan (mode baca saja)${access.shop.suspension_reason ? `: ${access.shop.suspension_reason}` : '.'}`,
      );
    }
    throw new Error(`Toko Anda berstatus "${access.shop.status}" dan belum dapat beroperasi.`);
  }

  return {
    supabase: access.supabase,
    user: access.user,
    profile: access.profile,
    shop: access.shop,
  };
}
