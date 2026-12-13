'use server';

import { revalidatePath } from 'next/cache';
import { requireApprovedShop } from '@/lib/auth/guards';

export async function requestShopPayoutAction() {
  try {
    const { supabase, user, shop } = await requireApprovedShop();

    const { data, error } = await supabase.rpc('request_shop_payout', {
      p_shop_id: shop.id,
      p_actor_id: user.id,
    });

    if (error) {
      return { error: error.message };
    }

    revalidatePath('/shop/dashboard/earnings');
    revalidatePath('/admin');
    return {
      success: true,
      amount: Number((data as { amount?: number } | null)?.amount || 0),
    };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengajukan pencairan dana.' };
  }
}
