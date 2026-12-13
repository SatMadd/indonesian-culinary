'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import type { ShopReview } from '@/types';

export async function confirmDeliveryReceivedAction(shopOrderId: string) {
  try {
    const { supabase, user } = await requireUser();
    const id = z.string().uuid('ID pesanan toko tidak valid').parse(shopOrderId);
    const { data, error } = await supabase.rpc('confirm_order_received', {
      p_shop_order_id: id,
      p_actor_id: user.id,
    });
    if (error) {
      console.error('confirmDeliveryReceivedAction: completion RPC failed:', error);
      return { error: error.message || 'Pesanan belum dapat diselesaikan karena data pengiriman atau ledger belum lengkap.' };
    }

    const orderId = (data as { order_id?: string } | null)?.order_id;
    if (orderId) revalidatePath(`/orders/${orderId}`);
    revalidatePath('/orders');
    revalidatePath('/shop/dashboard/orders');
    revalidatePath('/shop/dashboard/earnings');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengonfirmasi penerimaan pesanan.' };
  }
}

const ReviewInputSchema = z.object({
  orderId: z.string().uuid(),
  shopOrderId: z.string().uuid(),
  orderItemId: z.string().uuid(),
  productId: z.string().uuid(),
  shopId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  shopRating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(3, 'Ulasan minimal 3 karakter').max(1000),
});

export async function submitOrderItemReviewAction(rawInput: z.infer<typeof ReviewInputSchema>) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = ReviewInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Data ulasan tidak valid.' };
    }

    const input = parsed.data;

    const { data: review, error } = await supabase.rpc('submit_verified_order_review', {
      p_order_item_id: input.orderItemId,
      p_rating: input.rating,
      p_shop_rating: input.shopRating,
      p_comment: input.comment,
      p_actor_id: user.id,
    });
    if (error) {
      if (error.code === '23505') {
        return { error: 'Anda sudah memberikan ulasan untuk item ini.' };
      }
      console.error('submitOrderItemReviewAction: review RPC failed:', error);
      return { error: error.message };
    }

    revalidatePath(`/orders/${input.orderId}`);
    revalidatePath('/shops');
    return { success: true, review: review as ShopReview };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menyimpan ulasan.' };
  }
}
