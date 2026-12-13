'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import {
  closeOwnShopAction,
  deleteShopPermanentlyAction,
  updateShopSettingsAction,
} from '../actions';
import { INDONESIAN_PROVINCES } from '@/lib/constants/indonesia';
import type { Shop } from '@/types';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  Upload,
  AlertTriangle,
  PowerOff,
  Trash2,
  X,
} from 'lucide-react';

export interface ClosureEligibility {
  can_close: boolean;
  close_blockers: string[];
  can_delete_permanently: boolean;
  history_counts: {
    orders: number;
    payout_ledger: number;
    reviews: number;
  };
}

export default function ShopSettingsClient({
  shop,
  isSuspended = false,
  closureEligibility,
}: {
  shop: Shop;
  isSuspended?: boolean;
  closureEligibility: ClosureEligibility;
}) {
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

  // Danger Zone modals
  const [dangerModal, setDangerModal] = useState<'close' | 'delete' | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [closeReason, setCloseReason] = useState('');
  const [dangerLoading, setDangerLoading] = useState(false);
  const [dangerError, setDangerError] = useState('');

  const handleAssetUpload = async (kind: 'logo' | 'banner', file?: File) => {
    if (!file || isSuspended) return;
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
    if (isSuspended) return;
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

  const handleConfirmDanger = async (e: React.FormEvent) => {
    e.preventDefault();
    setDangerError('');
    setDangerLoading(true);
    try {
      if (dangerModal === 'close') {
        const res = await closeOwnShopAction({ confirmName, reason: closeReason });
        if (res.error) {
          setDangerError(res.error);
          setDangerLoading(false);
          return;
        }
        router.push('/shop/status');
        router.refresh();
      } else if (dangerModal === 'delete') {
        const res = await deleteShopPermanentlyAction(confirmName);
        if (res.error) {
          setDangerError(res.error);
          setDangerLoading(false);
          return;
        }
        router.push('/shop/register');
        router.refresh();
      }
    } finally {
      setDangerLoading(false);
    }
  };

  const isNameMatched = confirmName.trim() === shop.name.trim();

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={handleSubmit}
        className="bg-surface border border-border rounded-2xl p-6 flex flex-col gap-5"
      >
        <div>
          <h2 className="text-lg font-bold text-ink">Pengaturan Profil &amp; Operasional Toko</h2>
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

        <fieldset disabled={isSuspended} className="flex flex-col gap-5 disabled:opacity-70">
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

          {!isSuspended && (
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
          )}
        </fieldset>
      </form>

      {/* Zona Berbahaya */}
      <section
        id="zona-berbahaya"
        className="bg-surface border border-accent/35 rounded-2xl p-6 flex flex-col gap-4"
      >
        <div className="flex items-center gap-2 text-accent">
          <AlertTriangle className="w-5 h-5" />
          <h2 className="text-lg font-bold">Zona Berbahaya</h2>
        </div>

        {/* Option A: Tutup Toko */}
        <div className="p-4 rounded-xl bg-surface-muted border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-bold text-ink">Tutup Toko</h3>
            <p className="text-xs text-ink-muted max-w-xl">
              Menonaktifkan seluruh produk, menyembunyikan toko dari katalog publik, dan menyimpan riwayat transaksi serta ulasan. Anda dapat mengajukan buka kembali sewaktu-waktu.
            </p>
            {!closureEligibility.can_close && closureEligibility.close_blockers.length > 0 && (
              <ul className="mt-1.5 list-disc list-inside text-xs text-accent font-semibold space-y-0.5">
                {closureEligibility.close_blockers.map((b, idx) => (
                  <li key={idx}>{b}</li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            disabled={!closureEligibility.can_close}
            onClick={() => {
              setConfirmName('');
              setCloseReason('');
              setDangerError('');
              setDangerModal('close');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-accent/40 text-accent text-xs font-bold hover:bg-accent/10 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex-shrink-0"
          >
            <PowerOff className="w-3.5 h-3.5" />
            <span>Tutup Toko</span>
          </button>
        </div>

        {/* Option B: Hapus Toko Permanen */}
        <div className="p-4 rounded-xl bg-accent/5 border border-accent/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-bold text-accent">Hapus Toko Permanen</h3>
            <p className="text-xs text-ink-muted max-w-xl">
              Menghapus permanen seluruh produk, foto, dokumen verifikasi, pengaturan, dan data toko dari Enaknyo. Hanya tersedia jika toko belum memiliki pesanan, entri buku besar, atau ulasan.
            </p>
            {!closureEligibility.can_delete_permanently && (
              <p className="text-[11px] font-semibold text-accent mt-1">
                Tidak tersedia karena toko sudah memiliki riwayat (Pesanan:{' '}
                {closureEligibility.history_counts.orders}, Buku Besar:{' '}
                {closureEligibility.history_counts.payout_ledger}, Ulasan:{' '}
                {closureEligibility.history_counts.reviews}). Gunakan &ldquo;Tutup Toko&rdquo;.
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={!closureEligibility.can_delete_permanently}
            onClick={() => {
              setConfirmName('');
              setDangerError('');
              setDangerModal('delete');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-white text-xs font-bold hover:bg-accent/90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex-shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus Toko Permanen</span>
          </button>
        </div>
      </section>

      {/* Confirmation Modal */}
      {dangerModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmDanger}
            className="w-full max-w-md bg-surface border border-border rounded-2xl p-6 flex flex-col gap-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-accent">
                {dangerModal === 'close' ? 'Konfirmasi Penutupan Toko' : 'Konfirmasi Hapus Permanen'}
              </h3>
              <button
                type="button"
                onClick={() => setDangerModal(null)}
                className="p-1 text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-accent/10 border border-accent/25 text-xs text-ink leading-relaxed">
              {dangerModal === 'close' ? (
                <ul className="list-disc list-inside space-y-1">
                  <li>Semua produk toko akan dinonaktifkan otomatis.</li>
                  <li>Toko disembunyikan dari halaman publik &amp; pencarian.</li>
                  <li>Role akun Anda dikembalikan ke customer (kecuali admin/toko aktif lain).</li>
                  <li>Riwayat pesanan &amp; keuangan tetap tersimpan; Anda dapat mengajukan buka kembali nanti.</li>
                </ul>
              ) : (
                <ul className="list-disc list-inside space-y-1">
                  <li>Semua produk, foto produk, pengaturan pengiriman &amp; pembayaran, dan dokumen verifikasi akan <strong>dihapus permanen</strong>.</li>
                  <li>File terkait di Storage akan dibersihkan dan tindakan ini tidak dapat dibatalkan.</li>
                  <li>Role akun Anda dikembalikan ke customer.</li>
                </ul>
              )}
            </div>

            {dangerModal === 'close' && (
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-ink">Alasan Penutupan (Wajib)</label>
                <input
                  type="text"
                  required
                  minLength={5}
                  placeholder="Contoh: Fokus produksi offline sementara"
                  value={closeReason}
                  onChange={(e) => setCloseReason(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-ink">
                Ketik nama toko <span className="font-mono text-accent">{shop.name}</span> untuk konfirmasi:
              </label>
              <input
                type="text"
                required
                placeholder={shop.name}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                className="h-10 px-3 rounded-xl border border-border bg-bg text-xs font-mono text-ink"
              />
            </div>

            {dangerError && (
              <p className="text-xs font-semibold text-accent">{dangerError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDangerModal(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-bold text-ink-muted cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!isNameMatched || dangerLoading}
                className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-bold hover:bg-accent/90 disabled:opacity-40 cursor-pointer flex items-center gap-1.5"
              >
                {dangerLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{dangerModal === 'close' ? 'Tutup Toko Sekarang' : 'Hapus Permanen'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
