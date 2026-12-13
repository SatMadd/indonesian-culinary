'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import { writeAuditLog } from '@/lib/audit';
import { createNotification } from '@/lib/notifications';
import {
  assertTransition,
  SHOP_ORDER_TRANSITIONS,
  type ShopOrderStatus,
} from '@/lib/state-machines';

export async function confirmDeliveryReceivedAction(shopOrderId: string) {
  try {
    const { supabase, user } = await requireUser();
    const id = z.string().uuid('ID pesanan toko tidak valid').parse(shopOrderId);

    const { data: so } = await supabase
      .from('shop_orders')
      .select('id, order_id, shop_id, status, orders!inner(user_id, order_number), shops!inner(owner_id, name)')
      .eq('id', id)
      .maybeSingle();

    if (!so) return { error: 'Pesanan tidak ditemukan.' };

    const orderInfo = so.orders as unknown as { user_id: string; order_number: string };
    const shopInfo = so.shops as unknown as { owner_id: string; name: string };

    if (orderInfo.user_id !== user.id) {
      return { error: 'Anda tidak berwenang mengonfirmasi pesanan ini.' };
    }

    assertTransition(
      SHOP_ORDER_TRANSITIONS,
      so.status as ShopOrderStatus,
      'completed',
      'pesanan toko',
    );

    const now = new Date().toISOString();
    const { error } = await supabase
      .from('shop_orders')
      .update({ status: 'completed', completed_at: now })
      .eq('id', id);

    if (error) return { error: error.message };

    // Settle shop earnings into payout_ledger
    const { error: settleErr } = await supabase.rpc('settle_shop_order', {
      p_shop_order_id: id,
      p_actor_id: user.id,
    });
    if (settleErr) {
      console.error('settle_shop_order failed:', settleErr.message);
    }

    const { data: shipment } = await supabase
      .from('shipments')
      .select('id')
      .eq('shop_order_id', id)
      .maybeSingle();

    if (shipment) {
      await supabase
        .from('shipments')
        .update({ status: 'delivered', delivered_at: now })
        .eq('id', shipment.id);

      await supabase.from('shipment_events').insert([
        {
          shipment_id: shipment.id,
          status: 'completed',
          description: 'Pesanan telah diterima dan dikonfirmasi selesai oleh pembeli.',
        },
      ]);
    }

    await writeAuditLog({
      actorId: user.id,
      action: 'shop_order.completed_by_customer',
      entity: 'shop_orders',
      entityId: id,
      beforeData: { status: so.status },
      afterData: { status: 'completed', completed_at: now },
    });

    await createNotification({
      userId: shopInfo.owner_id,
      title: 'Pesanan Selesai & Dana Masuk Saldo',
      message: `Pembeli mengonfirmasi pesanan ${orderInfo.order_number} dari ${shopInfo.name}. Pendapatan bersih telah dicatat di buku besar.`,
      type: 'success',
      link: '/shop/dashboard/earnings',
    });

    revalidatePath(`/orders/${so.order_id}`);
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

    // Verify completed purchase ownership
    const { data: item } = await supabase
      .from('order_items')
      .select('id, product_id, shop_orders!inner(id, shop_id, status, orders!inner(user_id))')
      .eq('id', input.orderItemId)
      .maybeSingle();

    if (!item) return { error: 'Item pesanan tidak ditemukan.' };
    const so = item.shop_orders as unknown as {
      id: string;
      shop_id: string;
      status: string;
      orders: { user_id: string };
    };

    if (so.orders.user_id !== user.id) {
      return { error: 'Hanya pembeli terverifikasi yang dapat memberikan ulasan.' };
    }
    if (so.status !== 'completed') {
      return { error: 'Ulasan hanya dapat diberikan setelah pesanan selesai.' };
    }

    const { data: inserted, error } = await supabase
      .from('shop_reviews')
      .insert([
        {
          shop_id: input.shopId,
          user_id: user.id,
          product_id: input.productId,
          shop_order_id: input.shopOrderId,
          order_item_id: input.orderItemId,
          rating: input.rating,
          shop_rating: input.shopRating,
          comment: input.comment,
        },
      ])
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        return { error: 'Anda sudah memberikan ulasan untuk item ini.' };
      }
      return { error: error.message };
    }

    await writeAuditLog({
      actorId: user.id,
      action: 'review.submitted',
      entity: 'shop_reviews',
      entityId: inserted.id,
      afterData: {
        product_id: input.productId,
        shop_id: input.shopId,
        rating: input.rating,
        shop_rating: input.shopRating,
      },
    });

    revalidatePath(`/orders/${input.orderId}`);
    revalidatePath('/shops');
    return { success: true, review: inserted };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menyimpan ulasan.' };
  }
}
