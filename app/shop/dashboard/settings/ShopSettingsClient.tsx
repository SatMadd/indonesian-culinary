'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { updateShopSettingsAction } from '../actions';
import { INDONESIAN_PROVINCES } from '@/lib/constants/indonesia';
import type { Shop } from '@/types';
import { CheckCircle2, AlertCircle, Loader2, Upload } from 'lucide-react';

export default function ShopSettingsClient({ shop }: { shop: Shop }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [name, setName] = useState(shop.name);
  const [description, setDescription] = useState(shop.description || '');
  const [address, setAddress] = useState(shop.address);
  const [city, setCity] = useState(shop.city);
  const [province, setProvince] = useState(shop.province);
  const [phone, setPhone] = useState(shop.phone);
  const [logoUrl, setLogoUrl] = useState(shop.logo_url || '');
  const [bannerUrl, setBannerUrl] = useState(shop.banner_url || '');
  const [isOpen, setIsOpen] = useState(shop.is_open);
  const [holidayMode, setHolidayMode] = useState(shop.holiday_mode);

  const [uploading, setUploading] = useState<'logo' | 'banner' | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleAssetUpload = async (kind: 'logo' | 'banner', file?: File) => {
    if (!file) return;
    setUploading(kind);
    setErrorMsg('');
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `${shop.owner_id}/${kind}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('shop-assets').upload(path, file, { upsert: true });
      if (error) throw new Error(error.message);
      const {
        data: { publicUrl },
      } = supabase.storage.from('shop-assets').getPublicUrl(path);
      if (kind === 'logo') setLogoUrl(publicUrl);
      else setBannerUrl(publicUrl);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      setUploading(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    const res = await updateShopSettingsAction({
      name,
      description,
      address,
      city,
      province: province as (typeof INDONESIAN_PROVINCES)[number],
      phone,
      logo_url: logoUrl || null,
      banner_url: bannerUrl || null,
      is_open: isOpen,
      holiday_mode: holidayMode,
    });
    if (res.error) setErrorMsg(res.error);
    else {
      setSuccessMsg('Pengaturan toko berhasil disimpan.');
      router.refresh();
    }
    setSaving(false);
  };

  return (
    <form onSubmit={handleSubmit} className="bg-surface border border-border rounded-2xl p-6 flex flex-col gap-5">
      <div>
        <h2 className="text-lg font-bold text-ink">Pengaturan Profil & Operasional Toko</h2>
        <p className="text-xs text-ink-muted">
          Atur identitas toko, status buka/tutup, serta mode libur sementara.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-primary/10 border border-primary/25 text-primary text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="flex items-center justify-between p-4 rounded-xl bg-surface-muted border border-border cursor-pointer">
          <div>
            <span className="text-xs font-bold text-ink block">Status Toko Buka</span>
            <span className="text-[11px] text-ink-muted">Nonaktifkan jika toko sedang tutup</span>
          </div>
          <input
            type="checkbox"
            checked={isOpen}
            onChange={(e) => setIsOpen(e.target.checked)}
            className="w-4 h-4 accent-primary"
          />
        </label>

        <label className="flex items-center justify-between p-4 rounded-xl bg-surface-muted border border-border cursor-pointer">
          <div>
            <span className="text-xs font-bold text-ink block">Mode Libur (Holiday Mode)</span>
            <span className="text-[11px] text-ink-muted">Sembunyikan sementara dari katalog beli</span>
          </div>
          <input
            type="checkbox"
            checked={holidayMode}
            onChange={(e) => setHolidayMode(e.target.checked)}
            className="w-4 h-4 accent-secondary"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Nama Toko</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Nomor Telepon</label>
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-bold text-ink">Deskripsi Toko</label>
        <textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="p-3 rounded-xl border border-border bg-bg text-sm text-ink"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Provinsi</label>
          <select
            value={province}
            onChange={(e) => setProvince(e.target.value)}
            className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
          >
            {INDONESIAN_PROVINCES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Kota / Kabupaten</label>
          <input
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-bold text-ink">Alamat Lengkap</label>
        <textarea
          rows={2}
          required
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="p-3 rounded-xl border border-border bg-bg text-sm text-ink"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Logo URL</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://..."
              className="flex-1 h-10 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
            />
            <label className="px-3 h-10 rounded-xl border border-border bg-surface-muted flex items-center gap-1 text-xs font-bold cursor-pointer">
              {uploading === 'logo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <input type="file" accept="image/*" onChange={(e) => handleAssetUpload('logo', e.target.files?.[0])} className="hidden" />
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Banner URL</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={bannerUrl}
              onChange={(e) => setBannerUrl(e.target.value)}
              placeholder="https://..."
              className="flex-1 h-10 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
            />
            <label className="px-3 h-10 rounded-xl border border-border bg-surface-muted flex items-center gap-1 text-xs font-bold cursor-pointer">
              {uploading === 'banner' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <input type="file" accept="image/*" onChange={(e) => handleAssetUpload('banner', e.target.files?.[0])} className="hidden" />
            </label>
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="px-6 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 disabled:opacity-50 cursor-pointer flex items-center gap-2"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
        </button>
      </div>
    </form>
  );
}
