'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';

const AddCartSchema = z.object({
  productId: z.string().uuid('Produk tidak valid'),
  servingSize: z.number().int().min(1).max(20),
  quantity: z.number().int().min(1).max(99),
});

export async function addToCartAction(rawInput: z.infer<typeof AddCartSchema>) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = AddCartSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Input keranjang tidak valid.' };
    }

    const { productId, servingSize, quantity } = parsed.data;

    // Validate product & shop status & stock
    const { data: product, error: prodErr } = await supabase
      .from('products')
      .select('id, stock, status, shops!inner(id, owner_id, status, is_open, holiday_mode)')
      .eq('id', productId)
      .maybeSingle();

    if (prodErr || !product) {
      return { error: 'Produk tidak ditemukan.' };
    }

    const shopInfo = product.shops as unknown as {
      owner_id: string;
      status: string;
      is_open: boolean;
      holiday_mode: boolean;
    };

    if (shopInfo.owner_id === user.id) {
      return { error: 'Pemilik toko tidak dapat membeli produk dari toko sendiri.' };
    }

    if (product.status !== 'active' || shopInfo.status !== 'approved') {
      return { error: 'Produk ini tidak tersedia.' };
    }

    if (!shopInfo.is_open || shopInfo.holiday_mode) {
      return { error: 'Toko sedang tutup atau dalam mode libur.' };
    }

    if (product.stock < quantity) {
      return { error: `Stok tidak mencukupi (tersisa ${product.stock}).` };
    }

    // Get or create cart
    let { data: cart } = await supabase
      .from('carts')
      .select('id')
      .eq('user_id', user.id)
      .maybeSingle();

    if (!cart) {
      const { data: createdCart, error: cartErr } = await supabase
        .from('carts')
        .insert([{ user_id: user.id }])
        .select('id')
        .single();
      if (cartErr || !createdCart) {
        return { error: cartErr?.message || 'Gagal membuat keranjang.' };
      }
      cart = createdCart;
    }

    const { data: existingItem } = await supabase
      .from('cart_items')
      .select('id, quantity')
      .eq('cart_id', cart.id)
      .eq('product_id', productId)
      .eq('serving_size', servingSize)
      .maybeSingle();

    if (existingItem) {
      const nextQty = existingItem.quantity + quantity;
      if (nextQty > product.stock) {
        return { error: `Total melebihi stok tersedia (${product.stock}).` };
      }
      const { error: updateErr } = await supabase
        .from('cart_items')
        .update({ quantity: nextQty })
        .eq('id', existingItem.id);
      if (updateErr) return { error: updateErr.message };
    } else {
      const { error: insertErr } = await supabase.from('cart_items').insert([
        {
          cart_id: cart.id,
          product_id: productId,
          serving_size: servingSize,
          quantity,
        },
      ]);
      if (insertErr) return { error: insertErr.message };
    }

    revalidatePath('/cart');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menambahkan ke keranjang.' };
  }
}

export async function updateCartItemQuantityAction(cartItemId: string, quantity: number) {
  try {
    const { supabase } = await requireUser();
    const id = z.string().uuid().parse(cartItemId);
    const qty = z.number().int().min(1).max(99).parse(quantity);

    const { data: item } = await supabase
      .from('cart_items')
      .select('id, product_id, products(stock)')
      .eq('id', id)
      .maybeSingle();

    if (!item) return { error: 'Item keranjang tidak ditemukan.' };
    const prodStock = (item.products as unknown as { stock: number } | null)?.stock ?? 0;
    if (qty > prodStock) {
      return { error: `Stok maksimal hanya ${prodStock}.` };
    }

    const { error } = await supabase.from('cart_items').update({ quantity: qty }).eq('id', id);
    if (error) return { error: error.message };

    revalidatePath('/cart');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal mengubah jumlah.' };
  }
}

export async function removeCartItemAction(cartItemId: string) {
  try {
    const { supabase } = await requireUser();
    const id = z.string().uuid().parse(cartItemId);

    const { error } = await supabase.from('cart_items').delete().eq('id', id);
    if (error) return { error: error.message };

    revalidatePath('/cart');
    return { success: true };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menghapus item.' };
  }
}
