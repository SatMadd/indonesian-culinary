'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { addToCartAction } from '@/app/cart/actions';
import { formatIDR } from '@/lib/format';
import type { Product, ServingOption, ShopReview } from '@/types';
import {
  ArrowLeft,
  Store,
  MapPin,
  ShoppingCart,
  Zap,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Clock,
  Thermometer,
  AlertTriangle,
  Loader2,
  Star,
} from 'lucide-react';

export default function ProductDetailClient({
  product,
  productRating,
  shopRating,
  reviews = [],
}: {
  product: Product;
  productRating?: { avg_rating: number; review_count: number } | null;
  shopRating?: { avg_rating: number; review_count: number } | null;
  reviews?: ShopReview[];
}) {
  const router = useRouter();
  const options: ServingOption[] =
    product.serving_options && product.serving_options.length > 0
      ? product.serving_options
      : [
          {
            serving_size: product.serving_size,
            price: Number(product.price),
            weight_gram: product.weight_gram,
          },
        ];

  const [selectedOption, setSelectedOption] = useState<ServingOption>(options[0]);
  const [quantity, setQuantity] = useState(1);
  const [loadingAction, setLoadingAction] = useState<'cart' | 'buy' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const mainImage =
    product.product_images?.[0]?.image_url ||
    product.recipes_db?.image_url ||
    'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=800&auto=format&fit=crop&q=80';

  const excludedSet = new Set(product.excluded_ingredient_ids || []);
  const recipeIngredients = product.recipes_db?.recipe_ingredients || [];

  const handleAddToCart = async (redirectToBuyNow: boolean) => {
    setFeedback(null);
    setLoadingAction(redirectToBuyNow ? 'buy' : 'cart');
    try {
      const res = await addToCartAction({
        productId: product.id,
        servingSize: selectedOption.serving_size,
        quantity,
      });

      if (res.error) {
        if (res.error.toLowerCase().includes('masuk')) {
          router.push(`/login?next=${encodeURIComponent(`/products/${product.slug}`)}`);
          return;
        }
        setFeedback({ type: 'error', message: res.error });
        return;
      }

      window.dispatchEvent(new Event('cart-updated'));

      if (redirectToBuyNow) {
        router.push(
          `/checkout?buyNow=${encodeURIComponent(product.id)}&serving=${selectedOption.serving_size}&qty=${quantity}`,
        );
      } else {
        setFeedback({ type: 'success', message: 'Kit berhasil ditambahkan ke keranjang!' });
      }
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto py-6 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-2">
        <Link
          href={product.shops?.slug ? `/shops/${product.shops.slug}` : '/shops'}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-muted hover:text-primary"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Toko</span>
        </Link>

        {product.recipes_db?.slug && (
          <Link
            href={`/recipes/${product.recipes_db.slug}`}
            className="text-xs font-bold text-primary hover:underline"
          >
            Lihat Resep Lengkap →
          </Link>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Photos + Safety Info */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="relative aspect-[4/3] rounded-2xl overflow-hidden border border-border bg-surface-muted">
            <Image src={mainImage} alt={product.title} fill className="object-cover" priority />
          </div>

          <div className="bg-surface border border-border rounded-2xl p-4 grid grid-cols-2 gap-3 text-xs">
            <div className="flex items-start gap-2">
              <Clock className="w-4 h-4 text-secondary mt-0.5" />
              <div>
                <span className="text-[10px] font-bold uppercase text-ink-muted block">Masa Simpan</span>
                <span className="font-bold text-ink">{product.shelf_life_days} Hari</span>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-primary mt-0.5" />
              <div>
                <span className="text-[10px] font-bold uppercase text-ink-muted block">Kehalalan</span>
                <span className="font-bold text-ink">
                  {product.halal_status === 'halal_certified'
                    ? 'Sertifikat Halal'
                    : product.halal_status === 'self_declared'
                    ? 'Halal'
                    : 'Non-Halal'}
                </span>
              </div>
            </div>
            <div className="col-span-2 flex items-start gap-2 pt-2 border-t border-border">
              <Thermometer className="w-4 h-4 text-primary mt-0.5" />
              <div>
                <span className="text-[10px] font-bold uppercase text-ink-muted block">Penyimpanan</span>
                <span className="font-medium text-ink">{product.storage_info}</span>
              </div>
            </div>
            {product.allergens && product.allergens.length > 0 && (
              <div className="col-span-2 flex items-start gap-2 pt-2 border-t border-border">
                <AlertTriangle className="w-4 h-4 text-accent mt-0.5" />
                <div>
                  <span className="text-[10px] font-bold uppercase text-ink-muted block">Alergen</span>
                  <span className="font-medium text-accent">{product.allergens.join(', ')}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Info, Variants, Purchase */}
        <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-6 flex flex-col gap-5">
          {product.shops && (
            <Link
              href={`/shops/${product.shops.slug}`}
              className="inline-flex items-center gap-2 self-start px-3 py-1.5 rounded-xl bg-surface-muted border border-border hover:border-primary text-xs font-bold text-ink"
            >
              <Store className="w-3.5 h-3.5 text-primary" />
              <span>{product.shops.name}</span>
              <span className="text-ink-muted font-normal flex items-center gap-0.5">
                <MapPin className="w-3 h-3" />
                {product.shops.city}
              </span>
              {shopRating && (
                <span className="inline-flex items-center gap-0.5 text-secondary font-mono">
                  <Star className="w-3 h-3 fill-secondary" />
                  {shopRating.avg_rating.toFixed(1)}
                </span>
              )}
            </Link>
          )}

          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-secondary/15 text-secondary text-[10px] font-bold uppercase">
                {product.kit_type === 'raw' ? 'Bahan Segar Mentah' : 'Setengah Matang / Siap Masak'}
              </span>
              {productRating && productRating.review_count > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-bold font-mono">
                  <Star className="w-3 h-3 fill-primary" />
                  {productRating.avg_rating.toFixed(1)} ({productRating.review_count} ulasan)
                </span>
              )}
            </div>
            <h1 className="text-2xl font-semibold font-display text-ink mt-2">{product.title}</h1>
            <p className="text-xs text-ink-muted mt-1 leading-relaxed">{product.description}</p>
          </div>

          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-extrabold font-mono text-primary">
              {formatIDR(Number(selectedOption.price))}
            </span>
            <span className="text-xs text-ink-muted font-mono">
              • {selectedOption.weight_gram} gram • Stok {product.stock}
            </span>
          </div>

          {/* Serving Variants */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold text-ink">Pilih Varian Porsi</span>
            <div className="flex flex-wrap gap-2">
              {options.map((opt) => {
                const active = opt.serving_size === selectedOption.serving_size;
                return (
                  <button
                    key={opt.serving_size}
                    type="button"
                    onClick={() => setSelectedOption(opt)}
                    className={`px-4 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      active
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface-muted border-border text-ink hover:border-primary'
                    }`}
                  >
                    {opt.serving_size} Porsi — {formatIDR(Number(opt.price))}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quantity + Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border">
            <div className="flex items-center border border-border rounded-xl bg-bg overflow-hidden">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="w-9 h-10 font-bold text-ink hover:bg-surface-muted cursor-pointer"
              >
                -
              </button>
              <span className="w-10 text-center text-xs font-mono font-bold text-ink">{quantity}</span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(product.stock || 1, q + 1))}
                className="w-9 h-10 font-bold text-ink hover:bg-surface-muted cursor-pointer"
              >
                +
              </button>
            </div>

            <button
              type="button"
              disabled={product.stock <= 0 || !!loadingAction}
              onClick={() => handleAddToCart(false)}
              className="flex-1 min-w-[160px] h-10 px-4 rounded-xl border border-primary text-primary hover:bg-primary/10 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loadingAction === 'cart' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />}
              <span>{product.stock <= 0 ? 'Stok Habis' : 'Tambah ke Keranjang'}</span>
            </button>

            <button
              type="button"
              disabled={product.stock <= 0 || !!loadingAction}
              onClick={() => handleAddToCart(true)}
              className="flex-1 min-w-[160px] h-10 px-4 rounded-xl bg-primary hover:bg-primary/90 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loadingAction === 'buy' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              <span>Beli Sekarang</span>
            </button>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-primary/10 border-primary/25 text-primary'
                  : 'bg-accent/10 border-accent/25 text-accent'
              }`}
            >
              <span>{feedback.message}</span>
              {feedback.type === 'success' && (
                <Link href="/cart" className="underline font-bold">
                  Lihat Keranjang →
                </Link>
              )}
            </div>
          )}

          {/* Included vs Excluded Ingredients */}
          {recipeIngredients.length > 0 && (
            <div className="flex flex-col gap-2 pt-3 border-t border-border">
              <span className="text-xs font-bold text-ink">Isi Paket Bahan</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {recipeIngredients
                  .slice()
                  .sort((a, b) => a.sort_order - b.sort_order)
                  .map((ri) => {
                    const isExcluded = excludedSet.has(Number(ri.ingredient_id));
                    const label =
                      ri.quantity && ri.unit && ri.ingredients?.name
                        ? `${ri.quantity} ${ri.unit} ${ri.ingredients.name}`
                        : ri.notes || ri.ingredients?.name || '';
                    return (
                      <div
                        key={ri.id}
                        className={`flex items-start gap-2 p-2 rounded-lg border text-xs ${
                          isExcluded
                            ? 'bg-accent/5 border-accent/20 text-ink-muted'
                            : 'bg-surface-muted border-border text-ink'
                        }`}
                      >
                        {isExcluded ? (
                          <XCircle className="w-3.5 h-3.5 text-accent flex-shrink-0 mt-0.5" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-primary flex-shrink-0 mt-0.5" />
                        )}
                        <div>
                          <span className={isExcluded ? 'line-through' : 'font-medium'}>{label}</span>
                          {isExcluded && (
                            <span className="block text-[10px] text-accent font-semibold">
                              Tidak termasuk (siapkan sendiri)
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Verified Buyer Reviews */}
          <div className="flex flex-col gap-3 pt-3 border-t border-border">
            <span className="text-xs font-bold text-ink">
              Ulasan Pembeli Terverifikasi ({reviews.length})
            </span>
            {reviews.length === 0 ? (
              <p className="text-xs text-ink-muted">Belum ada ulasan untuk produk meal-kit ini.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-3 rounded-xl bg-surface-muted border border-border text-xs flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 font-bold text-secondary font-mono">
                        <Star className="w-3.5 h-3.5 fill-secondary" />
                        {rev.rating}/5
                      </span>
                      <span className="text-[10px] text-ink-muted font-mono">
                        {new Date(rev.created_at).toLocaleDateString('id-ID')}
                      </span>
                    </div>
                    {rev.comment && <p className="text-ink">{rev.comment}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
