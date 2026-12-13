'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/guards';
import { createAdminClient } from '@/utils/supabase/admin';
import { writeAuditLog } from '@/lib/audit';
import { createNotification } from '@/lib/notifications';
import {
  assertTransition,
  RECIPE_STATUS_TRANSITIONS,
  SHOP_STATUS_TRANSITIONS,
  type RecipeStatus,
  type ShopStatus,
} from '@/lib/state-machines';

const IdSchema = z.number().int().positive('ID tidak valid');
const UuidSchema = z.string().uuid('ID toko tidak valid');
const RejectReasonSchema = z.string().trim().min(3, 'Alasan penolakan minimal 3 karakter').max(500);

export async function approveRecipe(recipeId: number) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedId = IdSchema.parse(recipeId);

    const { data: current, error: fetchErr } = await supabase
      .from('recipes_db')
      .select('id, title, status, user_id, slug')
      .eq('id', parsedId)
      .single();

    if (fetchErr || !current) {
      throw new Error('Resep tidak ditemukan');
    }

    assertTransition(RECIPE_STATUS_TRANSITIONS, current.status as RecipeStatus, 'approved', 'resep');

    const now = new Date().toISOString();
    const { error } = await supabase
      .from('recipes_db')
      .update({
        status: 'approved',
        reviewed_by: user.id,
        reviewed_at: now,
        rejection_reason: null,
      })
      .eq('id', parsedId);

    if (error) throw new Error(error.message);

    await writeAuditLog({
      actorId: user.id,
      action: 'recipe.approved',
      entity: 'recipes_db',
      entityId: parsedId,
      beforeData: { status: current.status },
      afterData: { status: 'approved' },
    });

    if (current.user_id) {
      await createNotification({
        userId: current.user_id,
        title: 'Resep Disetujui',
        message: `Resep "${current.title}" telah disetujui dan dipublikasikan.`,
        type: 'success',
        link: `/recipes/${current.slug}`,
      });
    }

    revalidatePath('/admin');
    revalidatePath('/');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menyetujui resep' };
  }
}

export async function rejectRecipe(recipeId: number, reason: string) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedId = IdSchema.parse(recipeId);
    const parsedReason = RejectReasonSchema.parse(reason);

    const { data: current, error: fetchErr } = await supabase
      .from('recipes_db')
      .select('id, title, status, user_id')
      .eq('id', parsedId)
      .single();

    if (fetchErr || !current) {
      throw new Error('Resep tidak ditemukan');
    }

    assertTransition(RECIPE_STATUS_TRANSITIONS, current.status as RecipeStatus, 'rejected', 'resep');

    const { error } = await supabase
      .from('recipes_db')
      .update({
        status: 'rejected',
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
        rejection_reason: parsedReason,
      })
      .eq('id', parsedId);

    if (error) throw new Error(error.message);

    await writeAuditLog({
      actorId: user.id,
      action: 'recipe.rejected',
      entity: 'recipes_db',
      entityId: parsedId,
      beforeData: { status: current.status },
      afterData: { status: 'rejected', rejection_reason: parsedReason },
    });

    if (current.user_id) {
      await createNotification({
        userId: current.user_id,
        title: 'Resep Ditolak',
        message: `Resep "${current.title}" ditolak: ${parsedReason}`,
        type: 'warning',
        link: '/my-recipes',
      });
    }

    revalidatePath('/admin');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menolak resep' };
  }
}

export async function approveChangeRequest(requestId: number) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedId = IdSchema.parse(requestId);

    const { data: cr, error: fetchError } = await supabase
      .from('recipe_change_requests')
      .select('*')
      .eq('id', parsedId)
      .single();

    if (fetchError || !cr) {
      throw new Error(fetchError?.message || 'Usulan perubahan tidak ditemukan');
    }

    if (cr.status !== 'pending') {
      throw new Error(`Usulan sudah berstatus "${cr.status}"`);
    }

    const now = new Date().toISOString();

    if (cr.type === 'edit') {
      const { error: updateRecipeError } = await supabase
        .from('recipes_db')
        .update(cr.proposed_data)
        .eq('id', cr.recipe_id);

      if (updateRecipeError) throw new Error(updateRecipeError.message);
    } else if (cr.type === 'delete') {
      const { data: recipe, error: recipeError } = await supabase
        .from('recipes_db')
        .select('*')
        .eq('id', cr.recipe_id)
        .single();

      if (recipeError || !recipe) {
        throw new Error(recipeError?.message || 'Resep tidak ditemukan');
      }

      const archiveData = {
        id: recipe.id,
        created_at: recipe.created_at,
        title: recipe.title,
        slug: recipe.slug,
        description: recipe.description,
        image_url: recipe.image_url,
        region: recipe.region,
        category: recipe.category ?? null,
        prep_time: recipe.prep_time,
        cook_time: recipe.cook_time,
        servings: recipe.servings,
        ingredients: recipe.ingredients,
        steps: recipe.steps,
        is_popular: recipe.is_popular,
        difficulty: recipe.difficulty,
        user_id: recipe.user_id,
        status: recipe.status,
        reviewed_by: recipe.reviewed_by,
        reviewed_at: recipe.reviewed_at,
        rejection_reason: recipe.rejection_reason,
        author_name: recipe.author_name,
        deleted_at: now,
        deleted_by: user.id,
        original_id: recipe.id,
      };

      const { count: linkedProductsCount } = await supabase
        .from('products')
        .select('id', { count: 'exact', head: true })
        .eq('recipe_id', cr.recipe_id);

      if ((linkedProductsCount ?? 0) > 0) {
        throw new Error('Resep tidak dapat dihapus karena masih digunakan oleh produk meal-kit toko.');
      }

      const { error: archiveError } = await supabase.from('recipes_archive').insert([archiveData]);
      if (archiveError) throw new Error(archiveError.message);

      const { error: deleteError } = await supabase.from('recipes_db').delete().eq('id', cr.recipe_id);
      if (deleteError) throw new Error(deleteError.message);
    }

    const { error: updateCrError } = await supabase
      .from('recipe_change_requests')
      .update({
        status: 'approved',
        reviewed_by: user.id,
        reviewed_at: now,
      })
      .eq('id', parsedId);

    if (updateCrError) throw new Error(updateCrError.message);

    await writeAuditLog({
      actorId: user.id,
      action: `recipe_change_request.${cr.type}_approved`,
      entity: 'recipe_change_requests',
      entityId: parsedId,
      beforeData: { status: cr.status },
      afterData: { status: 'approved', recipe_id: cr.recipe_id },
    });

    if (cr.requested_by) {
      await createNotification({
        userId: cr.requested_by,
        title: 'Usulan Perubahan Disetujui',
        message: `Usulan ${cr.type === 'edit' ? 'edit' : 'penghapusan'} resep Anda telah disetujui.`,
        type: 'success',
        link: '/my-recipes',
      });
    }

    revalidatePath('/admin');
    revalidatePath('/');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menyetujui usulan' };
  }
}

export async function rejectChangeRequest(requestId: number, reason: string) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedId = IdSchema.parse(requestId);
    const parsedReason = RejectReasonSchema.parse(reason);

    const { data: cr, error: fetchErr } = await supabase
      .from('recipe_change_requests')
      .select('id, status, requested_by, type')
      .eq('id', parsedId)
      .single();

    if (fetchErr || !cr) throw new Error('Usulan perubahan tidak ditemukan');
    if (cr.status !== 'pending') throw new Error(`Usulan sudah berstatus "${cr.status}"`);

    const { error } = await supabase
      .from('recipe_change_requests')
      .update({
        status: 'rejected',
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
        rejection_reason: parsedReason,
      })
      .eq('id', parsedId);

    if (error) throw new Error(error.message);

    await writeAuditLog({
      actorId: user.id,
      action: 'recipe_change_request.rejected',
      entity: 'recipe_change_requests',
      entityId: parsedId,
      beforeData: { status: cr.status },
      afterData: { status: 'rejected', rejection_reason: parsedReason },
    });

    if (cr.requested_by) {
      await createNotification({
        userId: cr.requested_by,
        title: 'Usulan Perubahan Ditolak',
        message: `Usulan ${cr.type === 'edit' ? 'edit' : 'penghapusan'} resep ditolak: ${parsedReason}`,
        type: 'warning',
        link: '/my-recipes',
      });
    }

    revalidatePath('/admin');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menolak usulan' };
  }
}

export async function approveShop(shopId: string) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedShopId = UuidSchema.parse(shopId);

    const { data: shop, error: fetchErr } = await supabase
      .from('shops')
      .select('id, name, owner_id, status, slug')
      .eq('id', parsedShopId)
      .single();

    if (fetchErr || !shop) throw new Error('Toko tidak ditemukan');

    assertTransition(SHOP_STATUS_TRANSITIONS, shop.status as ShopStatus, 'approved', 'toko');

    const now = new Date().toISOString();
    const { error: updateErr } = await supabase
      .from('shops')
      .update({
        status: 'approved',
        reviewed_by: user.id,
        reviewed_at: now,
        rejection_reason: null,
      })
      .eq('id', parsedShopId);

    if (updateErr) throw new Error(updateErr.message);

    // Approve pending shop documents
    await supabase
      .from('shop_documents')
      .update({ status: 'approved' })
      .eq('shop_id', parsedShopId)
      .eq('status', 'pending');

    // Upgrade owner's profile role to shop_owner (preserve admin if already admin)
    const admin = createAdminClient();
    const roleClient = admin ?? supabase;
    const { data: ownerProfile } = await roleClient
      .from('profiles')
      .select('role')
      .eq('id', shop.owner_id)
      .maybeSingle();

    if (!ownerProfile || ownerProfile.role !== 'admin') {
      await roleClient
        .from('profiles')
        .upsert({ id: shop.owner_id, role: 'shop_owner' }, { onConflict: 'id' });
    }

    await writeAuditLog({
      actorId: user.id,
      action: 'shop.approved',
      entity: 'shops',
      entityId: parsedShopId,
      beforeData: { status: shop.status },
      afterData: { status: 'approved', owner_role: ownerProfile?.role === 'admin' ? 'admin' : 'shop_owner' },
    });

    await createNotification({
      userId: shop.owner_id,
      title: 'Toko Disetujui!',
      message: `Selamat! Toko "${shop.name}" telah diverifikasi. Anda kini dapat mengakses Dashboard Toko dan mulai menjual meal-kit.`,
      type: 'success',
      link: '/shop/dashboard',
    });

    revalidatePath('/admin');
    revalidatePath('/shops');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menyetujui toko' };
  }
}

export async function rejectShop(shopId: string, reason: string) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedShopId = UuidSchema.parse(shopId);
    const parsedReason = RejectReasonSchema.parse(reason);

    const { data: shop, error: fetchErr } = await supabase
      .from('shops')
      .select('id, name, owner_id, status')
      .eq('id', parsedShopId)
      .single();

    if (fetchErr || !shop) throw new Error('Toko tidak ditemukan');

    assertTransition(SHOP_STATUS_TRANSITIONS, shop.status as ShopStatus, 'rejected', 'toko');

    const { error: updateErr } = await supabase
      .from('shops')
      .update({
        status: 'rejected',
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
        rejection_reason: parsedReason,
      })
      .eq('id', parsedShopId);

    if (updateErr) throw new Error(updateErr.message);

    await supabase
      .from('shop_documents')
      .update({ status: 'rejected' })
      .eq('shop_id', parsedShopId)
      .eq('status', 'pending');

    await writeAuditLog({
      actorId: user.id,
      action: 'shop.rejected',
      entity: 'shops',
      entityId: parsedShopId,
      beforeData: { status: shop.status },
      afterData: { status: 'rejected', rejection_reason: parsedReason },
    });

    await createNotification({
      userId: shop.owner_id,
      title: 'Pengajuan Toko Ditolak',
      message: `Pengajuan toko "${shop.name}" ditolak: ${parsedReason}`,
      type: 'error',
      link: '/shop/register',
    });

    revalidatePath('/admin');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menolak toko' };
  }
}

export async function suspendShop(shopId: string, reason: string) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedShopId = UuidSchema.parse(shopId);
    const parsedReason = RejectReasonSchema.parse(reason);

    const { data: shop, error: fetchErr } = await supabase
      .from('shops')
      .select('id, name, owner_id, status')
      .eq('id', parsedShopId)
      .single();

    if (fetchErr || !shop) throw new Error('Toko tidak ditemukan');
    assertTransition(SHOP_STATUS_TRANSITIONS, shop.status as ShopStatus, 'suspended', 'toko');

    const { error } = await supabase
      .from('shops')
      .update({
        status: 'suspended',
        rejection_reason: parsedReason,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', parsedShopId);

    if (error) throw new Error(error.message);

    await writeAuditLog({
      actorId: user.id,
      action: 'shop.suspended',
      entity: 'shops',
      entityId: parsedShopId,
      beforeData: { status: shop.status },
      afterData: { status: 'suspended', rejection_reason: parsedReason },
    });

    await createNotification({
      userId: shop.owner_id,
      title: 'Toko Ditangguhkan',
      message: `Toko "${shop.name}" ditangguhkan sementara: ${parsedReason}`,
      type: 'warning',
      link: '/shop/register',
    });

    revalidatePath('/admin');
    revalidatePath('/shops');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menangguhkan toko' };
  }
}

export async function reactivateShop(shopId: string) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedShopId = UuidSchema.parse(shopId);

    const { data: shop, error: fetchErr } = await supabase
      .from('shops')
      .select('id, name, owner_id, status')
      .eq('id', parsedShopId)
      .single();

    if (fetchErr || !shop) throw new Error('Toko tidak ditemukan');
    assertTransition(SHOP_STATUS_TRANSITIONS, shop.status as ShopStatus, 'approved', 'toko');

    const { error } = await supabase
      .from('shops')
      .update({
        status: 'approved',
        rejection_reason: null,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', parsedShopId);

    if (error) throw new Error(error.message);

    await writeAuditLog({
      actorId: user.id,
      action: 'shop.reactivated',
      entity: 'shops',
      entityId: parsedShopId,
      beforeData: { status: shop.status },
      afterData: { status: 'approved' },
    });

    await createNotification({
      userId: shop.owner_id,
      title: 'Toko Diaktifkan Kembali',
      message: `Toko "${shop.name}" telah diaktifkan kembali oleh admin.`,
      type: 'success',
      link: '/shop/dashboard',
    });

    revalidatePath('/admin');
    revalidatePath('/shops');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengaktifkan kembali toko' };
  }
}

export async function getShopDocumentSignedUrl(filePath: string) {
  try {
    await requireRole(['admin']);
    if (filePath.startsWith('http://') || filePath.startsWith('https://')) {
      return { url: filePath };
    }
    const admin = createAdminClient();
    if (!admin) {
      return { error: 'SUPABASE_SERVICE_ROLE_KEY tidak tersedia.' };
    }
    const { data, error } = await admin.storage
      .from('shop-documents')
      .createSignedUrl(filePath, 300);

    if (error || !data) {
      return { error: error?.message || 'Gagal membuka dokumen' };
    }
    return { url: data.signedUrl };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal membuka dokumen' };
  }
}
