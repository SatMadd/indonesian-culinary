'use client';

import { useState, useEffect, useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import {
  Heart,
  Clock,
  User,
  ChefHat,
  ArrowLeft,
  CheckCircle,
  Play,
  Edit,
  Trash2,
  Store,
  MapPin,
  ShoppingCart,
  Star,
} from 'lucide-react';
import type { Product, Recipe } from '@/types';
import { formatIDR } from '@/lib/format';
import { addToCartAction } from '@/app/cart/actions';
import { submitRecipeDeleteRequestAction } from '@/app/write/actions';

interface RecipeDetailClientProps {
  recipe: Recipe | null;
  slug: string;
  notFoundReason?: 'missing' | 'pending' | 'rejected' | null;
  sellerProducts?: Product[];
  recipeRating?: { avg_rating: number; review_count: number } | null;
  shopRatings?: Record<string, { avg_rating: number; review_count: number }>;
  canSellRecipe?: boolean;
}

export default function RecipeDetailClient({
  recipe,
  slug,
  notFoundReason = null,
  sellerProducts = [],
  recipeRating = null,
  shopRatings = {},
  canSellRecipe = false,
}: RecipeDetailClientProps) {
  const router = useRouter();
  const [isFavorited, setIsFavorited] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loginPrompt, setLoginPrompt] = useState(false);
  const [checkedIngredients, setCheckedIngredients] = useState<number[]>([]);
  const [activeStep, setActiveStep] = useState<number>(-1);
  const [currentUser, setCurrentUser] = useState<{ id: string } | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [addingProductId, setAddingProductId] = useState<string | null>(null);
  const [cartFeedback, setCartFeedback] = useState<string>('');
  const [changeRequestStatus, setChangeRequestStatus] = useState<{
    type: string;
    created_at: string;
  } | null>(null);
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    const fetchUserAndStatus = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      setCurrentUser(user ? { id: user.id } : null);

      if (user && recipe?.id) {
        setIsOwner(recipe.user_id === user.id);

        const { data: changeReqs } = await supabase
          .from('recipe_change_requests')
          .select('type, created_at')
          .eq('recipe_id', Number(recipe.id))
          .eq('status', 'pending')
          .maybeSingle();

        if (changeReqs) {
          setChangeRequestStatus(changeReqs);
        }
      }
    };
    fetchUserAndStatus();
  }, [recipe, supabase]);

  useEffect(() => {
    const checkFavoriteStatus = async () => {
      if (!recipe?.id) {
        setIsFavorited(false);
        return;
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setIsFavorited(false);
        return;
      }

      const { data, error } = await supabase
        .from('favorites')
        .select('id')
        .eq('user_id', user.id)
        .eq('recipe_id', Number(recipe.id))
        .maybeSingle();

      setIsFavorited(!error && !!data);
    };

    checkFavoriteStatus();

    const handleFavUpdate = () => {
      checkFavoriteStatus();
    };
    window.addEventListener('favorites-updated', handleFavUpdate);
    return () => {
      window.removeEventListener('favorites-updated', handleFavUpdate);
    };
  }, [recipe, supabase]);

  const handleDeleteRecipe = async () => {
    if (!recipe?.id || !currentUser) return;
    if (!confirm('Apakah Anda yakin ingin mengajukan penghapusan resep ini?')) return;

    setErrorMsg('');
    const res = await submitRecipeDeleteRequestAction(Number(recipe.id));

    if (res.error) {
      setErrorMsg('Gagal mengirim usulan penghapusan: ' + res.error);
    } else {
      alert('Usulan penghapusan resep berhasil dikirim dan sedang menunggu peninjauan admin.');
      router.refresh();
      const { data: changeReqs } = await supabase
        .from('recipe_change_requests')
        .select('type, created_at')
        .eq('recipe_id', Number(recipe.id))
        .eq('status', 'pending')
        .maybeSingle();
      if (changeReqs) {
        setChangeRequestStatus(changeReqs);
      }
    }
  };

  const toggleFavorite = async () => {
    if (!recipe?.id) return;
    setErrorMsg('');
    setLoginPrompt(false);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setLoginPrompt(true);
      return;
    }

    const recipeId = Number(recipe.id);
    if (isFavorited) {
      const { error } = await supabase
        .from('favorites')
        .delete()
        .eq('user_id', user.id)
        .eq('recipe_id', recipeId);

      if (!error) {
        setIsFavorited(false);
      } else {
        setErrorMsg('Gagal menghapus');
        setTimeout(() => setErrorMsg(''), 3000);
      }
    } else {
      const { error } = await supabase
        .from('favorites')
        .insert([{ user_id: user.id, recipe_id: recipeId }]);

      if (!error) {
        setIsFavorited(true);
      } else {
        setErrorMsg('Gagal menyimpan');
        setTimeout(() => setErrorMsg(''), 3000);
      }
    }

    window.dispatchEvent(new Event('favorites-updated'));
  };

  const toggleIngredient = (index: number) => {
    setCheckedIngredients((prev) =>
      prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index],
    );
  };

  const handleQuickAddToCart = async (product: Product) => {
    setAddingProductId(product.id);
    setCartFeedback('');
    const res = await addToCartAction({
      productId: product.id,
      servingSize: product.serving_size,
      quantity: 1,
    });
    setAddingProductId(null);
    if (res.error) {
      if (res.error.toLowerCase().includes('masuk')) {
        router.push(`/login?next=${encodeURIComponent(`/recipes/${slug}`)}`);
        return;
      }
      setCartFeedback(res.error);
      return;
    }
    window.dispatchEvent(new Event('cart-updated'));
    setCartFeedback(`"${product.title}" ditambahkan ke keranjang!`);
  };

  if (!recipe) {
    const isPending = notFoundReason === 'pending';
    const isRejected = notFoundReason === 'rejected';
    return (
      <div className="w-full max-w-md mx-auto py-24 text-center flex flex-col items-center gap-4 bg-surface p-8 rounded-2xl border border-border mt-8">
        <div
          className={`w-12 h-12 rounded-full flex items-center justify-center font-bold text-lg ${
            isPending
              ? 'bg-secondary/15 text-secondary'
              : 'bg-surface-muted text-accent'
          }`}
        >
          {isPending ? <Clock className="w-5 h-5" /> : '!'}
        </div>
        <h2 className="text-lg font-black text-ink">
          {isPending
            ? 'Resep Menunggu Persetujuan'
            : isRejected
            ? 'Resep Tidak Tersedia'
            : 'Resep Tidak Ditemukan'}
        </h2>
        <p className="text-xs text-ink-muted leading-relaxed">
          {isPending ? (
            <>
              Resep <span className="font-mono">{slug}</span> saat ini masih berstatus menunggu peninjauan admin dan belum dipublikasikan.
            </>
          ) : isRejected ? (
            <>
              Resep <span className="font-mono">{slug}</span> tidak tersedia untuk publik karena tidak lolos moderasi.
            </>
          ) : (
            <>
              Resep dengan slug <span className="font-mono">{slug}</span> tidak ditemukan dalam katalog kami.
            </>
          )}
        </p>
        <Link
          href="/"
          className="mt-2 px-4 py-2 rounded-xl bg-surface-muted hover:border-primary border border-border text-primary text-xs font-bold transition-all"
        >
          Kembali ke Beranda
        </Link>
      </div>
    );
  }

  const ingredientDisplayList: string[] =
    recipe.recipe_ingredients && recipe.recipe_ingredients.length > 0
      ? recipe.recipe_ingredients
          .slice()
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((ri) => {
            if (ri.quantity && ri.unit && ri.ingredients?.name) {
              return `${ri.quantity} ${ri.unit} ${ri.ingredients.name}${ri.notes ? `, ${ri.notes}` : ''}`;
            }
            return ri.notes || ri.ingredients?.name || '';
          })
          .filter(Boolean)
      : recipe.ingredients || [];

  return (
    <div className="w-full max-w-5xl mx-auto py-6 flex flex-col gap-6 font-sans">
      <Link
        href="/"
        className="flex items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-primary transition-colors self-start"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Kembali ke Resep</span>
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="relative aspect-[4/3] rounded-xl overflow-hidden border border-border bg-surface-muted">
            <Image
              src={recipe.image_url}
              alt={recipe.title}
              fill
              className="object-cover"
              priority
            />
          </div>

          <div className="bg-surface p-6 rounded-xl border border-border flex flex-col gap-4 transition-colors">
            <div className="flex justify-between items-center pb-4 border-b border-border">
              <span className="text-[10px] font-bold text-ink-muted uppercase tracking-wider">
                Informasi Resep
              </span>
              <div className="flex items-center gap-2">
                {errorMsg && <span className="text-[10px] text-accent font-bold">{errorMsg}</span>}
                <button
                  onClick={toggleFavorite}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-muted hover:border-primary border border-border text-ink-muted text-xs font-bold transition-all active:scale-[0.97] cursor-pointer"
                >
                  <Heart
                    className={`w-3.5 h-3.5 transition-colors ${
                      isFavorited ? 'fill-accent text-accent' : 'text-ink-muted'
                    }`}
                  />
                  <span>{isFavorited ? 'Tersimpan' : 'Simpan'}</span>
                </button>
              </div>
            </div>

            {loginPrompt && (
              <div className="p-3 rounded-xl bg-surface-muted border border-primary/25 text-xs text-ink flex items-center justify-between gap-2">
                <span>Masuk untuk menyimpan resep ke koleksi Anda.</span>
                <Link
                  href={`/login?next=${encodeURIComponent(`/recipes/${recipe.slug}`)}`}
                  className="px-3 py-1 rounded-lg bg-primary text-white font-bold flex-shrink-0"
                >
                  Masuk
                </Link>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-ink-muted uppercase">Waktu Persiapan</span>
                <span className="text-sm font-bold text-ink flex items-center gap-1 font-mono">
                  <Clock className="w-3.5 h-3.5 text-secondary" />
                  {recipe.prep_time} mnt
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-ink-muted uppercase">Waktu Masak</span>
                <span className="text-sm font-bold text-ink flex items-center gap-1 font-mono">
                  <Clock className="w-3.5 h-3.5 text-secondary" />
                  {recipe.cook_time} mnt
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-ink-muted uppercase">Porsi</span>
                <span className="text-sm font-bold text-ink flex items-center gap-1 font-mono">
                  <User className="w-3.5 h-3.5 text-secondary" />
                  {recipe.servings} porsi
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-ink-muted uppercase">Tingkat Kesulitan</span>
                <span className="text-sm font-bold text-ink flex items-center gap-1 capitalize font-mono">
                  <ChefHat className="w-3.5 h-3.5 text-secondary" />
                  {recipe.difficulty}
                </span>
              </div>
            </div>
          </div>

          {/* Shop Owner Quick Sell Action */}
          {canSellRecipe && recipe.id && (
            <div className="bg-primary/5 border border-primary/25 p-4 rounded-xl flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-ink block">Anda Pemilik Toko Mitra</span>
                <span className="text-[11px] text-ink-muted">Jual meal-kit untuk resep ini di toko Anda.</span>
              </div>
              <Link
                href={`/shop/dashboard/products?recipeId=${recipe.id}`}
                className="px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 flex-shrink-0"
              >
                Jual Resep Ini
              </Link>
            </div>
          )}

          {/* Meal-Kit Sellers Section (populated in Phase 2+) */}
          {sellerProducts.length > 0 && (
            <div className="bg-surface p-5 rounded-xl border border-border flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-primary" />
                <h2 className="text-sm font-extrabold text-ink">Dijual oleh ({sellerProducts.length} Toko)</h2>
              </div>
              {cartFeedback && (
                <div className="p-2.5 rounded-lg bg-primary/10 border border-primary/25 text-primary text-[11px] font-semibold flex items-center justify-between">
                  <span>{cartFeedback}</span>
                  <Link href="/cart" className="underline font-bold">Keranjang →</Link>
                </div>
              )}
              <div className="flex flex-col gap-3">
                {sellerProducts.map((product) => (
                  <div
                    key={product.id}
                    className="p-3 rounded-xl bg-surface-muted border border-border flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          href={`/shops/${product.shops?.slug}`}
                          className="text-xs font-bold text-ink hover:text-primary"
                        >
                          {product.shops?.name}
                        </Link>
                        <div className="flex items-center gap-2 text-[11px] text-ink-muted mt-0.5">
                          <span className="flex items-center gap-0.5">
                            <MapPin className="w-3 h-3" />
                            {product.shops?.city}
                          </span>
                          <span className="flex items-center gap-0.5">
                            <Star className="w-3 h-3 text-secondary fill-secondary" />
                            {shopRatings[product.shop_id]
                              ? `${shopRatings[product.shop_id].avg_rating.toFixed(1)} (${shopRatings[product.shop_id].review_count})`
                              : '5.0'}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-extrabold text-primary font-mono">
                        {formatIDR(product.price)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                      <span>
                        {product.kit_type === 'raw' ? 'Bahan Mentah' : 'Setengah Matang'} • {product.serving_size} porsi
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/products/${product.slug}`}
                          className="px-2 py-1 rounded-lg border border-border bg-surface text-ink font-bold hover:border-primary"
                        >
                          Detail
                        </Link>
                        <button
                          type="button"
                          disabled={product.stock <= 0 || addingProductId === product.id}
                          onClick={() => handleQuickAddToCart(product)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-white font-bold hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                        >
                          <ShoppingCart className="w-3 h-3" />
                          <span>{addingProductId === product.id ? '...' : 'Tambah ke keranjang'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 flex flex-col gap-6 bg-surface p-6 md:p-8 rounded-xl border border-border transition-colors">
          {isOwner && (
            <div className="p-4 rounded-xl border border-border bg-surface-muted flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-bold text-ink-muted">Kelola Resep Anda:</span>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/write?edit=${recipe.slug}`}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border hover:border-primary hover:text-primary text-xs font-bold transition-all bg-surface cursor-pointer text-ink-muted"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>Edit Resep</span>
                  </Link>
                  <button
                    onClick={handleDeleteRecipe}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border hover:border-accent hover:text-accent text-xs font-bold transition-all bg-surface cursor-pointer text-ink-muted"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Resep</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 border-t border-border pt-3 mt-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-ink-muted">Status Resep:</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                      recipe.status === 'approved'
                        ? 'bg-primary/10 text-primary border border-primary/20'
                        : recipe.status === 'rejected'
                        ? 'bg-accent/10 text-accent border border-accent/20'
                        : 'bg-secondary/10 text-secondary border border-secondary/20'
                    }`}
                  >
                    {recipe.status === 'approved'
                      ? 'Disetujui / Publik'
                      : recipe.status === 'rejected'
                      ? 'Ditolak'
                      : 'Menunggu Peninjauan'}
                  </span>
                </div>
                {recipe.status === 'rejected' && recipe.rejection_reason && (
                  <p className="text-xs text-accent font-semibold">
                    Alasan Penolakan:{' '}
                    <span className="font-normal text-ink-muted">{recipe.rejection_reason}</span>
                  </p>
                )}

                {changeRequestStatus && (
                  <div className="mt-2 p-2.5 rounded-lg border border-secondary/20 bg-secondary/5 flex flex-col gap-1">
                    <div className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-secondary animate-pulse" />
                      <span className="text-[11px] font-bold text-secondary uppercase tracking-wider">
                        Ada usulan {changeRequestStatus.type === 'edit' ? 'perubahan' : 'penghapusan'} pending
                      </span>
                    </div>
                    <p className="text-[10px] text-ink-muted">
                      Usulan dikirim pada {new Date(changeRequestStatus.created_at).toLocaleDateString('id-ID')}. Sedang menunggu peninjauan admin.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-1 rounded-xl bg-surface-muted text-secondary text-[10px] font-extrabold uppercase tracking-wide border border-border">
                Khas {recipe.region}
              </span>
              {recipeRating && recipeRating.review_count > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-primary/10 text-primary text-[10px] font-bold font-mono border border-primary/20">
                  <Star className="w-3 h-3 fill-primary" />
                  {recipeRating.avg_rating.toFixed(1)} ({recipeRating.review_count} ulasan kit)
                </span>
              )}
            </div>
            <h1
              className="text-2xl md:text-3xl font-semibold text-ink leading-tight"
              style={{ fontFamily: "'Fraunces', serif" }}
            >
              {recipe.title}
            </h1>
            <p className="text-sm leading-relaxed text-ink-muted font-medium">{recipe.description}</p>
          </div>

          <div className="h-[1px] bg-border" />

          <div className="flex flex-col gap-3">
            <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
              <span className="w-1.5 h-4 rounded-full bg-primary" />
              Bahan-Bahan
            </h2>
            <p className="text-[11px] text-ink-muted italic">
              Klik bahan yang sudah Anda siapkan untuk mencentangnya.
            </p>
            <div className="flex flex-col gap-2 mt-1">
              {ingredientDisplayList.map((ingredient, idx) => {
                const isChecked = checkedIngredients.includes(idx);
                return (
                  <button
                    key={idx}
                    onClick={() => toggleIngredient(idx)}
                    className={`flex items-start gap-3 text-left py-2 px-3 rounded-xl border transition-all text-xs font-semibold select-none cursor-pointer ${
                      isChecked
                        ? 'bg-surface-muted border-border text-ink-muted'
                        : 'bg-surface hover:border-primary border-border text-ink'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-md border flex items-center justify-center mt-0.5 flex-shrink-0 transition-colors ${
                        isChecked ? 'bg-primary border-primary text-white' : 'border-border bg-surface'
                      }`}
                    >
                      {isChecked && <CheckCircle className="w-3.5 h-3.5 fill-current" />}
                    </div>
                    <span className={isChecked ? 'line-through text-ink-muted' : ''}>{ingredient}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-[1px] bg-border" />

          <div className="flex flex-col gap-3">
            <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
              <span className="w-1.5 h-4 rounded-full bg-primary" />
              Langkah Pembuatan
            </h2>
            <div className="flex flex-col gap-4 mt-2">
              {(recipe.steps || []).map((step, idx) => {
                const isDone = activeStep > idx;
                const isActive = activeStep === idx;
                return (
                  <div
                    key={idx}
                    onClick={() => setActiveStep(idx)}
                    className={`flex gap-4 p-4 rounded-xl border transition-all cursor-pointer ${
                      isActive
                        ? 'bg-surface-muted border-primary'
                        : isDone
                        ? 'bg-surface border-border opacity-60'
                        : 'bg-surface border-border'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold flex-shrink-0 transition-all font-mono ${
                        isActive
                          ? 'bg-primary text-white'
                          : isDone
                          ? 'bg-surface-muted text-ink-muted'
                          : 'bg-surface-muted text-ink'
                      }`}
                    >
                      {idx + 1}
                    </div>

                    <div className="flex flex-col gap-1">
                      <p
                        className={`text-xs font-semibold leading-relaxed ${
                          isActive
                            ? 'text-ink'
                            : isDone
                            ? 'text-ink-muted line-through'
                            : 'text-ink-muted'
                        }`}
                      >
                        {step}
                      </p>
                      {isActive && (
                        <span className="text-[9px] text-primary font-bold flex items-center gap-1 mt-1">
                          <Play className="w-2.5 h-2.5 fill-current" />
                          Langkah aktif - klik langkah berikutnya saat selesai
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
