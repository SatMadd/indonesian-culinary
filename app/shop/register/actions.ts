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
  fileUrl: z.string().min(1, 'File dokumen wajib diunggah').max(1000),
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
  documents: z.array(DocumentInputSchema).min(1, 'Unggah minimal 1 dokumen verifikasi toko'),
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

    // Check if user already has a shop
    const { data: existingOwnShop } = await supabase
      .from('shops')
      .select('id, status, slug')
      .eq('owner_id', user.id)
      .maybeSingle();

    if (existingOwnShop && existingOwnShop.status !== 'rejected') {
      return {
        error: `Anda sudah memiliki toko terdaftar dengan status "${existingOwnShop.status}".`,
      };
    }

    // Check slug uniqueness (excluding own rejected shop)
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

    if (existingOwnShop && existingOwnShop.status === 'rejected') {
      // Allow re-submission for rejected shop via admin-level update after validating ownership
      const { createAdminClient } = await import('@/utils/supabase/admin');
      const admin = createAdminClient();
      if (!admin) {
        return { error: 'Konfigurasi server belum lengkap untuk mengajukan ulang toko.' };
      }

      const { data: updated, error: updateErr } = await admin
        .from('shops')
        .update({
          name: input.name,
          slug: normalizedSlug,
          description: input.description,
          address: input.address,
          city: input.city,
          province: input.province,
          phone: input.phone,
          status: 'pending',
          rejection_reason: null,
          reviewed_by: null,
          reviewed_at: null,
        })
        .eq('id', existingOwnShop.id)
        .eq('owner_id', user.id)
        .select('id')
        .single();

      if (updateErr || !updated) {
        return { error: updateErr?.message || 'Gagal mengajukan ulang pendaftaran toko.' };
      }
      shopId = updated.id;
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
    }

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
      link: '/shop/register',
    });

    await notifyAdmins(
      'Pengajuan Toko Baru',
      `Toko "${input.name}" (${input.city}, ${input.province}) menunggu verifikasi.`,
      '/admin',
    );

    revalidatePath('/shop/register');
    revalidatePath('/admin');
    return { success: true, shopId, slug: normalizedSlug };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat mendaftarkan toko.';
    return { error: message };
  }
}
