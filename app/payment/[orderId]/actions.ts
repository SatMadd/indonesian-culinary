'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import { writeAuditLog } from '@/lib/audit';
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
    const { data, error } = await supabase.rpc('confirm_mock_payment', {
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

    await supabase.from('orders').update({ payment_status: 'failed' }).eq('id', id);
    await supabase
      .from('payments')
      .update({ status: 'failed', failure_reason: 'Simulasi kegagalan pembayaran oleh pengguna' })
      .eq('order_id', id);

    await writeAuditLog({
      actorId: user.id,
      action: 'payment.mock_failed',
      entity: 'orders',
      entityId: id,
      beforeData: { payment_status: order.payment_status },
      afterData: { payment_status: 'failed' },
    });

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

    await supabase.from('orders').update({ payment_status: 'expired' }).eq('id', id);
    await supabase.from('payments').update({ status: 'expired' }).eq('order_id', id);
    await supabase
      .from('shop_orders')
      .update({ status: 'cancelled' })
      .eq('order_id', id)
      .eq('status', 'awaiting_payment');

    await writeAuditLog({
      actorId: user.id,
      action: 'order.mock_expired',
      entity: 'orders',
      entityId: id,
      beforeData: { payment_status: order.payment_status },
      afterData: { payment_status: 'expired' },
    });

    revalidatePath(`/payment/${id}`);
    revalidatePath(`/orders/${id}`);
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mensimulasikan kedaluwarsa.' };
  }
}
