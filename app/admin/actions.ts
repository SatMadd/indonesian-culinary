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
  type RecipeStatus,
} from '@/lib/state-machines';

const IdSchema = z.number().int().positive('ID tidak valid');
const UuidSchema = z.string().uuid('ID toko tidak valid');
const RejectReasonSchema = z.string().trim().min(3, 'Alasan penolakan minimal 3 karakter').max(500);
const ShopDocumentPathSchema = z
  .string()
  .trim()
  .min(40, 'Path dokumen tidak valid.')
  .max(300, 'Path dokumen tidak valid.')
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._-]+$/i, 'Path dokumen tidak valid.');

export async function approveRecipe(recipeId: number) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedId = IdSchema.parse(recipeId);

    const { data: current, error: fetchErr } = await supabase
      .from('recipes_db')
      .select('id, title, status, user_id, slug')
      .eq('id', parsedId)
      .maybeSingle();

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
      .maybeSingle();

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
      .maybeSingle();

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
          .maybeSingle();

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
      .maybeSingle();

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

    const { error } = await supabase.rpc('transition_shop_status', {
      p_shop_id: parsedShopId,
      p_next_status: 'approved',
      p_reason: null,
      p_actor_id: user.id,
    });

    if (error) throw new Error(error.message);

    revalidatePath('/admin');
    revalidatePath(`/admin/shops/${parsedShopId}`);
    revalidatePath('/shops');
    revalidatePath('/shop/status');
    revalidatePath('/shop/dashboard');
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

    const { error } = await supabase.rpc('transition_shop_status', {
      p_shop_id: parsedShopId,
      p_next_status: 'rejected',
      p_reason: parsedReason,
      p_actor_id: user.id,
    });

    if (error) throw new Error(error.message);

    revalidatePath('/admin');
    revalidatePath(`/admin/shops/${parsedShopId}`);
    revalidatePath('/shop/status');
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

    const { error } = await supabase.rpc('transition_shop_status', {
      p_shop_id: parsedShopId,
      p_next_status: 'suspended',
      p_reason: parsedReason,
      p_actor_id: user.id,
    });

    if (error) throw new Error(error.message);

    revalidatePath('/admin');
    revalidatePath(`/admin/shops/${parsedShopId}`);
    revalidatePath('/shops');
    revalidatePath('/shop/status');
    revalidatePath('/shop/dashboard');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menangguhkan toko' };
  }
}

export async function reactivateShop(shopId: string, reason?: string) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedShopId = UuidSchema.parse(shopId);
    const trimmedReason = reason?.trim() || null;

    const { error } = await supabase.rpc('transition_shop_status', {
      p_shop_id: parsedShopId,
      p_next_status: 'approved',
      p_reason: trimmedReason,
      p_actor_id: user.id,
    });

    if (error) throw new Error(error.message);

    revalidatePath('/admin');
    revalidatePath(`/admin/shops/${parsedShopId}`);
    revalidatePath('/shops');
    revalidatePath('/shop/status');
    revalidatePath('/shop/dashboard');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengaktifkan kembali toko' };
  }
}

export async function forceCloseShopAction(shopId: string, reason: string) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedShopId = UuidSchema.parse(shopId);
    const parsedReason = RejectReasonSchema.parse(reason);

    const { error } = await supabase.rpc('transition_shop_status', {
      p_shop_id: parsedShopId,
      p_next_status: 'closed',
      p_reason: parsedReason,
      p_actor_id: user.id,
    });

    if (error) throw new Error(error.message);

    revalidatePath('/admin');
    revalidatePath(`/admin/shops/${parsedShopId}`);
    revalidatePath('/shops');
    revalidatePath('/shop/status');
    revalidatePath('/shop/dashboard');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menutup paksa toko' };
  }
}

export async function forceDeactivateProductAction(productId: string, reason: string) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedProductId = z.string().uuid('ID produk tidak valid').parse(productId);
    const parsedReason = RejectReasonSchema.parse(reason);

    const { error } = await supabase.rpc('admin_force_deactivate_product', {
      p_product_id: parsedProductId,
      p_reason: parsedReason,
      p_actor_id: user.id,
    });

    if (error) throw new Error(error.message);

    revalidatePath('/admin');
    revalidatePath('/shops');
    revalidatePath('/shop/dashboard/products');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menonaktifkan produk' };
  }
}

export async function reviewShopDocumentAction(
  documentId: string,
  decision: 'approved' | 'rejected',
  reason?: string,
) {
  try {
    const { user, supabase } = await requireRole(['admin']);
    const parsedDocId = z.string().uuid('ID dokumen tidak valid').parse(documentId);
    const parsedDecision = z.enum(['approved', 'rejected']).parse(decision);
    const cleanReason = reason?.trim() || '';

    if (parsedDecision === 'rejected' && cleanReason.length < 3) {
      throw new Error('Alasan penolakan / permintaan unggah ulang minimal 3 karakter.');
    }

    const { data: doc, error: fetchErr } = await supabase
      .from('shop_documents')
      .select('id, shop_id, type, status, shops!inner(id, name, owner_id)')
      .eq('id', parsedDocId)
      .maybeSingle();

    if (fetchErr || !doc) throw new Error('Dokumen tidak ditemukan.');

    const { error: updErr } = await supabase
      .from('shop_documents')
      .update({ status: parsedDecision })
      .eq('id', parsedDocId);

    if (updErr) throw new Error(updErr.message);

    const shopInfo = doc.shops as unknown as { id: string; name: string; owner_id: string };

    await writeAuditLog({
      actorId: user.id,
      action:
        parsedDecision === 'approved' ? 'shop_document.approved' : 'shop_document.reupload_requested',
      entity: 'shop_documents',
      entityId: parsedDocId,
      beforeData: { status: doc.status },
      afterData: { status: parsedDecision, reason: cleanReason || null, shop_id: shopInfo.id },
    });

    await createNotification({
      userId: shopInfo.owner_id,
      title:
        parsedDecision === 'approved'
          ? `Dokumen ${doc.type.toUpperCase()} Disetujui`
          : `Dokumen ${doc.type.toUpperCase()} Perlu Diunggah Ulang`,
      message:
        parsedDecision === 'approved'
          ? `Dokumen ${doc.type.toUpperCase()} untuk toko "${shopInfo.name}" telah diverifikasi.`
          : `Admin meminta unggah ulang dokumen ${doc.type.toUpperCase()} untuk "${shopInfo.name}": ${cleanReason}`,
      type: parsedDecision === 'approved' ? 'success' : 'warning',
      link: '/shop/status',
    });

    revalidatePath('/admin');
    revalidatePath(`/admin/shops/${shopInfo.id}`);
    revalidatePath('/shop/status');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal memproses dokumen toko.' };
  }
}

export async function getShopDocumentSignedUrl(filePath: string) {
  try {
    const { supabase } = await requireRole(['admin']);
    const parsedPath = ShopDocumentPathSchema.safeParse(filePath);
    if (!parsedPath.success) return { error: 'Path dokumen tidak valid.' };
    const cleanPath = parsedPath.data;

    const { data: document } = await supabase
      .from('shop_documents')
      .select('id')
      .eq('file_url', cleanPath)
      .maybeSingle();
    if (!document) return { error: 'Dokumen toko tidak ditemukan.' };

    // Prefer service role client when available, else use admin's authenticated client (allowed by shop_docs_storage_select RLS)
    const storageClient = createAdminClient() ?? supabase;
    const { data, error } = await storageClient.storage
      .from('shop-documents')
      .createSignedUrl(cleanPath, 300);

    if (error || !data) {
      return { error: error?.message || 'Gagal membuat tautan dokumen' };
    }

    const fileName = cleanPath.split('/').pop() || 'dokumen';
    const isPdf = fileName.toLowerCase().endsWith('.pdf');
    return { url: data.signedUrl, isPdf, fileName };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal membuka dokumen' };
  }
}
