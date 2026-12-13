'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/guards';
import { createAdminClient } from '@/utils/supabase/admin';
import { writeAuditLog } from '@/lib/audit';
import { createNotification } from '@/lib/notifications';
import { assertTransition, PAYOUT_STATUS_TRANSITIONS, type PayoutStatus } from '@/lib/state-machines';

const UuidSchema = z.string().uuid('ID tidak valid');

export async function processPayoutAction(
  payoutId: string,
  action: 'approved' | 'paid' | 'rejected',
  notes?: string,
) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const id = UuidSchema.parse(payoutId);
    const nextStatus = z.enum(['approved', 'paid', 'rejected']).parse(action);

    const admin = createAdminClient();
    const db = admin ?? supabase;

    const { data: payout, error: fetchErr } = await db
      .from('payouts')
      .select('*, shops!inner(owner_id, name)')
      .eq('id', id)
      .single();

    if (fetchErr || !payout) return { error: 'Data payout tidak ditemukan.' };

    assertTransition(
      PAYOUT_STATUS_TRANSITIONS,
      payout.status as PayoutStatus,
      nextStatus,
      'payout',
    );

    const now = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      status: nextStatus,
      reviewed_by: user.id,
      reviewed_at: now,
      notes: notes?.trim() || payout.notes || null,
    };
    if (nextStatus === 'paid') {
      updatePayload.paid_at = now;
    }

    const { error: updateErr } = await db.from('payouts').update(updatePayload).eq('id', id);
    if (updateErr) return { error: updateErr.message };

    if (nextStatus === 'paid') {
      await db.from('payout_ledger').update({ status: 'paid' }).eq('payout_id', id);
    } else if (nextStatus === 'rejected') {
      // Release ledger rows back to available balance
      await db.from('payout_ledger').update({ payout_id: null }).eq('payout_id', id);
    }

    const shopInfo = payout.shops as unknown as { owner_id: string; name: string };

    await writeAuditLog({
      actorId: user.id,
      action: `payout.${nextStatus}`,
      entity: 'payouts',
      entityId: id,
      beforeData: { status: payout.status },
      afterData: { status: nextStatus, amount: payout.amount, notes: notes || null },
    });

    await createNotification({
      userId: shopInfo.owner_id,
      title: `Status Payout: ${nextStatus.toUpperCase()}`,
      message:
        nextStatus === 'paid'
          ? `Pencairan dana ${shopInfo.name} sebesar Rp ${Math.round(Number(payout.amount)).toLocaleString('id-ID')} telah ditandai dibayar.`
          : nextStatus === 'approved'
          ? `Pengajuan pencairan dana ${shopInfo.name} telah disetujui admin.`
          : `Pengajuan pencairan dana ${shopInfo.name} ditolak${notes ? `: ${notes}` : ''}. Saldo dikembalikan ke saldo tersedia.`,
      type: nextStatus === 'rejected' ? 'warning' : 'success',
      link: '/shop/dashboard/earnings',
    });

    revalidatePath('/admin');
    revalidatePath('/shop/dashboard/earnings');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal memproses payout.' };
  }
}

export async function updateDefaultCommissionAction(rate: number) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedRate = z.number().min(0).max(50, 'Komisi maksimal 50%').parse(rate);

    const { data: before } = await supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'default_commission_rate')
      .maybeSingle();

    const { error } = await supabase.from('platform_settings').upsert(
      {
        key: 'default_commission_rate',
        value: { rate: parsedRate },
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' },
    );

    if (error) return { error: error.message };

    await writeAuditLog({
      actorId: user.id,
      action: 'commission.default_updated',
      entity: 'platform_settings',
      entityId: 'default_commission_rate',
      beforeData: (before?.value as Record<string, unknown> | null) ?? null,
      afterData: { rate: parsedRate },
    });

    revalidatePath('/admin');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal memperbarui komisi default.' };
  }
}

export async function updateShopCommissionAction(
  shopId: string,
  rate: number,
  reason?: string,
) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const id = UuidSchema.parse(shopId);
    const parsedRate = z.number().min(0).max(50, 'Komisi maksimal 50%').parse(rate);
    const trimmedReason = reason?.trim() || undefined;

    const { data: shop } = await supabase
      .from('shops')
      .select('id, name, commission_rate, owner_id')
      .eq('id', id)
      .single();

    if (!shop) return { error: 'Toko tidak ditemukan.' };

    const { error } = await supabase
      .from('shops')
      .update({ commission_rate: parsedRate })
      .eq('id', id);

    if (error) return { error: error.message };

    await writeAuditLog({
      actorId: user.id,
      action: 'commission.shop_updated',
      entity: 'shops',
      entityId: id,
      beforeData: { commission_rate: shop.commission_rate },
      afterData: {
        commission_rate: parsedRate,
        ...(trimmedReason ? { reason: trimmedReason } : {}),
      },
    });

    await createNotification({
      userId: shop.owner_id,
      title: 'Pembaruan Tarif Komisi',
      message: trimmedReason
        ? `Tarif komisi platform untuk ${shop.name} diperbarui menjadi ${parsedRate}%. Alasan: ${trimmedReason}`
        : `Tarif komisi platform untuk ${shop.name} diperbarui menjadi ${parsedRate}%.`,
      type: 'info',
      link: '/shop/dashboard/earnings',
    });

    revalidatePath('/admin');
    revalidatePath(`/admin/shops/${id}`);
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal memperbarui komisi toko.' };
  }
}

export async function updateUserRoleAction(
  targetUserId: string,
  nextRole: 'customer' | 'shop_owner' | 'admin',
) {
  try {
    const { user } = await requireRole(['admin']);
    const id = UuidSchema.parse(targetUserId);
    const roleVal = z.enum(['customer', 'shop_owner', 'admin']).parse(nextRole);

    const admin = createAdminClient();
    if (!admin) return { error: 'SUPABASE_SERVICE_ROLE_KEY tidak tersedia.' };

    const { data: before } = await admin
      .from('profiles')
      .select('role')
      .eq('id', id)
      .maybeSingle();

    const { error } = await admin
      .from('profiles')
      .upsert({ id, role: roleVal }, { onConflict: 'id' });

    if (error) return { error: error.message };

    await writeAuditLog({
      actorId: user.id,
      action: 'user.role_changed',
      entity: 'profiles',
      entityId: id,
      beforeData: { role: before?.role ?? null },
      afterData: { role: roleVal },
    });

    revalidatePath('/admin');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengubah role pengguna.' };
  }
}

export async function toggleUserSuspensionAction(
  targetUserId: string,
  suspend: boolean,
  reason?: string,
) {
  try {
    const { user } = await requireRole(['admin']);
    const id = UuidSchema.parse(targetUserId);
    if (id === user.id) {
      return { error: 'Anda tidak dapat menangguhkan akun Anda sendiri.' };
    }

    const admin = createAdminClient();
    if (!admin) return { error: 'SUPABASE_SERVICE_ROLE_KEY tidak tersedia.' };

    const { data: before } = await admin
      .from('profiles')
      .select('is_suspended, suspended_reason')
      .eq('id', id)
      .maybeSingle();

    const { error } = await admin
      .from('profiles')
      .update({
        is_suspended: suspend,
        suspended_reason: suspend ? reason?.trim() || 'Ditangguhkan oleh admin' : null,
      })
      .eq('id', id);

    if (error) return { error: error.message };

    await writeAuditLog({
      actorId: user.id,
      action: suspend ? 'user.suspended' : 'user.unsuspended',
      entity: 'profiles',
      entityId: id,
      beforeData: before ?? null,
      afterData: { is_suspended: suspend, suspended_reason: suspend ? reason || null : null },
    });

    revalidatePath('/admin');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal memperbarui status akun pengguna.' };
  }
}
