'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import { calculateDomesticShippingFee, isSameCity } from '@/lib/shipping';
import { writeAuditLog } from '@/lib/audit';
import { checkRateLimit } from '@/lib/rate-limit';
import { INDONESIAN_PROVINCES, type CourierCode, type PaymentMethodCode } from '@/lib/constants/indonesia';

const AddressSchema = z.object({
  label: z.string().trim().min(2, 'Label alamat wajib diisi').max(40),
  recipient_name: z.string().trim().min(2, 'Nama penerima wajib diisi').max(100),
  phone: z
    .string()
    .trim()
    .min(8, 'Nomor telepon minimal 8 digit')
    .max(20)
    .regex(/^[0-9+\-\s()]+$/, 'Format nomor telepon tidak valid'),
  province: z.enum(INDONESIAN_PROVINCES),
  city: z.string().trim().min(2, 'Kota/Kabupaten wajib diisi').max(100),
  postal_code: z.string().trim().regex(/^[0-9]{5}$/, 'Kode pos harus 5 digit angka'),
  street_address: z.string().trim().min(8, 'Alamat jalan minimal 8 karakter').max(500),
});

export async function createAddressAction(rawInput: z.infer<typeof AddressSchema>) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = AddressSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Data alamat tidak valid.' };
    }

    const { data, error } = await supabase
      .from('addresses')
      .insert([{ ...parsed.data, user_id: user.id }])
      .select('*')
      .single();

    if (error || !data) return { error: error?.message || 'Gagal menyimpan alamat.' };
    revalidatePath('/checkout');
    return { success: true, address: data };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal menyimpan alamat.' };
  }
}

const CheckoutSubmitSchema = z.object({
  addressId: z.string().uuid('Pilih alamat pengiriman'),
  paymentMethod: z.string().min(2, 'Pilih metode pembayaran'),
  shopCouriers: z.record(z.string().uuid(), z.string().min(2)),
  buyNow: z
    .object({
      productId: z.string().uuid(),
      servingSize: z.number().int().min(1),
      quantity: z.number().int().min(1),
    })
    .optional(),
});

export async function createOrderAction(rawInput: z.infer<typeof CheckoutSubmitSchema>) {
  try {
    const { supabase, user } = await requireUser();
    const rate = checkRateLimit(`order:${user.id}`, 10, 60_000);
    if (!rate.allowed) {
      return { error: `Terlalu banyak permintaan checkout. Coba lagi dalam ${rate.retryAfterSec} detik.` };
    }
    const parsed = CheckoutSubmitSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || 'Data checkout tidak valid.' };
    }

    const { addressId, paymentMethod, shopCouriers, buyNow } = parsed.data;

    // 1. Fetch & verify address
    const { data: address } = await supabase
      .from('addresses')
      .select('*')
      .eq('id', addressId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!address) {
      return { error: 'Alamat pengiriman tidak ditemukan.' };
    }

    // 2. Load items (either Buy Now single item or Cart items)
    type CheckoutLine = {
      productId: string;
      recipeId: number;
      title: string;
      kitType: string;
      servingSize: number;
      unitPrice: number;
      weightGram: number;
      quantity: number;
      stock: number;
      productStatus: string;
      shop: {
        id: string;
        owner_id: string;
        name: string;
        city: string;
        province: string;
        status: string;
        is_open: boolean;
        holiday_mode: boolean;
        commission_rate: number;
      };
    };

    const lines: CheckoutLine[] = [];

    if (buyNow) {
      const { data: prod } = await supabase
        .from('products')
        .select(
          'id, recipe_id, title, price, stock, kit_type, serving_size, serving_options, weight_gram, status, shops!inner(id, owner_id, name, city, province, status, is_open, holiday_mode, commission_rate)',
        )
        .eq('id', buyNow.productId)
        .maybeSingle();

      if (!prod) return { error: 'Produk tidak ditemukan.' };

      const opts = (prod.serving_options as { serving_size: number; price: number; weight_gram: number }[] | null) || [];
      const matchedOpt = opts.find((o) => o.serving_size === buyNow.servingSize);

      lines.push({
        productId: prod.id,
        recipeId: Number(prod.recipe_id),
        title: prod.title,
        kitType: prod.kit_type,
        servingSize: buyNow.servingSize,
        unitPrice: Number(matchedOpt?.price ?? prod.price),
        weightGram: Number(matchedOpt?.weight_gram ?? prod.weight_gram),
        quantity: buyNow.quantity,
        stock: prod.stock,
        productStatus: prod.status,
        shop: prod.shops as unknown as CheckoutLine['shop'],
      });
    } else {
      const { data: cart } = await supabase
        .from('carts')
        .select('id')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!cart) return { error: 'Keranjang Anda kosong.' };

      const { data: cartItems } = await supabase
        .from('cart_items')
        .select(
          'serving_size, quantity, products!inner(id, recipe_id, title, price, stock, kit_type, serving_size, serving_options, weight_gram, status, shops!inner(id, owner_id, name, city, province, status, is_open, holiday_mode, commission_rate))',
        )
        .eq('cart_id', cart.id);

      if (!cartItems || cartItems.length === 0) {
        return { error: 'Keranjang Anda kosong.' };
      }

      for (const row of cartItems) {
        const prod = row.products as unknown as {
          id: string;
          recipe_id: number;
          title: string;
          price: number;
          stock: number;
          kit_type: string;
          serving_size: number;
          serving_options: { serving_size: number; price: number; weight_gram: number }[] | null;
          weight_gram: number;
          status: string;
          shops: CheckoutLine['shop'];
        };
        const opts = prod.serving_options || [];
        const matchedOpt = opts.find((o) => o.serving_size === row.serving_size);
        lines.push({
          productId: prod.id,
          recipeId: Number(prod.recipe_id),
          title: prod.title,
          kitType: prod.kit_type,
          servingSize: row.serving_size,
          unitPrice: Number(matchedOpt?.price ?? prod.price),
          weightGram: Number(matchedOpt?.weight_gram ?? prod.weight_gram),
          quantity: row.quantity,
          stock: prod.stock,
          productStatus: prod.status,
          shop: prod.shops,
        });
      }
    }

    // 3. Group by shop and validate stock + shop open status
    const groups = new Map<
      string,
      { shop: CheckoutLine['shop']; lines: CheckoutLine[]; subtotal: number; totalWeight: number }
    >();

    for (const line of lines) {
      if (line.shop.owner_id === user.id) {
        return { error: `Pemilik toko tidak dapat membeli produk dari toko sendiri (${line.shop.name}).` };
      }
      if (line.productStatus !== 'active' || line.stock < line.quantity) {
        return { error: `Stok produk "${line.title}" tidak mencukupi (tersisa ${line.stock}).` };
      }
      if (line.shop.status !== 'approved' || !line.shop.is_open || line.shop.holiday_mode) {
        return { error: `Toko "${line.shop.name}" sedang tutup atau dalam mode libur.` };
      }
      const existing = groups.get(line.shop.id) || {
        shop: line.shop,
        lines: [],
        subtotal: 0,
        totalWeight: 0,
      };
      existing.lines.push(line);
      existing.subtotal += line.unitPrice * line.quantity;
      existing.totalWeight += line.weightGram * line.quantity;
      groups.set(line.shop.id, existing);
    }

    // 4. Validate courier, shipping fee, and accepted payment methods intersection per shop
    let subtotalAll = 0;
    let shippingAll = 0;
    let commonPaymentMethods: string[] | null = null;

    const shopPlans: Array<{
      shop: CheckoutLine['shop'];
      lines: CheckoutLine[];
      subtotal: number;
      shippingCost: number;
      commissionRate: number;
      commissionAmount: number;
      courier: CourierCode;
    }> = [];

    for (const [shopId, group] of groups.entries()) {
      const [{ data: shipSettings }, { data: acceptedRpc }] = await Promise.all([
        supabase.from('shipping_settings').select('*').eq('shop_id', shopId).maybeSingle(),
        supabase.rpc('get_shop_accepted_methods', { p_shop_id: shopId }),
      ]);

      const enabledCouriers: string[] = shipSettings?.enabled_couriers || ['jne', 'jnt', 'sicepat'];
      const chosenCourier = shopCouriers[shopId] as CourierCode | undefined;
      if (!chosenCourier || !enabledCouriers.includes(chosenCourier)) {
        return { error: `Pilih kurir yang valid untuk toko ${group.shop.name}.` };
      }

      const originCity = shipSettings?.origin_city || group.shop.city;
      const originProvince = shipSettings?.origin_province || group.shop.province;

      const shipCalc = calculateDomesticShippingFee({
        courier: chosenCourier,
        originCity,
        originProvince,
        destCity: address.city,
        destProvince: address.province,
        totalWeightGram: group.totalWeight,
        subtotal: group.subtotal,
        freeShippingMin: shipSettings?.free_shipping_min ? Number(shipSettings.free_shipping_min) : null,
      });

      if (!shipCalc.allowed) {
        return { error: shipCalc.reason || `Kurir tidak tersedia untuk ${group.shop.name}.` };
      }

      const shopMethods: string[] = (acceptedRpc as string[] | null) || [
        'qris',
        'va_bca',
        'va_bni',
        'va_mandiri',
        'dana',
        'gopay',
        'ovo',
        'shopeepay',
      ];
      // Filter out COD unless same city
      const sameCity = isSameCity(originCity, originProvince, address.city, address.province);
      const effectiveMethods = shopMethods.filter((m) => (m === 'cod' ? sameCity : true));

      if (commonPaymentMethods === null) {
        commonPaymentMethods = effectiveMethods;
      } else {
        commonPaymentMethods = commonPaymentMethods.filter((m) => effectiveMethods.includes(m));
      }

      const commRate = Number(group.shop.commission_rate ?? 5);
      const commAmount = Math.round((group.subtotal * commRate) / 100);

      subtotalAll += group.subtotal;
      shippingAll += shipCalc.fee;

      shopPlans.push({
        shop: group.shop,
        lines: group.lines,
        subtotal: group.subtotal,
        shippingCost: shipCalc.fee,
        commissionRate: commRate,
        commissionAmount: commAmount,
        courier: chosenCourier,
      });
    }

    if (!commonPaymentMethods || !commonPaymentMethods.includes(paymentMethod as PaymentMethodCode)) {
      return {
        error: 'Metode pembayaran yang dipilih tidak didukung oleh semua toko di keranjang Anda.',
      };
    }

    const grandTotal = subtotalAll + shippingAll;
    const orderNumber = `ENK-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    // 5. Insert Order
    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .insert([
        {
          order_number: orderNumber,
          user_id: user.id,
          address_snapshot: {
            recipient_name: address.recipient_name,
            phone: address.phone,
            province: address.province,
            city: address.city,
            postal_code: address.postal_code,
            street_address: address.street_address,
          },
          payment_method: paymentMethod,
          payment_status: 'unpaid',
          subtotal: subtotalAll,
          shipping_total: shippingAll,
          grand_total: grandTotal,
          expires_at: expiresAt,
        },
      ])
      .select('id')
      .single();

    if (orderErr || !order) {
      return { error: orderErr?.message || 'Gagal membuat pesanan.' };
    }

    // 6. Insert Shop Orders, Order Items, and Shipments
    for (const plan of shopPlans) {
      const { data: shopOrder, error: soErr } = await supabase
        .from('shop_orders')
        .insert([
          {
            order_id: order.id,
            shop_id: plan.shop.id,
            status: 'awaiting_payment',
            subtotal: plan.subtotal,
            shipping_cost: plan.shippingCost,
            commission_rate: plan.commissionRate,
            commission_amount: plan.commissionAmount,
            courier: plan.courier,
          },
        ])
        .select('id')
        .single();

      if (soErr || !shopOrder) {
        return { error: soErr?.message || 'Gagal membuat rincian pesanan toko.' };
      }

      const { error: itemsErr } = await supabase.from('order_items').insert(
        plan.lines.map((l) => ({
          shop_order_id: shopOrder.id,
          product_id: l.productId,
          recipe_id: l.recipeId,
          title_snapshot: l.title,
          kit_type_snapshot: l.kitType,
          serving_size: l.servingSize,
          unit_price: l.unitPrice,
          quantity: l.quantity,
          line_total: l.unitPrice * l.quantity,
          weight_gram: l.weightGram,
        })),
      );
      if (itemsErr) return { error: itemsErr.message };

      await supabase.from('shipments').insert([
        {
          shop_order_id: shopOrder.id,
          courier: plan.courier,
          status: 'pending',
        },
      ]);
    }

    // 7. Create Mock Payment record
    const vaPrefix =
      paymentMethod === 'va_bca'
        ? '8801'
        : paymentMethod === 'va_bni'
        ? '8802'
        : paymentMethod === 'va_mandiri'
        ? '8803'
        : null;
    const vaNumber = vaPrefix ? `${vaPrefix}${Math.floor(1000000000 + Math.random() * 8999999999)}` : null;

    await supabase.from('payments').insert([
      {
        order_id: order.id,
        method: paymentMethod,
        amount: grandTotal,
        status: 'pending',
        va_number: vaNumber,
        qris_payload: paymentMethod === 'qris' ? `ENAKNYO-QRIS-${orderNumber}-${grandTotal}` : null,
      },
    ]);

    await writeAuditLog({
      actorId: user.id,
      action: 'order.created',
      entity: 'orders',
      entityId: order.id,
      afterData: { order_number: orderNumber, grand_total: grandTotal, payment_method: paymentMethod },
    });

    revalidatePath('/orders');
    return { success: true, orderId: order.id };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Gagal memproses checkout.' };
  }
}
