'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireApprovedShop } from '@/lib/auth/guards';
import { writeAuditLog } from '@/lib/audit';
import { createNotification } from '@/lib/notifications';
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

    const { data: so } = await supabase
      .from('shop_orders')
      .select('id, order_id, shop_id, status, courier, orders!inner(user_id, order_number)')
      .eq('id', shopOrderId)
      .eq('shop_id', shop.id)
      .maybeSingle();

    if (!so) return { error: 'Pesanan toko tidak ditemukan.' };

    // Cancelling a paid/confirmed/packed order triggers mock refund + stock restoration via RPC
    if (nextStatus === 'cancelled') {
      if (!reason || reason.trim().length < 3) {
        return { error: 'Alasan penolakan/pembatalan wajib diisi minimal 3 karakter.' };
      }

      if (['paid', 'confirmed', 'packed'].includes(so.status)) {
        const { error: rpcErr } = await supabase.rpc('cancel_paid_shop_order', {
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

    assertTransition(
      SHOP_ORDER_TRANSITIONS,
      so.status as ShopOrderStatus,
      nextStatus as ShopOrderStatus,
      'pesanan toko',
    );

    const effectiveCourier = (courier as CourierCode | undefined) || so.courier;
    const now = new Date().toISOString();
    const updatePayload: Record<string, unknown> = { status: nextStatus };

    if (nextStatus === 'shipped') {
      updatePayload.tracking_number = trackingNumber;
      updatePayload.courier = effectiveCourier;
    }
    if (nextStatus === 'delivered') {
      updatePayload.delivered_at = now;
    }

    const { error } = await supabase
      .from('shop_orders')
      .update(updatePayload)
      .eq('id', shopOrderId)
      .eq('shop_id', shop.id);

    if (error) return { error: error.message };

    const { data: shipment } = await supabase
      .from('shipments')
      .select('id')
      .eq('shop_order_id', shopOrderId)
      .maybeSingle();

    if (shipment) {
      const shipUpdate: Record<string, unknown> = {};
      let desc = '';

      if (nextStatus === 'confirmed') desc = `Pesanan diterima dan dikonfirmasi oleh ${shop.name}.`;
      if (nextStatus === 'packed') {
        shipUpdate.status = 'packed';
        desc = `Meal-kit sedang dikemas oleh ${shop.name}.`;
      }
      if (nextStatus === 'shipped') {
        shipUpdate.status = 'shipped';
        shipUpdate.courier = effectiveCourier;
        shipUpdate.tracking_number = trackingNumber;
        shipUpdate.shipped_at = now;
        desc = `Paket diserahkan ke kurir (${effectiveCourier.toUpperCase()}) dengan resi ${trackingNumber}.`;
      }
      if (nextStatus === 'delivered') {
        shipUpdate.status = 'delivered';
        shipUpdate.delivered_at = now;
        desc = 'Paket telah tiba di alamat tujuan.';
      }
      if (nextStatus === 'cancelled') {
        desc = `Pesanan dibatalkan: ${reason || '-'}`;
      }

      if (Object.keys(shipUpdate).length > 0) {
        await supabase.from('shipments').update(shipUpdate).eq('id', shipment.id);
      }
      if (desc) {
        await supabase.from('shipment_events').insert([
          {
            shipment_id: shipment.id,
            status: nextStatus,
            description: desc,
            location: shop.city,
          },
        ]);
      }
    }

    const orderInfo = so.orders as unknown as { user_id: string; order_number: string };

    await writeAuditLog({
      actorId: user.id,
      action: `shop_order.${nextStatus}`,
      entity: 'shop_orders',
      entityId: shopOrderId,
      beforeData: { status: so.status },
      afterData: { status: nextStatus, courier: effectiveCourier, tracking_number: trackingNumber || null },
    });

    await createNotification({
      userId: orderInfo.user_id,
      title: `Update Pesanan ${orderInfo.order_number}`,
      message: `Pesanan dari ${shop.name} kini berstatus "${nextStatus}".`,
      type: nextStatus === 'cancelled' ? 'warning' : 'info',
      link: `/orders/${so.order_id}`,
    });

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
      .select('id, order_id, status, courier, orders!inner(user_id, order_number), shipments(id, shipment_events(status))')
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

    const now = new Date().toISOString();
    if (nextStage.key === 'delivered') {
      const { data: updatedShipment, error: shipmentError } = await supabase
        .from('shipments')
        .update({ status: 'delivered', delivered_at: now })
        .eq('id', shipment.id)
        .select('id')
        .maybeSingle();

      if (shipmentError || !updatedShipment) {
        console.error('simulateCourierStepAction: gagal memperbarui shipments:', shipmentError);
        return { error: shipmentError?.message || 'Data pengiriman tidak dapat diperbarui.' };
      }

      const { data: updatedShopOrder, error: shopOrderError } = await supabase
        .from('shop_orders')
        .update({ status: 'delivered', delivered_at: now })
        .eq('id', id)
        .eq('shop_id', shop.id)
        .select('id')
        .maybeSingle();

      if (shopOrderError || !updatedShopOrder) {
        console.error('simulateCourierStepAction: gagal memperbarui shop_orders:', shopOrderError);
        return { error: shopOrderError?.message || 'Status pesanan toko tidak dapat diperbarui.' };
      }
    }

    const { error: eventError } = await supabase.from('shipment_events').insert([
      {
        shipment_id: shipment.id,
        status: nextStage.key,
        description: `[Simulasi ${so.courier.toUpperCase()}] ${nextStage.description}`,
        location: nextStage.key === 'delivered' ? 'Alamat Penerima' : shop.city,
      },
    ]);
    if (eventError) {
      console.error('simulateCourierStepAction: gagal mencatat shipment event:', eventError);
      return { error: eventError.message || 'Gagal mencatat riwayat pengiriman.' };
    }

    const orderInfo = so.orders as unknown as { user_id: string; order_number: string };

    if (nextStage.key === 'delivered') {
      await createNotification({
        userId: orderInfo.user_id,
        title: `Paket Tiba (${orderInfo.order_number})`,
        message: `Paket dari ${shop.name} telah tiba! Silakan klik "Pesanan Diterima" pada detail pesanan.`,
        type: 'success',
        link: `/orders/${so.order_id}`,
      });
    } else {
      await createNotification({
        userId: orderInfo.user_id,
        title: `Pelacakan ${orderInfo.order_number}`,
        message: `${nextStage.label}: ${nextStage.description}`,
        type: 'info',
        link: `/orders/${so.order_id}`,
      });
    }

    await writeAuditLog({
      actorId: user.id,
      action: `shipment.simulated_${nextStage.key}`,
      entity: 'shop_orders',
      entityId: id,
      afterData: { stage: nextStage.key },
    });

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
