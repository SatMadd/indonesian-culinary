'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { removeCartItemAction, updateCartItemQuantityAction } from './actions';
import { formatIDR } from '@/lib/format';
import type { CartItemWithProduct } from './page';
import {
  ShoppingCart,
  Store,
  Trash2,
  ArrowRight,
  AlertCircle,
  MapPin,
} from 'lucide-react';

function getUnitPrice(item: CartItemWithProduct): number {
  const opts = item.products.serving_options || [];
  const matched = opts.find((o) => o.serving_size === item.serving_size);
  return Number(matched?.price ?? item.products.price);
}

export default function CartClient({ initialItems }: { initialItems: CartItemWithProduct[] }) {
  const router = useRouter();
  const [items, setItems] = useState<CartItemWithProduct[]>(initialItems);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const groupedByShop = items.reduce<
    Record<
      string,
      {
        shop: CartItemWithProduct['products']['shops'];
        items: CartItemWithProduct[];
        subtotal: number;
      }
    >
  >((acc, item) => {
    const shop = item.products.shops;
    if (!acc[shop.id]) {
      acc[shop.id] = { shop, items: [], subtotal: 0 };
    }
    acc[shop.id].items.push(item);
    acc[shop.id].subtotal += getUnitPrice(item) * item.quantity;
    return acc;
  }, {});

  const shopGroups = Object.values(groupedByShop);
  const grandSubtotal = shopGroups.reduce((s, g) => s + g.subtotal, 0);

  const handleQtyChange = async (item: CartItemWithProduct, nextQty: number) => {
    if (nextQty < 1 || busyId) return;
    setBusyId(item.id);
    setErrorMsg('');
    const res = await updateCartItemQuantityAction(item.id, nextQty);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, quantity: nextQty } : i)));
      window.dispatchEvent(new Event('cart-updated'));
    }
    setBusyId(null);
  };

  const handleRemove = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    setErrorMsg('');
    const res = await removeCartItemAction(id);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setItems((prev) => prev.filter((i) => i.id !== id));
      window.dispatchEvent(new Event('cart-updated'));
      router.refresh();
    }
    setBusyId(null);
  };

  return (
    <div className="w-full max-w-4xl mx-auto py-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border">
        <div>
          <h1 className="text-2xl font-semibold font-display text-ink">Keranjang Belanja</h1>
          <p className="text-xs text-ink-muted">
            Paket meal-kit dikelompokkan per toko untuk pengiriman masing-masing.
          </p>
        </div>
        <Link href="/?tab=kit" className="text-xs font-bold text-primary hover:underline">
          + Tambah Kit Lainnya
        </Link>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {items.length === 0 ? (
        <div className="bg-surface border border-border rounded-2xl p-12 text-center flex flex-col items-center gap-4">
          <ShoppingCart className="w-12 h-12 text-ink-muted" />
          <h2 className="text-base font-bold text-ink">Keranjang Anda Kosong</h2>
          <p className="text-xs text-ink-muted max-w-sm">
            Jelajahi paket meal-kit Nusantara segar dari toko mitra terpercaya kami.
          </p>
          <Link
            href="/?tab=kit"
            className="px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
          >
            Mulai Belanja Kit
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {shopGroups.map(({ shop, items: groupItems, subtotal }) => {
            const shopUnavailable = !shop.is_open || shop.holiday_mode || shop.status !== 'approved';
            return (
              <div
                key={shop.id}
                className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
                  <Link
                    href={`/shops/${shop.slug}`}
                    className="flex items-center gap-2 text-sm font-bold text-ink hover:text-primary"
                  >
                    <Store className="w-4 h-4 text-primary" />
                    <span>{shop.name}</span>
                    <span className="text-xs font-normal text-ink-muted flex items-center gap-0.5">
                      <MapPin className="w-3 h-3" />
                      {shop.city}
                    </span>
                  </Link>
                  {shopUnavailable && (
                    <span className="px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-bold">
                      Toko Sedang Tutup / Libur
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-3">
                  {groupItems.map((item) => {
                    const unitPrice = getUnitPrice(item);
                    const thumb =
                      item.products.product_images?.[0]?.image_url ||
                      item.products.recipes_db?.image_url ||
                      'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=400';
                    const outOfStock = item.products.stock < item.quantity || item.products.status !== 'active';

                    return (
                      <div
                        key={item.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3 rounded-xl bg-surface-muted border border-border"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative w-16 h-16 rounded-xl overflow-hidden border border-border flex-shrink-0">
                            <Image src={thumb} alt={item.products.title} fill className="object-cover" />
                          </div>
                          <div className="min-w-0">
                            <Link
                              href={`/products/${item.products.slug}`}
                              className="text-sm font-bold text-ink hover:text-primary truncate block"
                            >
                              {item.products.title}
                            </Link>
                            <p className="text-[11px] text-ink-muted">
                              {item.serving_size} Porsi •{' '}
                              {item.products.kit_type === 'raw' ? 'Mentah' : 'Setengah Matang'} • Stok{' '}
                              {item.products.stock}
                            </p>
                            <p className="text-xs font-bold font-mono text-primary mt-0.5">
                              {formatIDR(unitPrice)}
                            </p>
                            {outOfStock && (
                              <span className="text-[10px] font-bold text-accent">
                                Stok tidak mencukupi / produk nonaktif
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3">
                          <div className="flex items-center border border-border rounded-lg bg-surface">
                            <button
                              type="button"
                              disabled={busyId === item.id || item.quantity <= 1}
                              onClick={() => handleQtyChange(item, item.quantity - 1)}
                              className="w-8 h-8 font-bold text-ink disabled:opacity-40 cursor-pointer"
                            >
                              -
                            </button>
                            <span className="w-8 text-center text-xs font-mono font-bold text-ink">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={busyId === item.id || item.quantity >= item.products.stock}
                              onClick={() => handleQtyChange(item, item.quantity + 1)}
                              className="w-8 h-8 font-bold text-ink disabled:opacity-40 cursor-pointer"
                            >
                              +
                            </button>
                          </div>

                          <span className="text-xs font-extrabold font-mono text-ink min-w-[90px] text-right">
                            {formatIDR(unitPrice * item.quantity)}
                          </span>

                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleRemove(item.id)}
                            className="p-2 text-ink-muted hover:text-accent cursor-pointer"
                            title="Hapus item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
                  <span className="text-ink-muted font-semibold">Subtotal Toko</span>
                  <span className="font-mono font-bold text-ink">{formatIDR(subtotal)}</span>
                </div>
              </div>
            );
          })}

          {/* Summary */}
          <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs text-ink-muted block">Total Belanja ({shopGroups.length} Toko)</span>
              <span className="text-xl font-extrabold font-mono text-primary">
                {formatIDR(grandSubtotal)}
              </span>
              <span className="text-[11px] text-ink-muted block">
                Ongkos kirim per toko akan dihitung saat memilih alamat & kurir di halaman checkout.
              </span>
            </div>

            <Link
              href="/checkout"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
            >
              <span>Lanjut ke Checkout</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
