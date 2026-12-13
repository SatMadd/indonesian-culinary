'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireApprovedShop, requireShopAccess } from '@/lib/auth/guards';
import { writeAuditLog } from '@/lib/audit';
import { slugify } from '@/lib/format';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  COURIER_OPTIONS,
  INDONESIAN_PROVINCES,
  PAYMENT_METHOD_OPTIONS,
} from '@/lib/constants/indonesia';

const ServingOptionSchema = z.object({
  serving_size: z.number().int().min(1).max(20),
  price: z.number().min(1000, 'Harga minimal Rp 1.000').max(100_000_000),
  weight_gram: z.number().int().min(50).max(50_000),
});

const ProductInputSchema = z.object({
  id: z.string().uuid().optional(),
  recipe_id: z.number().int().positive('Pilih resep dasar terlebih dahulu'),
  title: z.string().trim().min(3, 'Judul produk minimal 3 karakter').max(150),
  description: z.string().trim().max(2000).optional().default(''),
  price: z.number().min(1000, 'Harga minimal Rp 1.000').max(100_000_000),
  stock: z.number().int().min(0).max(100_000),
  kit_type: z.enum(['raw', 'half_cooked']),
  serving_size: z.number().int().min(1).max(20),
  serving_options: z.array(ServingOptionSchema).min(1, 'Minimal 1 opsi porsi'),
  weight_gram: z.number().int().min(50).max(50_000),
  shelf_life_days: z.number().int().min(1).max(365),
  storage_info: z.string().trim().min(3, 'Info penyimpanan wajib diisi').max(300),
  allergens: z.array(z.string().trim().min(1)).default([]),
  halal_status: z.enum(['halal_certified', 'self_declared', 'non_halal']),
  excluded_ingredient_ids: z.array(z.number().int().positive()).default([]),
  status: z.enum(['active', 'inactive', 'draft']).default('active'),
  image_urls: z.array(z.string().trim().min(1)).min(1, 'Tambahkan minimal 1 foto produk'),
});

export async function saveProductAction(rawInput: z.infer<typeof ProductInputSchema>) {
  try {
    const { supabase, user, shop } = await requireApprovedShop();
    const parsed = ProductInputSchema.safeParse(rawInput);

    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Data produk tidak valid.' };
    }

    const input = parsed.data;

    // Verify recipe is approved
    const { data: recipe } = await supabase
      .from('recipes_db')
      .select('id, status')
      .eq('id', input.recipe_id)
      .maybeSingle();

    if (!recipe || recipe.status !== 'approved') {
      return { error: 'Resep dasar harus berstatus approved.' };
    }

    // Block activation until both payout and shipping settings exist
    if (input.status === 'active') {
      const prereqErr = await getActivationPrerequisiteError(supabase, shop.id);
      if (prereqErr) {
        return { error: prereqErr };
      }
    }

    // Enforce unique (shop_id, recipe_id, serving_size)
    let dupQuery = supabase
      .from('products')
      .select('id')
      .eq('shop_id', shop.id)
      .eq('recipe_id', input.recipe_id)
      .eq('serving_size', input.serving_size);
    if (input.id) {
      dupQuery = dupQuery.neq('id', input.id);
    }
    const { data: dupProduct } = await dupQuery.maybeSingle();
    if (dupProduct) {
      return {
        error: `Toko Anda sudah memiliki produk untuk resep ini dengan ukuran porsi ${input.serving_size}.`,
      };
    }

    let productId = input.id;

    if (productId) {
      const { data: existing } = await supabase
        .from('products')
        .select('*')
        .eq('id', productId)
        .eq('shop_id', shop.id)
        .maybeSingle();

      if (!existing) {
        return { error: 'Produk tidak ditemukan atau bukan milik toko Anda.' };
      }

      const { error: updateErr } = await supabase
        .from('products')
        .update({
          recipe_id: input.recipe_id,
          title: input.title,
          description: input.description,
          price: input.price,
          stock: input.stock,
          kit_type: input.kit_type,
          serving_size: input.serving_size,
          serving_options: input.serving_options,
          weight_gram: input.weight_gram,
          shelf_life_days: input.shelf_life_days,
          storage_info: input.storage_info,
          allergens: input.allergens,
          halal_status: input.halal_status,
          excluded_ingredient_ids: input.excluded_ingredient_ids,
          status: input.status,
        })
        .eq('id', productId)
        .eq('shop_id', shop.id);

      if (updateErr) return { error: updateErr.message };

      await supabase.from('product_images').delete().eq('product_id', productId);
    } else {
      const uniqueSlug = `${slugify(input.title)}-${Math.floor(1000 + Math.random() * 9000)}`;
      const { data: inserted, error: insertErr } = await supabase
        .from('products')
        .insert([
          {
            shop_id: shop.id,
            recipe_id: input.recipe_id,
            title: input.title,
            slug: uniqueSlug,
            description: input.description,
            price: input.price,
            stock: input.stock,
            kit_type: input.kit_type,
            serving_size: input.serving_size,
            serving_options: input.serving_options,
            weight_gram: input.weight_gram,
            shelf_life_days: input.shelf_life_days,
            storage_info: input.storage_info,
            allergens: input.allergens,
            halal_status: input.halal_status,
            excluded_ingredient_ids: input.excluded_ingredient_ids,
            status: input.status,
          },
        ])
        .select('id')
        .single();

      if (insertErr || !inserted) {
        return { error: insertErr?.message || 'Gagal membuat produk.' };
      }
      productId = inserted.id;
    }

    await supabase.from('product_images').insert(
      input.image_urls.map((url, idx) => ({
        product_id: productId,
        image_url: url,
        is_primary: idx === 0,
        sort_order: idx + 1,
      })),
    );

    await writeAuditLog({
      actorId: user.id,
      action: input.id ? 'product.updated' : 'product.created',
      entity: 'products',
      entityId: productId!,
      afterData: { title: input.title, price: input.price, stock: input.stock, status: input.status },
    });

    revalidatePath('/shop/dashboard/products');
    revalidatePath('/shops');
    revalidatePath(`/shops/${shop.slug}`);
    return { success: true, productId };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menyimpan produk.' };
  }
}

export async function toggleProductStatusAction(productId: string, nextStatus: 'active' | 'inactive') {
  try {
    const { supabase, user, shop } = await requireApprovedShop();
    const idSchema = z.string().uuid().parse(productId);
    const statusVal = z.enum(['active', 'inactive']).parse(nextStatus);

    const { data: existing } = await supabase
      .from('products')
      .select('id, status')
      .eq('id', idSchema)
      .eq('shop_id', shop.id)
      .maybeSingle();

    if (!existing) return { error: 'Produk tidak ditemukan.' };

    if (statusVal === 'active') {
      const prereqErr = await getActivationPrerequisiteError(supabase, shop.id);
      if (prereqErr) {
        return { error: prereqErr };
      }
    }

    const { error } = await supabase
      .from('products')
      .update({ status: statusVal })
      .eq('id', idSchema)
      .eq('shop_id', shop.id);

    if (error) return { error: error.message };

    await writeAuditLog({
      actorId: user.id,
      action: 'product.status_toggled',
      entity: 'products',
      entityId: idSchema,
      beforeData: { status: existing.status },
      afterData: { status: statusVal },
    });

    revalidatePath('/shop/dashboard/products');
    revalidatePath(`/shops/${shop.slug}`);
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengubah status produk.' };
  }
}

const ShopSettingsSchema = z.object({
  name: z.string().trim().min(3).max(80),
  description: z.string().trim().max(1000).optional().default(''),
  address: z.string().trim().min(5).max(500),
  city: z.string().trim().min(2).max(100),
  province: z.enum(INDONESIAN_PROVINCES),
  phone: z.string().trim().min(8).max(20),
  logo_url: z.string().trim().nullable().optional(),
  banner_url: z.string().trim().nullable().optional(),
  is_open: z.boolean(),
  holiday_mode: z.boolean(),
});

export async function updateShopSettingsAction(rawInput: z.infer<typeof ShopSettingsSchema>) {
  try {
    const { supabase, user, shop } = await requireApprovedShop();
    const parsed = ShopSettingsSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Data pengaturan toko tidak valid.' };
    }

    const input = parsed.data;
    const { error } = await supabase
      .from('shops')
      .update({
        name: input.name,
        description: input.description,
        address: input.address,
        city: input.city,
        province: input.province,
        phone: input.phone,
        logo_url: input.logo_url || null,
        banner_url: input.banner_url || null,
        is_open: input.is_open,
        holiday_mode: input.holiday_mode,
      })
      .eq('id', shop.id);

    if (error) return { error: error.message };

    await writeAuditLog({
      actorId: user.id,
      action: 'shop.settings_updated',
      entity: 'shops',
      entityId: shop.id,
      beforeData: { is_open: shop.is_open, holiday_mode: shop.holiday_mode },
      afterData: { is_open: input.is_open, holiday_mode: input.holiday_mode, name: input.name },
    });

    revalidatePath('/shop/dashboard');
    revalidatePath('/shop/dashboard/settings');
    revalidatePath(`/shops/${shop.slug}`);
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal memperbarui pengaturan toko.' };
  }
}

const allowedPaymentIds = PAYMENT_METHOD_OPTIONS.map((m) => m.id) as [string, ...string[]];

const PaymentSettingsSchema = z.object({
  accepted_methods: z.array(z.enum(allowedPaymentIds)).min(1, 'Pilih minimal 1 metode pembayaran'),
  payout_bank_name: z.string().trim().min(2, 'Nama bank wajib diisi').max(60),
  payout_account_number: z
    .string()
    .trim()
    .min(5, 'Nomor rekening minimal 5 digit')
    .max(30)
    .regex(/^[0-9-]+$/, 'Nomor rekening hanya boleh angka'),
  payout_account_holder: z.string().trim().min(2, 'Nama pemilik rekening wajib diisi').max(100),
});

export async function updateShopPaymentSettingsAction(
  rawInput: z.infer<typeof PaymentSettingsSchema>,
) {
  try {
    const { supabase, user, shop } = await requireApprovedShop();
    const parsed = PaymentSettingsSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Pengaturan pembayaran tidak valid.' };
    }

    const input = parsed.data;
    const { error } = await supabase.from('shop_payment_settings').upsert(
      {
        shop_id: shop.id,
        accepted_methods: input.accepted_methods,
        payout_bank_name: input.payout_bank_name,
        payout_account_number: input.payout_account_number,
        payout_account_holder: input.payout_account_holder,
      },
      { onConflict: 'shop_id' },
    );

    if (error) return { error: error.message };

    await writeAuditLog({
      actorId: user.id,
      action: 'shop.payment_settings_updated',
      entity: 'shop_payment_settings',
      entityId: shop.id,
      afterData: {
        accepted_methods: input.accepted_methods,
        payout_bank_name: input.payout_bank_name,
      },
    });

    revalidatePath('/shop/dashboard/payment');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan pembayaran.' };
  }
}

const allowedCourierIds = COURIER_OPTIONS.map((c) => c.id) as [string, ...string[]];

const ShippingSettingsSchema = z.object({
  origin_city: z.string().trim().min(2, 'Kota asal wajib diisi').max(100),
  origin_province: z.enum(INDONESIAN_PROVINCES),
  enabled_couriers: z.array(z.enum(allowedCourierIds)).min(1, 'Pilih minimal 1 kurir'),
  free_shipping_min: z.number().min(0).nullable().optional(),
});

export async function updateShopShippingSettingsAction(
  rawInput: z.infer<typeof ShippingSettingsSchema>,
) {
  try {
    const { supabase, user, shop } = await requireApprovedShop();
    const parsed = ShippingSettingsSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Pengaturan pengiriman tidak valid.' };
    }

    const input = parsed.data;
    const { error } = await supabase.from('shipping_settings').upsert(
      {
        shop_id: shop.id,
        origin_city: input.origin_city,
        origin_province: input.origin_province,
        enabled_couriers: input.enabled_couriers,
        free_shipping_min: input.free_shipping_min || null,
      },
      { onConflict: 'shop_id' },
    );

    if (error) return { error: error.message };

    await writeAuditLog({
      actorId: user.id,
      action: 'shop.shipping_settings_updated',
      entity: 'shipping_settings',
      entityId: shop.id,
      afterData: input,
    });

    revalidatePath('/shop/dashboard/shipping');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan pengiriman.' };
  }
}

async function getActivationPrerequisiteError(
  supabase: Awaited<ReturnType<typeof requireApprovedShop>>['supabase'],
  shopId: string,
): Promise<string | null> {
  const [{ data: pay }, { data: ship }] = await Promise.all([
    supabase
      .from('shop_payment_settings')
      .select('payout_bank_name, payout_account_number, payout_account_holder')
      .eq('shop_id', shopId)
      .maybeSingle(),
    supabase
      .from('shipping_settings')
      .select('enabled_couriers')
      .eq('shop_id', shopId)
      .maybeSingle(),
  ]);

  const missing: string[] = [];
  if (!pay?.payout_bank_name?.trim() || !pay?.payout_account_number?.trim()) {
    missing.push('rekening bank pencairan (Pembayaran)');
  }
  if (!Array.isArray(ship?.enabled_couriers) || ship.enabled_couriers.length === 0) {
    missing.push('minimal 1 kurir pengiriman aktif (Pengiriman)');
  }

  if (missing.length > 0) {
    return `Tidak dapat mengaktifkan produk sebelum Anda melengkapi ${missing.join(' dan ')}. Simpan sebagai "Nonaktif" atau "Draft" terlebih dahulu.`;
  }
  return null;
}

const CloseShopSchema = z.object({
  confirmName: z.string().trim().min(1, 'Ketik nama toko untuk konfirmasi'),
  reason: z.string().trim().min(5, 'Alasan penutupan minimal 5 karakter').max(500),
});

export async function closeOwnShopAction(rawInput: z.infer<typeof CloseShopSchema>) {
  try {
    const { supabase, user, shop } = await requireShopAccess();
    const parsed = CloseShopSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Input penutupan toko tidak valid.' };
    }

    if (parsed.data.confirmName !== shop.name.trim()) {
      return { error: `Nama konfirmasi tidak cocok. Ketik "${shop.name}" persis.` };
    }

    const { error } = await supabase.rpc('transition_shop_status', {
      p_shop_id: shop.id,
      p_next_status: 'closed',
      p_reason: parsed.data.reason,
      p_actor_id: user.id,
    });

    if (error) {
      return { error: error.message };
    }

    revalidatePath('/shop/dashboard');
    revalidatePath('/shop/status');
    revalidatePath('/shops');
    revalidatePath(`/shops/${shop.slug}`);
    revalidatePath('/admin');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menutup toko.' };
  }
}

function extractBucketObjectPath(urlOrPath: string | null | undefined, bucket: string): string | null {
  if (!urlOrPath) return null;
  if (!urlOrPath.startsWith('http://') && !urlOrPath.startsWith('https://')) {
    return urlOrPath;
  }
  const marker = `/object/public/${bucket}/`;
  const idx = urlOrPath.indexOf(marker);
  if (idx >= 0) {
    return decodeURIComponent(urlOrPath.slice(idx + marker.length).split('?')[0]);
  }
  return null;
}

export async function deleteShopPermanentlyAction(confirmName: string) {
  try {
    const { supabase, user, shop } = await requireShopAccess();
    const trimmed = z.string().trim().min(1, 'Ketik nama toko untuk konfirmasi').parse(confirmName);

    if (trimmed !== shop.name.trim()) {
      return { error: `Nama konfirmasi tidak cocok. Ketik "${shop.name}" persis.` };
    }

    const { data, error } = await supabase.rpc('delete_shop_permanently', {
      p_shop_id: shop.id,
      p_confirm_name: trimmed,
      p_actor_id: user.id,
    });

    if (error) {
      return { error: error.message };
    }

    const payload = (data as {
      document_paths?: string[];
      asset_urls?: string[];
      logo_url?: string | null;
      banner_url?: string | null;
    } | null) ?? {};

    // Clean up storage objects using admin client when available, falling back to owner client
    const storageClient = createAdminClient() ?? supabase;
    const docPaths = (payload.document_paths || []).filter(Boolean);
    if (docPaths.length > 0) {
      await storageClient.storage.from('shop-documents').remove(docPaths);
    }
    const shopAssets = [payload.logo_url, payload.banner_url]
      .map((u) => extractBucketObjectPath(u, 'shop-assets'))
      .filter((p): p is string => Boolean(p));
    if (shopAssets.length > 0) {
      await storageClient.storage.from('shop-assets').remove(shopAssets);
    }
    const productImgPaths = (payload.asset_urls || [])
      .map((u) => extractBucketObjectPath(u, 'product-images'))
      .filter((p): p is string => Boolean(p));
    if (productImgPaths.length > 0) {
      await storageClient.storage.from('product-images').remove(productImgPaths);
    }

    revalidatePath('/shop/dashboard');
    revalidatePath('/shop/status');
    revalidatePath('/shop/register');
    revalidatePath('/shops');
    revalidatePath('/admin');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menghapus toko permanen.' };
  }
}
