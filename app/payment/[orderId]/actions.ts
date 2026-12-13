'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  assertTransition,
  ORDER_PAYMENT_TRANSITIONS,
  type OrderPaymentStatus,
} from '@/lib/state-machines';

const ConfirmSchema = z.object({
  orderId: z.string().uuid('ID pesanan tidak valid'),
  phoneNumber: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{8,20}$/, 'Nomor HP e-wallet tidak valid')
    .optional()
    .or(z.literal('')),
});

export async function confirmMockPaymentAction(rawInput: z.infer<typeof ConfirmSchema>) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = ConfirmSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Data pembayaran tidak valid.' };
    }

    const limit = checkRateLimit(`pay:${user.id}`, 10, 60_000);
    if (!limit.allowed) {
      return { error: `Terlalu banyak percobaan pembayaran. Coba lagi dalam ${limit.retryAfterSec} detik.` };
    }

    const { orderId, phoneNumber } = parsed.data;

    // Call atomic, idempotent Postgres RPC
    const { data, error } = await supabase.rpc('confirm_mock_payment_checked', {
      p_order_id: orderId,
      p_actor_id: user.id,
      p_phone_number: phoneNumber || null,
    });

    if (error) {
      return { error: error.message };
    }

    revalidatePath('/cart');
    revalidatePath('/orders');
    revalidatePath(`/orders/${orderId}`);
    revalidatePath(`/payment/${orderId}`);
    revalidatePath('/shop/dashboard/orders');

    return {
      success: true,
      alreadyPaid: Boolean((data as { already_paid?: boolean } | null)?.already_paid),
    };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal memproses pembayaran.' };
  }
}

export async function simulatePaymentFailureAction(orderId: string) {
  try {
    const { supabase, user } = await requireUser();
    const id = z.string().uuid().parse(orderId);

    const { data: order } = await supabase
      .from('orders')
      .select('id, user_id, payment_status')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!order) return { error: 'Pesanan tidak ditemukan.' };
    assertTransition(
      ORDER_PAYMENT_TRANSITIONS,
      order.payment_status as OrderPaymentStatus,
      'failed',
      'pembayaran',
    );

    const { error } = await supabase.rpc('set_mock_payment_outcome', {
      p_order_id: id,
      p_outcome: 'failed',
      p_actor_id: user.id,
    });
    if (error) {
      console.error('simulatePaymentFailureAction: payment outcome RPC failed:', error);
      return { error: error.message || 'Status pembayaran dan audit gagal diperbarui.' };
    }

    revalidatePath(`/payment/${id}`);
    revalidatePath(`/orders/${id}`);
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mensimulasikan kegagalan.' };
  }
}

export async function simulatePaymentExpireAction(orderId: string) {
  try {
    const { supabase, user } = await requireUser();
    const id = z.string().uuid().parse(orderId);

    const { data: order } = await supabase
      .from('orders')
      .select('id, user_id, payment_status')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!order) return { error: 'Pesanan tidak ditemukan.' };
    assertTransition(
      ORDER_PAYMENT_TRANSITIONS,
      order.payment_status as OrderPaymentStatus,
      'expired',
      'pembayaran',
    );

    const { error } = await supabase.rpc('set_mock_payment_outcome', {
      p_order_id: id,
      p_outcome: 'expired',
      p_actor_id: user.id,
    });
    if (error) {
      console.error('simulatePaymentExpireAction: payment outcome RPC failed:', error);
      return { error: error.message || 'Status pembayaran dan audit gagal diperbarui.' };
    }

    revalidatePath(`/payment/${id}`);
    revalidatePath(`/orders/${id}`);
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mensimulasikan kedaluwarsa.' };
  }
}
