'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireApprovedShop } from '@/lib/auth/guards';
import { COURIER_OPTIONS, type CourierCode } from '@/lib/constants/indonesia';
import { firstRelation } from '@/lib/data/relations';
import {
  assertTransition,
  getNextCourierSimulationStage,
  SHOP_ORDER_TRANSITIONS,
  type ShopOrderStatus,
} from '@/lib/state-machines';

const allowedCourierIds = COURIER_OPTIONS.map((c) => c.id) as [string, ...string[]];

const UpdateStatusSchema = z.object({
  shopOrderId: z.string().uuid('ID pesanan toko tidak valid'),
  nextStatus: z.enum(['confirmed', 'packed', 'shipped', 'delivered', 'cancelled']),
  trackingNumber: z.string().trim().max(80).optional(),
  courier: z.enum(allowedCourierIds).optional(),
  reason: z.string().trim().max(500).optional(),
});

export async function updateShopOrderStatusAction(rawInput: z.infer<typeof UpdateStatusSchema>) {
  try {
    const { supabase, user, shop } = await requireApprovedShop();
    const parsed = UpdateStatusSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Input status tidak valid.' };
    }

    const { shopOrderId, nextStatus, trackingNumber, courier, reason } = parsed.data;

    if (nextStatus === 'shipped' && (!trackingNumber || trackingNumber.length < 4)) {
      return { error: 'Nomor resi wajib diisi minimal 4 karakter saat mengirim pesanan.' };
    }

    const { data: so, error: soError } = await supabase
      .from('shop_orders')
      .select('id, order_id, shop_id, status, courier, orders!inner(user_id, order_number), shipments(id)')
      .eq('id', shopOrderId)
      .eq('shop_id', shop.id)
      .maybeSingle();

    if (soError) {
      console.error('updateShopOrderStatusAction: gagal membaca shop order:', soError);
      return { error: 'Gagal membaca data pesanan toko.' };
    }
    if (!so) return { error: 'Pesanan toko tidak ditemukan.' };

    const shipment = firstRelation(
      so.shipments as unknown as { id: string } | Array<{ id: string }> | null,
    );

    // Cancelling a paid/confirmed/packed order triggers mock refund + stock restoration via RPC
    if (nextStatus === 'cancelled') {
      if (!reason || reason.trim().length < 3) {
        return { error: 'Alasan penolakan/pembatalan wajib diisi minimal 3 karakter.' };
      }

      if (['paid', 'confirmed', 'packed'].includes(so.status)) {
        const { error: rpcErr } = await supabase.rpc('cancel_paid_shop_order_checked', {
          p_shop_order_id: shopOrderId,
          p_reason: reason.trim(),
          p_actor_id: user.id,
        });
        if (rpcErr) return { error: rpcErr.message };

        revalidatePath('/shop/dashboard/orders');
        revalidatePath('/shop/dashboard');
        revalidatePath('/orders');
        revalidatePath(`/orders/${so.order_id}`);
        return { success: true, finalStatus: 'refunded' as const };
      }
    }

    const effectiveCourier = (courier as CourierCode | undefined) || so.courier;
    if (!['confirmed', 'packed', 'shipped'].includes(nextStatus)) {
      return { error: 'Status ini hanya dapat diperbarui melalui alur pengiriman.' };
    }
    if (!shipment) return { error: 'Data pengiriman untuk pesanan ini tidak ditemukan.' };

    assertTransition(
      SHOP_ORDER_TRANSITIONS,
      so.status as ShopOrderStatus,
      nextStatus as ShopOrderStatus,
      'pesanan toko',
    );

    const { error: transitionError } = await supabase.rpc('update_shop_fulfillment', {
      p_shop_order_id: shopOrderId,
      p_next_status: nextStatus,
      p_tracking_number: trackingNumber || null,
      p_courier: effectiveCourier,
      p_actor_id: user.id,
    });
    if (transitionError) {
      console.error('updateShopOrderStatusAction: fulfillment RPC failed:', transitionError);
      return { error: transitionError.message || 'Gagal memperbarui status dan data pengiriman pesanan.' };
    }

    revalidatePath('/shop/dashboard/orders');
    revalidatePath('/shop/dashboard');
    revalidatePath(`/orders/${so.order_id}`);
    return { success: true, finalStatus: nextStatus };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal memperbarui status pesanan.' };
  }
}

export async function simulateCourierStepAction(shopOrderId: string) {
  try {
    const { supabase, user, shop } = await requireApprovedShop();
    const id = z.string().uuid().parse(shopOrderId);

    const { data: so, error: orderError } = await supabase
      .from('shop_orders')
      .select('id, order_id, status, courier, shipments(id, shipment_events(status))')
      .eq('id', id)
      .eq('shop_id', shop.id)
      .maybeSingle();

    if (orderError) {
      console.error('simulateCourierStepAction: gagal membaca pesanan/pengiriman:', orderError);
      return { error: 'Gagal membaca data pesanan untuk simulasi kurir.' };
    }
    if (!so) return { error: 'Pesanan tidak ditemukan.' };
    if (so.status !== 'shipped') {
      return { error: 'Simulasi kurir hanya berlaku untuk pesanan berstatus shipped.' };
    }

    type ShipmentSummary = { id: string; shipment_events: Array<{ status: string }> };
    const shipment = firstRelation(so.shipments as unknown as ShipmentSummary | ShipmentSummary[] | null);
    if (!shipment) return { error: 'Data pengiriman tidak ditemukan.' };

    const nextStage = getNextCourierSimulationStage((shipment.shipment_events || []).map((e) => e.status));
    if (!nextStage) return { error: 'Semua tahap simulasi kurir sudah selesai.' };

    const { error: stepError } = await supabase.rpc('advance_courier_step', {
      p_shop_order_id: id,
      p_stage: nextStage.key,
      p_actor_id: user.id,
    });
    if (stepError) {
      console.error('simulateCourierStepAction: courier step RPC failed:', stepError);
      return { error: stepError.message || 'Gagal mencatat tahap pengiriman beserta riwayatnya.' };
    }

    revalidatePath('/shop/dashboard/orders');
    revalidatePath(`/orders/${so.order_id}`);
    return {
      success: true,
      stage: nextStage.key,
      label: nextStage.label,
      delivered: nextStage.key === 'delivered',
    };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mensimulasikan kurir.' };
  }
}

export async function triggerDemoAutoCompleteAction() {
  try {
    const { supabase } = await requireApprovedShop();
    const { data, error } = await supabase.rpc('auto_complete_delivered_orders', { p_days: 0 });
    if (error) return { error: error.message };

    revalidatePath('/shop/dashboard/orders');
    revalidatePath('/shop/dashboard/earnings');
    revalidatePath('/orders');
    return { success: true, count: Number(data || 0) };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menjalankan auto-complete.' };
  }
}
