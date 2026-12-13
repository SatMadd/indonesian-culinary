'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { registerShopAction } from './actions';
import { slugify } from '@/lib/format';
import { INDONESIAN_PROVINCES, SHOP_DOCUMENT_TYPES } from '@/lib/constants/indonesia';
import type { Shop, ShopDocumentType } from '@/types';
import {
  Store,
  Upload,
  CheckCircle2,
  AlertCircle,
  Clock,
  XCircle,
  ArrowRight,
  FileText,
  Trash2,
  Loader2,
} from 'lucide-react';

interface ShopRegisterClientProps {
  userId: string;
  userEmail: string;
  existingShop: Shop | null;
}

interface UploadedDoc {
  type: ShopDocumentType;
  fileUrl: string;
  fileName: string;
}

export default function ShopRegisterClient({
  userId,
  existingShop,
}: ShopRegisterClientProps) {
  const router = useRouter();
  const supabase = createClient();

  const [name, setName] = useState(existingShop?.name ?? '');
  const [slug, setSlug] = useState(existingShop?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(!!existingShop?.slug);
  const [description, setDescription] = useState(existingShop?.description ?? '');
  const [address, setAddress] = useState(existingShop?.address ?? '');
  const [city, setCity] = useState(existingShop?.city ?? '');
  const [province, setProvince] = useState<string>(existingShop?.province ?? 'DKI Jakarta');
  const [phone, setPhone] = useState(existingShop?.phone ?? '');

  const [docType, setDocType] = useState<ShopDocumentType>('nib');
  const [documents, setDocuments] = useState<UploadedDoc[]>([]);
  const [uploading, setUploading] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (existingShop && existingShop.status === 'approved') {
    return (
      <div className="max-w-2xl mx-auto py-10">
        <div className="bg-surface border border-border rounded-2xl p-8 flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-full bg-primary/15 text-primary flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-semibold font-display text-ink">
            Toko Anda Sudah Disetujui!
          </h1>
          <p className="text-sm text-ink-muted max-w-md">
            Toko <span className="font-bold text-ink">{existingShop.name}</span> telah aktif.
            Kelola produk meal-kit, pengiriman, dan pesanan Anda melalui Dashboard Toko.
          </p>
          <div className="flex items-center gap-3 mt-2">
            <Link
              href="/shop/dashboard"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 transition-colors"
            >
              <span>Buka Dashboard Toko</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href={`/shops/${existingShop.slug}`}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-border bg-surface-muted text-ink text-xs font-bold hover:border-primary transition-colors"
            >
              Lihat Halaman Toko
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (existingShop && existingShop.status === 'pending') {
    return (
      <div className="max-w-2xl mx-auto py-10">
        <div className="bg-surface border border-border rounded-2xl p-8 flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-full bg-secondary/15 text-secondary flex items-center justify-center">
            <Clock className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-semibold font-display text-ink">
            Menunggu Verifikasi Admin
          </h1>
          <p className="text-sm text-ink-muted max-w-md">
            Pendaftaran toko <span className="font-bold text-ink">{existingShop.name}</span> ({existingShop.city},{' '}
            {existingShop.province}) sedang ditinjau oleh tim admin kami. Anda akan menerima notifikasi setelah diverifikasi.
          </p>
          <Link
            href="/"
            className="mt-2 px-5 py-2.5 rounded-xl border border-border bg-surface-muted text-ink text-xs font-bold hover:border-primary transition-colors"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    );
  }

  if (existingShop && existingShop.status === 'suspended') {
    return (
      <div className="max-w-2xl mx-auto py-10">
        <div className="bg-surface border border-accent/30 rounded-2xl p-8 flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-full bg-accent/15 text-accent flex items-center justify-center">
            <XCircle className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-semibold font-display text-ink">
            Toko Ditangguhkan
          </h1>
          <p className="text-sm text-ink-muted max-w-md">
            Toko <span className="font-bold text-ink">{existingShop.name}</span> sedang ditangguhkan.
            {existingShop.rejection_reason ? ` Alasan: ${existingShop.rejection_reason}` : ''}
          </p>
        </div>
      </div>
    );
  }

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugTouched) {
      setSlug(slugify(value));
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');

    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Ukuran dokumen maksimal 5 MB.');
      return;
    }

    setUploading(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
      const filePath = `${userId}/${docType}-${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('shop-documents')
        .upload(filePath, file, { upsert: true });

      if (uploadError) {
        throw new Error(uploadError.message);
      }

      setDocuments((prev) => [
        ...prev,
        { type: docType, fileUrl: filePath, fileName: file.name },
      ]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah dokumen.';
      setErrorMsg(`Gagal mengunggah dokumen ke penyimpanan: ${msg}`);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const removeDocument = (index: number) => {
    setDocuments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (documents.length === 0) {
      setErrorMsg('Silakan unggah minimal 1 dokumen verifikasi toko (NIB, P-IRT, atau Halal).');
      return;
    }

    setSubmitting(true);
    try {
      const result = await registerShopAction({
        name,
        slug,
        description,
        address,
        city,
        province: province as (typeof INDONESIAN_PROVINCES)[number],
        phone,
        documents: documents.map((d) => ({ type: d.type, fileUrl: d.fileUrl })),
      });

      if (result.error) {
        setErrorMsg(result.error);
      } else {
        setSuccessMsg('Pendaftaran toko berhasil dikirim dan sedang menunggu verifikasi admin!');
        router.refresh();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan sistem.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-8 flex flex-col gap-6">
      <div className="flex flex-col gap-1.5 pb-4 border-b border-border">
        <div className="flex items-center gap-2 text-primary">
          <Store className="w-5 h-5" />
          <span className="text-xs font-bold uppercase tracking-wider">Pendaftaran Mitra Toko</span>
        </div>
        <h1 className="text-2xl font-semibold font-display text-ink">
          Buka Toko Meal-Kit di Enaknyo
        </h1>
        <p className="text-xs text-ink-muted">
          Jual paket bahan masakan Nusantara segar atau setengah matang berdasarkan resep terkurasi.
        </p>
      </div>

      {existingShop?.status === 'rejected' && (
        <div className="p-4 rounded-xl bg-accent/10 border border-accent/25 text-accent text-xs flex flex-col gap-1">
          <span className="font-bold">Pengajuan Sebelumnya Ditolak</span>
          <span>Alasan: {existingShop.rejection_reason || 'Tidak memenuhi ketentuan.'}</span>
          <span className="text-ink-muted">Silakan perbaiki data dan ajukan kembali di bawah ini.</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-primary/10 border border-primary/25 text-primary text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-surface border border-border rounded-2xl p-6 flex flex-col gap-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink">Nama Toko</label>
            <input
              type="text"
              required
              placeholder="Contoh: Dapur Minang Makmur"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink">Slug URL Toko</label>
            <input
              type="text"
              required
              placeholder="dapur-minang-makmur"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(slugify(e.target.value));
              }}
              className="h-10 px-3 rounded-xl border border-border bg-bg text-sm font-mono text-ink focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Deskripsi Toko</label>
          <textarea
            required
            rows={3}
            placeholder="Ceritakan keunggulan bahan segar dan spesialisasi kuliner daerah toko Anda..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="p-3 rounded-xl border border-border bg-bg text-sm text-ink focus:outline-none focus:border-primary"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink">Provinsi</label>
            <select
              value={province}
              onChange={(e) => setProvince(e.target.value)}
              className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink focus:outline-none focus:border-primary"
            >
              {INDONESIAN_PROVINCES.map((prov) => (
                <option key={prov} value={prov}>
                  {prov}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink">Kota / Kabupaten</label>
            <input
              type="text"
              required
              placeholder="Contoh: Kota Padang"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink">Nomor Telepon / WhatsApp</label>
            <input
              type="tel"
              required
              placeholder="081234567890"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Alamat Lengkap Toko / Gudang</label>
          <textarea
            required
            rows={2}
            placeholder="Jl. Sudirman No. 45, Kec. Padang Barat..."
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="p-3 rounded-xl border border-border bg-bg text-sm text-ink focus:outline-none focus:border-primary"
          />
        </div>

        {/* Document Upload */}
        <div className="p-4 rounded-xl bg-surface-muted border border-border flex flex-col gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-bold text-ink">Dokumen Verifikasi Toko</span>
            <span className="text-[11px] text-ink-muted">
              Unggah dokumen izin usaha atau pangan (NIB, P-IRT, Sertifikat Halal, atau lainnya; maks. 5 MB).
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as ShopDocumentType)}
              className="h-9 px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-ink focus:outline-none focus:border-primary"
            >
              {SHOP_DOCUMENT_TYPES.map((dt) => (
                <option key={dt.id} value={dt.id}>
                  {dt.label}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 px-4 h-9 rounded-xl bg-surface border border-border hover:border-primary text-xs font-bold text-ink cursor-pointer transition-colors">
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-primary" />}
              <span>{uploading ? 'Mengunggah...' : 'Pilih File Dokumen'}</span>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={handleFileUpload}
                disabled={uploading}
                className="hidden"
              />
            </label>
          </div>

          {documents.length > 0 && (
            <div className="flex flex-col gap-2 mt-1">
              {documents.map((doc, idx) => (
                <div
                  key={`${doc.fileUrl}-${idx}`}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-surface border border-border text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-primary flex-shrink-0" />
                    <span className="uppercase font-bold text-secondary text-[10px] px-1.5 py-0.5 rounded bg-surface-muted border border-border">
                      {doc.type}
                    </span>
                    <span className="truncate text-ink font-medium">{doc.fileName}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeDocument(idx)}
                    className="p-1 text-ink-muted hover:text-accent transition-colors cursor-pointer"
                    title="Hapus dokumen"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <Link
            href="/"
            className="px-4 py-2.5 rounded-xl border border-border text-xs font-bold text-ink-muted hover:text-ink transition-colors"
          >
            Batal
          </Link>
          <button
            type="submit"
            disabled={submitting || uploading}
            className="px-6 py-2.5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-50 text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-2"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{submitting ? 'Mengirim Pendaftaran...' : 'Ajukan Pendaftaran Toko'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
