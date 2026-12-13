'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import { slugify } from '@/lib/format';
import { writeAuditLog } from '@/lib/audit';
import { notifyAdmins, createNotification } from '@/lib/notifications';
import { INDONESIAN_PROVINCES } from '@/lib/constants/indonesia';

const DocumentInputSchema = z.object({
  type: z.enum(['nib', 'pirt', 'halal', 'other']),
  fileUrl: z.string().trim().min(1, 'File dokumen wajib diunggah').max(1000),
});

const ShopRegisterSchema = z.object({
  name: z.string().trim().min(3, 'Nama toko minimal 3 karakter').max(80, 'Nama toko maksimal 80 karakter'),
  slug: z.string().trim().min(3, 'Slug toko minimal 3 karakter').max(90),
  description: z.string().trim().min(10, 'Deskripsi toko minimal 10 karakter').max(1000),
  address: z.string().trim().min(8, 'Alamat lengkap minimal 8 karakter').max(500),
  city: z.string().trim().min(2, 'Kota/Kabupaten wajib diisi').max(100),
  province: z.enum(INDONESIAN_PROVINCES, {
    error: 'Pilih provinsi Indonesia yang valid',
  }),
  phone: z
    .string()
    .trim()
    .min(8, 'Nomor telepon minimal 8 digit')
    .max(20, 'Nomor telepon maksimal 20 karakter')
    .regex(/^[0-9+\-\s()]+$/, 'Format nomor telepon tidak valid'),
  documents: z.array(DocumentInputSchema).default([]),
});

export type ShopRegisterInput = z.infer<typeof ShopRegisterSchema>;

export async function registerShopAction(rawInput: ShopRegisterInput) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = ShopRegisterSchema.safeParse(rawInput);

    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Data pendaftaran toko tidak valid.' };
    }

    const input = parsed.data;
    const normalizedSlug = slugify(input.slug || input.name);
    if (!normalizedSlug) {
      return { error: 'Slug toko tidak valid.' };
    }

    const { data: existingOwnShop } = await supabase
      .from('shops')
      .select('id, status, slug')
      .eq('owner_id', user.id)
      .maybeSingle();

    if (
      existingOwnShop &&
      existingOwnShop.status !== 'rejected' &&
      existingOwnShop.status !== 'closed'
    ) {
      return {
        error: `Anda sudah memiliki toko terdaftar dengan status "${existingOwnShop.status}".`,
      };
    }

    if (!existingOwnShop && input.documents.length === 0) {
      return { error: 'Unggah minimal 1 dokumen verifikasi toko.' };
    }

    let slugQuery = supabase
      .from('shops')
      .select('id')
      .eq('slug', normalizedSlug);
    if (existingOwnShop) {
      slugQuery = slugQuery.neq('id', existingOwnShop.id);
    }
    const { data: slugConflict } = await slugQuery.maybeSingle();

    if (slugConflict) {
      return { error: 'Slug toko sudah digunakan. Silakan pilih slug lain.' };
    }

    let shopId: string;

    if (existingOwnShop && (existingOwnShop.status === 'rejected' || existingOwnShop.status === 'closed')) {
      const { error: updateErr } = await supabase
        .from('shops')
        .update({
          name: input.name,
          slug: normalizedSlug,
          description: input.description,
          address: input.address,
          city: input.city,
          province: input.province,
          phone: input.phone,
        })
        .eq('id', existingOwnShop.id)
        .eq('owner_id', user.id);

      if (updateErr) {
        return { error: updateErr.message || 'Gagal memperbarui data toko.' };
      }

      if (input.documents.length > 0) {
        const { error: docsErr } = await supabase.from('shop_documents').insert(
          input.documents.map((doc) => ({
            shop_id: existingOwnShop.id,
            type: doc.type,
            file_url: doc.fileUrl,
            status: 'pending',
          })),
        );
        if (docsErr) {
          return { error: 'Data toko diperbarui, namun gagal menyimpan dokumen: ' + docsErr.message };
        }
      }

      const { error: transErr } = await supabase.rpc('transition_shop_status', {
        p_shop_id: existingOwnShop.id,
        p_next_status: 'pending',
        p_reason: null,
        p_actor_id: user.id,
      });

      if (transErr) {
        return { error: transErr.message || 'Gagal mengajukan ulang toko.' };
      }

      shopId = existingOwnShop.id;
    } else {
      const { data: defaultSetting } = await supabase
        .from('platform_settings')
        .select('value')
        .eq('key', 'default_commission_rate')
        .maybeSingle();
      const defaultRate = Number((defaultSetting?.value as { rate?: number } | null)?.rate ?? 5);

      const { data: inserted, error: insertErr } = await supabase
        .from('shops')
        .insert([
          {
            owner_id: user.id,
            name: input.name,
            slug: normalizedSlug,
            description: input.description,
            address: input.address,
            city: input.city,
            province: input.province,
            phone: input.phone,
            commission_rate: defaultRate,
            status: 'pending',
          },
        ])
        .select('id')
        .single();

      if (insertErr || !inserted) {
        return { error: insertErr?.message || 'Gagal mendaftarkan toko.' };
      }
      shopId = inserted.id;

      const { error: docsErr } = await supabase.from('shop_documents').insert(
        input.documents.map((doc) => ({
          shop_id: shopId,
          type: doc.type,
          file_url: doc.fileUrl,
          status: 'pending',
        })),
      );

      if (docsErr) {
        return { error: 'Toko dibuat, namun gagal menyimpan dokumen: ' + docsErr.message };
      }

      await writeAuditLog({
        actorId: user.id,
        action: 'shop.registration_submitted',
        entity: 'shops',
        entityId: shopId,
        afterData: { name: input.name, slug: normalizedSlug, city: input.city, province: input.province },
      });

      await createNotification({
        userId: user.id,
        title: 'Pendaftaran Toko Dikirim',
        message: `Toko "${input.name}" sedang menunggu verifikasi admin.`,
        type: 'info',
        link: '/shop/status',
      });

      await notifyAdmins(
        'Pengajuan Toko Baru',
        `Toko "${input.name}" (${input.city}, ${input.province}) menunggu verifikasi.`,
        `/admin/shops/${shopId}`,
      );
    }

    revalidatePath('/shop/register');
    revalidatePath('/shop/status');
    revalidatePath('/admin');
    return { success: true, shopId, slug: normalizedSlug };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat mendaftarkan toko.';
    return { error: message };
  }
}

export async function reapplyClosedShopAction(shopId: string) {
  try {
    const { supabase, user } = await requireUser();
    const parsedShopId = z.string().uuid().parse(shopId);

    const { error } = await supabase.rpc('transition_shop_status', {
      p_shop_id: parsedShopId,
      p_next_status: 'pending',
      p_reason: null,
      p_actor_id: user.id,
    });

    if (error) {
      return { error: error.message };
    }

    revalidatePath('/shop/status');
    revalidatePath('/shop/register');
    revalidatePath('/admin');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengajukan buka toko kembali.' };
  }
}

export async function uploadShopDocumentAction(
  shopId: string,
  docType: 'nib' | 'pirt' | 'halal' | 'other',
  filePath: string,
) {
  try {
    const { supabase, user } = await requireUser();
    const parsedShopId = z.string().uuid().parse(shopId);
    const parsedType = z.enum(['nib', 'pirt', 'halal', 'other']).parse(docType);
    const parsedPath = z.string().trim().min(3).max(1000).parse(filePath);

    const { data: shop } = await supabase
      .from('shops')
      .select('id, name, owner_id')
      .eq('id', parsedShopId)
      .eq('owner_id', user.id)
      .maybeSingle();

    if (!shop) {
      return { error: 'Toko tidak ditemukan atau Anda bukan pemiliknya.' };
    }

    const { data: doc, error } = await supabase
      .from('shop_documents')
      .insert({
        shop_id: parsedShopId,
        type: parsedType,
        file_url: parsedPath,
        status: 'pending',
      })
      .select('*')
      .single();

    if (error || !doc) {
      return { error: error?.message || 'Gagal menyimpan dokumen.' };
    }

    await writeAuditLog({
      actorId: user.id,
      action: 'shop_document.uploaded',
      entity: 'shop_documents',
      entityId: doc.id,
      afterData: { shop_id: parsedShopId, type: parsedType, file_url: parsedPath },
    });

    await notifyAdmins(
      'Dokumen Toko Baru Diunggah',
      `Toko "${shop.name}" mengunggah dokumen ${parsedType.toUpperCase()} baru untuk ditinjau.`,
      `/admin/shops/${parsedShopId}`,
    );

    revalidatePath('/shop/status');
    revalidatePath(`/admin/shops/${parsedShopId}`);
    revalidatePath('/admin');
    return { success: true, document: doc };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengunggah dokumen.' };
  }
}
