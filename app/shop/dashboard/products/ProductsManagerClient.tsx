'use client';

import { useState, useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { saveProductAction, toggleProductStatusAction } from '../actions';
import { formatIDR } from '@/lib/format';
import type { HalalStatus, KitType, Product, ProductStatus, Recipe, ServingOption } from '@/types';
import {
  Plus,
  Search,
  Edit2,
  Power,
  Upload,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  X,
} from 'lucide-react';

interface ProductsManagerClientProps {
  shopId: string;
  ownerId: string;
  initialProducts: Product[];
  approvedRecipes: Recipe[];
  canActivateProducts?: boolean;
  missingPrerequisites?: string[];
  initialRecipeId?: number;
  openCreate?: boolean;
  isSuspended?: boolean;
}

const DEFAULT_SERVING_OPTIONS: ServingOption[] = [
  { serving_size: 2, price: 45000, weight_gram: 500 },
  { serving_size: 4, price: 82000, weight_gram: 950 },
  { serving_size: 6, price: 118000, weight_gram: 1400 },
];

export default function ProductsManagerClient({
  ownerId,
  initialProducts,
  approvedRecipes,
  canActivateProducts = true,
  missingPrerequisites = [],
  initialRecipeId,
  openCreate = false,
  isSuspended = false,
}: ProductsManagerClientProps) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const preselectedRecipe =
    (initialRecipeId
      ? approvedRecipes.find((r) => Number(r.id) === initialRecipeId)
      : undefined) || approvedRecipes[0];

  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [showForm, setShowForm] = useState(Boolean(openCreate && !isSuspended && preselectedRecipe));
  const [editingId, setEditingId] = useState<string | undefined>(undefined);

  const [recipeSearch, setRecipeSearch] = useState('');
  const [selectedRecipeId, setSelectedRecipeId] = useState<number>(
    Number(preselectedRecipe?.id || 0),
  );
  const [title, setTitle] = useState(
    openCreate && preselectedRecipe ? `Meal-Kit ${preselectedRecipe.title}` : '',
  );
  const [description, setDescription] = useState(
    openCreate && preselectedRecipe ? preselectedRecipe.description || '' : '',
  );
  const [kitType, setKitType] = useState<KitType>('raw');
  const [stock, setStock] = useState(20);
  const [servingOptions, setServingOptions] = useState<ServingOption[]>(DEFAULT_SERVING_OPTIONS);
  const [shelfLifeDays, setShelfLifeDays] = useState(3);
  const [storageInfo, setStorageInfo] = useState('Simpan di kulkas (2-5°C)');
  const [allergensText, setAllergensText] = useState('');
  const [halalStatus, setHalalStatus] = useState<HalalStatus>('self_declared');
  const [excludedIngredientIds, setExcludedIngredientIds] = useState<number[]>([]);
  const [status, setStatus] = useState<ProductStatus>(canActivateProducts ? 'active' : 'draft');
  const [imageUrls, setImageUrls] = useState<string[]>(
    openCreate && preselectedRecipe?.image_url ? [preselectedRecipe.image_url] : [],
  );
  const [newImageUrl, setNewImageUrl] = useState('');
  const [uploading, setUploading] = useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const filteredRecipes = useMemo(() => {
    const q = recipeSearch.trim().toLowerCase();
    if (!q) return approvedRecipes;
    return approvedRecipes.filter(
      (r) =>
        (r.title || '').toLowerCase().includes(q) ||
        (r.region || '').toLowerCase().includes(q),
    );
  }, [approvedRecipes, recipeSearch]);

  const selectedRecipe = useMemo(
    () => approvedRecipes.find((r) => Number(r.id) === selectedRecipeId) || null,
    [approvedRecipes, selectedRecipeId],
  );

  const openCreateForm = () => {
    const firstRecipe = approvedRecipes[0];
    setEditingId(undefined);
    setSelectedRecipeId(Number(firstRecipe?.id || 0));
    setTitle(firstRecipe ? `Meal-Kit ${firstRecipe.title}` : '');
    setDescription(firstRecipe?.description || '');
    setKitType('raw');
    setStock(20);
    setServingOptions(DEFAULT_SERVING_OPTIONS);
    setShelfLifeDays(3);
    setStorageInfo('Simpan di kulkas (2-5°C)');
    setAllergensText('');
    setHalalStatus('self_declared');
    setExcludedIngredientIds([]);
    setStatus(canActivateProducts ? 'active' : 'draft');
    setImageUrls(firstRecipe?.image_url ? [firstRecipe.image_url] : []);
    setErrorMsg('');
    setSuccessMsg('');
    setShowForm(true);
  };

  const openEditForm = (p: Product) => {
    setEditingId(p.id);
    setSelectedRecipeId(Number(p.recipe_id));
    setTitle(p.title);
    setDescription(p.description || '');
    setKitType(p.kit_type);
    setStock(p.stock);
    setServingOptions(
      p.serving_options && p.serving_options.length > 0
        ? p.serving_options
        : [{ serving_size: p.serving_size, price: p.price, weight_gram: p.weight_gram }],
    );
    setShelfLifeDays(p.shelf_life_days);
    setStorageInfo(p.storage_info);
    setAllergensText((p.allergens || []).join(', '));
    setHalalStatus(p.halal_status);
    setExcludedIngredientIds(p.excluded_ingredient_ids || []);
    setStatus(p.status);
    setImageUrls(
      p.product_images && p.product_images.length > 0
        ? p.product_images.map((img) => img.image_url)
        : p.recipes_db?.image_url
        ? [p.recipes_db.image_url]
        : [],
    );
    setErrorMsg('');
    setSuccessMsg('');
    setShowForm(true);
  };

  const handleRecipeSelect = (id: number) => {
    setSelectedRecipeId(id);
    setExcludedIngredientIds([]);
    const found = approvedRecipes.find((r) => Number(r.id) === id);
    if (found && !editingId) {
      setTitle(`Meal-Kit ${found.title}`);
      setDescription(found.description);
      if (found.image_url && imageUrls.length === 0) {
        setImageUrls([found.image_url]);
      }
    }
  };

  const toggleExcludedIngredient = (ingredientId: number) => {
    setExcludedIngredientIds((prev) =>
      prev.includes(ingredientId) ? prev.filter((id) => id !== ingredientId) : [...prev, ingredientId],
    );
  };

  const updateServingOption = (idx: number, field: keyof ServingOption, value: number) => {
    setServingOptions((prev) =>
      prev.map((opt, i) => (i === idx ? { ...opt, [field]: value } : opt)),
    );
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrorMsg('');
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `${ownerId}/product-${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from('product-images')
        .upload(path, file, { upsert: true });

      if (error) throw new Error(error.message);

      const {
        data: { publicUrl },
      } = supabase.storage.from('product-images').getPublicUrl(path);

      setImageUrls((prev) => [...prev, publicUrl]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    if (!newImageUrl.trim()) return;
    setImageUrls((prev) => [...prev, newImageUrl.trim()]);
    setNewImageUrl('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!selectedRecipeId) {
      setErrorMsg('Pilih resep dasar terlebih dahulu.');
      return;
    }

    const baseOption = servingOptions[0];
    if (!baseOption) {
      setErrorMsg('Minimal 1 varian porsi harus diisi.');
      return;
    }

    setSaving(true);
    try {
      const res = await saveProductAction({
        id: editingId,
        recipe_id: selectedRecipeId,
        title,
        description,
        price: Number(baseOption.price),
        stock: Number(stock),
        kit_type: kitType,
        serving_size: Number(baseOption.serving_size),
        serving_options: servingOptions.map((o) => ({
          serving_size: Number(o.serving_size),
          price: Number(o.price),
          weight_gram: Number(o.weight_gram),
        })),
        weight_gram: Number(baseOption.weight_gram),
        shelf_life_days: Number(shelfLifeDays),
        storage_info: storageInfo,
        allergens: allergensText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        halal_status: halalStatus,
        excluded_ingredient_ids: excludedIngredientIds,
        status,
        image_urls: imageUrls.length > 0 ? imageUrls : selectedRecipe?.image_url ? [selectedRecipe.image_url] : [],
      });

      if (res.error) {
        setErrorMsg(res.error);
      } else {
        setSuccessMsg(editingId ? 'Produk berhasil diperbarui!' : 'Produk meal-kit berhasil dibuat!');
        setShowForm(false);
        router.refresh();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan produk.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (product: Product) => {
    const nextStatus = product.status === 'active' ? 'inactive' : 'active';
    const res = await toggleProductStatusAction(product.id, nextStatus);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, status: nextStatus } : p)),
      );
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Produk Meal-Kit Toko ({products.length})</h2>
          <p className="text-xs text-ink-muted">
            Pilih resep terkurasi dan atur harga, stok, varian porsi, serta bahan yang disertakan.
          </p>
        </div>
        {!isSuspended && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Produk Kit</span>
          </button>
        )}
      </div>

      {!canActivateProducts && !isSuspended && (
        <div className="p-4 rounded-xl bg-secondary/10 border border-secondary/30 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-secondary flex-shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-ink block">
                Aktivasi Produk Diblokir Sementara
              </span>
              <span className="text-ink-muted">
                Lengkapi {missingPrerequisites.join(' dan ')} sebelum mengaktifkan produk. Anda tetap dapat menyimpan produk sebagai Draft/Nonaktif.
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/shop/dashboard/payment" className="px-3 py-1.5 rounded-lg bg-surface border border-border font-bold text-primary hover:border-primary">
              Pembayaran
            </Link>
            <Link href="/shop/dashboard/shipping" className="px-3 py-1.5 rounded-lg bg-surface border border-border font-bold text-primary hover:border-primary">
              Pengiriman
            </Link>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-primary/10 border border-primary/25 text-primary text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSave}
          className="bg-surface border border-border rounded-2xl p-6 flex flex-col gap-5"
        >
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h3 className="text-base font-bold text-ink">
              {editingId ? 'Edit Produk Meal-Kit' : 'Buat Produk Meal-Kit Baru'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Searchable Recipe Selector */}
          <div className="flex flex-col gap-2">
            <label className="text-xs font-bold text-ink">1. Pilih Resep Dasar (Approved)</label>
            <div className="relative">
              <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cari resep berdasarkan nama atau wilayah..."
                value={recipeSearch}
                onChange={(e) => setRecipeSearch(e.target.value)}
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-bg text-xs text-ink"
              />
            </div>
            <select
              value={selectedRecipeId}
              onChange={(e) => handleRecipeSelect(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
            >
              {filteredRecipes.map((r) => (
                <option key={r.id} value={Number(r.id)}>
                  {r.title} ({r.region})
                </option>
              ))}
            </select>
          </div>

          {/* Auto-generated Kit Contents & Excluded Ingredients */}
          {selectedRecipe && (
            <div className="p-4 rounded-xl bg-surface-muted border border-border flex flex-col gap-2">
              <span className="text-xs font-bold text-ink">
                Isi Paket Otomatis dari Resep (Centang yang TIDAK disertakan dalam kit)
              </span>
              {selectedRecipe.recipe_ingredients && selectedRecipe.recipe_ingredients.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                  {selectedRecipe.recipe_ingredients.map((ri) => {
                    const ingId = Number(ri.ingredient_id);
                    const isExcluded = excludedIngredientIds.includes(ingId);
                    const label =
                      ri.quantity && ri.unit && ri.ingredients?.name
                        ? `${ri.quantity} ${ri.unit} ${ri.ingredients.name}`
                        : ri.notes || ri.ingredients?.name || `Bahan #${ingId}`;
                    return (
                      <label
                        key={ri.id}
                        className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer ${
                          isExcluded
                            ? 'bg-accent/10 border-accent/30 text-accent line-through'
                            : 'bg-surface border-border text-ink'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isExcluded}
                          onChange={() => toggleExcludedIngredient(ingId)}
                          className="accent-accent"
                        />
                        <span className="truncate">{label}</span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-ink-muted">
                  Resep ini belum memiliki data bahan ternormalisasi; menggunakan daftar bahan teks resep.
                </p>
              )}
            </div>
          )}

          {/* Product Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-ink">Nama Produk Kit</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-ink">Tipe Kit</label>
              <select
                value={kitType}
                onChange={(e) => setKitType(e.target.value as KitType)}
                className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
              >
                <option value="raw">Bahan Segar Mentah (Raw Kit)</option>
                <option value="half_cooked">Setengah Matang / Siap Masak (Half-Cooked)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink">Deskripsi Produk</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="p-3 rounded-xl border border-border bg-bg text-sm text-ink"
            />
          </div>

          {/* Serving Size Variants (2 / 4 / 6) */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold text-ink">Varian Porsi, Harga (IDR), & Berat (gram)</span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {servingOptions.map((opt, idx) => (
                <div key={opt.serving_size} className="p-3 rounded-xl bg-surface-muted border border-border flex flex-col gap-2">
                  <span className="text-xs font-bold text-primary">{opt.serving_size} Porsi</span>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-ink-muted">Harga (Rp)</label>
                    <input
                      type="number"
                      min={1000}
                      required
                      value={opt.price}
                      onChange={(e) => updateServingOption(idx, 'price', Number(e.target.value))}
                      className="h-9 px-2.5 rounded-lg border border-border bg-surface text-xs font-mono text-ink"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-ink-muted">Berat (gram)</label>
                    <input
                      type="number"
                      min={50}
                      required
                      value={opt.weight_gram}
                      onChange={(e) => updateServingOption(idx, 'weight_gram', Number(e.target.value))}
                      className="h-9 px-2.5 rounded-lg border border-border bg-surface text-xs font-mono text-ink"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-ink">Stok Tersedia</label>
              <input
                type="number"
                min={0}
                required
                value={stock}
                onChange={(e) => setStock(Number(e.target.value))}
                className="h-10 px-3 rounded-xl border border-border bg-bg text-sm font-mono text-ink"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-ink">Masa Simpan (Hari)</label>
              <input
                type="number"
                min={1}
                required
                value={shelfLifeDays}
                onChange={(e) => setShelfLifeDays(Number(e.target.value))}
                className="h-10 px-3 rounded-xl border border-border bg-bg text-sm font-mono text-ink"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-ink">Status Halal</label>
              <select
                value={halalStatus}
                onChange={(e) => setHalalStatus(e.target.value as HalalStatus)}
                className="h-10 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
              >
                <option value="halal_certified">Sertifikat Halal</option>
                <option value="self_declared">Halal (Self-Declared)</option>
                <option value="non_halal">Non-Halal</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-ink">Status Tayang</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProductStatus)}
                className="h-10 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
              >
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
                <option value="draft">Draft</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-ink">Info Penyimpanan</label>
              <input
                type="text"
                required
                value={storageInfo}
                onChange={(e) => setStorageInfo(e.target.value)}
                className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-ink">Alergen (pisahkan dengan koma)</label>
              <input
                type="text"
                placeholder="Contoh: Kacang, Udang, Kedelai"
                value={allergensText}
                onChange={(e) => setAllergensText(e.target.value)}
                className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
              />
            </div>
          </div>

          {/* Product Photos */}
          <div className="flex flex-col gap-2">
            <label className="text-xs font-bold text-ink">Foto Produk ({imageUrls.length})</label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl border border-border bg-surface-muted hover:border-primary text-xs font-bold text-ink cursor-pointer">
                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-primary" />}
                <span>Unggah Foto</span>
                <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
              </label>

              <input
                type="url"
                placeholder="Atau tempel URL gambar..."
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
                className="flex-1 min-w-[200px] h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
              />
              <button
                type="button"
                onClick={handleAddImageUrl}
                className="px-3 h-9 rounded-xl border border-border bg-surface text-xs font-bold text-ink hover:border-primary cursor-pointer"
              >
                Tambah URL
              </button>
            </div>

            {imageUrls.length > 0 && (
              <div className="flex flex-wrap gap-3 mt-1">
                {imageUrls.map((url, idx) => (
                  <div key={`${url}-${idx}`} className="relative w-20 h-20 rounded-xl overflow-hidden border border-border">
                    <Image src={url} alt={`Foto ${idx + 1}`} fill className="object-cover" />
                    <button
                      type="button"
                      onClick={() => setImageUrls((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center text-[10px] cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t border-border">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl border border-border text-xs font-bold text-ink-muted cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || uploading}
              className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{saving ? 'Menyimpan...' : 'Simpan Produk'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Product List */}
      {products.length === 0 ? (
        <div className="bg-surface border border-border rounded-2xl p-10 text-center flex flex-col items-center gap-3">
          <p className="text-sm font-bold text-ink">Belum Ada Produk Meal-Kit</p>
          <p className="text-xs text-ink-muted">
            Mulai buat produk meal-kit dari resep Nusantara yang sudah disetujui.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {products.map((product) => {
            const thumb =
              product.product_images?.[0]?.image_url ||
              product.recipes_db?.image_url ||
              'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=600&auto=format&fit=crop&q=80';
            return (
              <div
                key={product.id}
                className="bg-surface border border-border rounded-2xl p-4 flex gap-4 items-start"
              >
                <div className="relative w-24 h-24 rounded-xl overflow-hidden border border-border flex-shrink-0 bg-surface-muted">
                  <Image src={thumb} alt={product.title} fill className="object-cover" />
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        product.status === 'active'
                          ? 'bg-primary/15 text-primary'
                          : 'bg-surface-muted text-ink-muted border border-border'
                      }`}
                    >
                      {product.status}
                    </span>
                    <span className="text-[11px] font-mono text-ink-muted">
                      Stok: {product.stock}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-ink truncate">{product.title}</h3>
                  <p className="text-xs text-primary font-extrabold font-mono">
                    {formatIDR(product.price)}{' '}
                    <span className="text-[10px] text-ink-muted font-normal">
                      / {product.serving_size} porsi ({product.kit_type === 'raw' ? 'Mentah' : 'Setengah Matang'})
                    </span>
                  </p>
                  {!isSuspended && (
                    <div className="flex items-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => openEditForm(product)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:border-primary text-[11px] font-bold text-ink cursor-pointer"
                      >
                        <Edit2 className="w-3 h-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(product)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:border-secondary text-[11px] font-bold text-ink-muted hover:text-ink cursor-pointer"
                      >
                        <Power className="w-3 h-3" />
                        {product.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
