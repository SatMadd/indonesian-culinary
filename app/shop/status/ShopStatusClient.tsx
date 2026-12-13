'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { reapplyClosedShopAction, uploadShopDocumentAction } from '../register/actions';
import { SHOP_DOCUMENT_TYPES } from '@/lib/constants/indonesia';
import type { Shop, ShopDocumentType } from '@/types';
import {
  Store,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  Upload,
  FileText,
  Loader2,
  ShieldAlert,
} from 'lucide-react';

export default function ShopStatusClient({
  userId,
  shop,
  notice,
}: {
  userId: string;
  shop: Shop | null;
  notice?: string;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [docType, setDocType] = useState<ShopDocumentType>('nib');
  const [uploading, setUploading] = useState(false);
  const [reapplying, setReapplying] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(
    null,
  );

  const handleUploadReplacementDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !shop) return;
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', message: 'Ukuran dokumen maksimal 5 MB.' });
      return;
    }

    setUploading(true);
    setFeedback(null);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
      const filePath = `${userId}/${docType}-${Date.now()}.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from('shop-documents')
        .upload(filePath, file, { upsert: true });

      if (uploadErr) throw new Error(uploadErr.message);

      const res = await uploadShopDocumentAction(shop.id, docType, filePath);
      if (res.error) throw new Error(res.error);

      setFeedback({ type: 'success', message: 'Dokumen baru berhasil diunggah untuk ditinjau admin.' });
      router.refresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengunggah dokumen.',
      });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleReapplyClosed = async () => {
    if (!shop) return;
    setReapplying(true);
    setFeedback(null);
    const res = await reapplyClosedShopAction(shop.id);
    if (res.error) {
      setFeedback({ type: 'error', message: res.error });
    } else {
      setFeedback({
        type: 'success',
        message: 'Pengajuan pembukaan kembali toko telah dikirim ke admin!',
      });
      router.refresh();
    }
    setReapplying(false);
  };

  return (
    <div className="max-w-3xl mx-auto py-8 flex flex-col gap-6">
      {notice && (
        <div className="p-4 rounded-2xl bg-secondary/10 border border-secondary/30 text-ink text-xs font-semibold flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-secondary flex-shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-xs font-semibold ${
            feedback.type === 'error'
              ? 'bg-accent/10 border-accent/25 text-accent'
              : 'bg-primary/10 border-primary/25 text-primary'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {!shop ? (
        <div className="bg-surface border border-border rounded-2xl p-8 flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-full bg-primary/15 text-primary flex items-center justify-center">
            <Store className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-semibold font-display text-ink">
            Anda Belum Memiliki Toko
          </h1>
          <p className="text-xs text-ink-muted max-w-md leading-relaxed">
            Daftarkan toko Anda untuk menjual paket meal-kit resep Nusantara di Enaknyo.
          </p>
          <Link
            href="/shop/register"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
          >
            <span>Buka Toko Sekarang</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-2xl p-8 flex flex-col gap-6">
          {/* Branch strictly on real shop.status */}
          {shop.status === 'pending' && (
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-12 h-12 rounded-full bg-secondary/15 text-secondary flex items-center justify-center">
                <Clock className="w-6 h-6" />
              </div>
              <span className="px-3 py-1 rounded-full bg-secondary/15 text-secondary text-[11px] font-bold uppercase">
                Menunggu Verifikasi Admin
              </span>
              <h1 className="text-2xl font-semibold font-display text-ink">{shop.name}</h1>
              <p className="text-xs text-ink-muted max-w-lg leading-relaxed">
                Pengajuan toko Anda ({shop.city}, {shop.province}) sedang ditinjau oleh admin.
                Anda akan menerima notifikasi begitu status diverifikasi.
              </p>
              <Link
                href="/"
                className="mt-2 px-5 py-2.5 rounded-xl border border-border bg-surface-muted text-xs font-bold text-ink hover:border-primary"
              >
                Kembali ke Beranda
              </Link>
            </div>
          )}

          {shop.status === 'approved' && (
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-12 h-12 rounded-full bg-primary/15 text-primary flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <span className="px-3 py-1 rounded-full bg-primary/15 text-primary text-[11px] font-bold uppercase">
                Toko Aktif &amp; Disetujui
              </span>
              <h1 className="text-2xl font-semibold font-display text-ink">{shop.name}</h1>
              <p className="text-xs text-ink-muted max-w-lg leading-relaxed">
                Toko Anda aktif dan siap menerima pesanan. Kelola produk, pengiriman, pembayaran, dan
                pesanan dari Dashboard Toko.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
                <Link
                  href="/shop/dashboard"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
                >
                  <span>Buka Dashboard Toko</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href={`/shops/${shop.slug}`}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-border bg-surface-muted text-ink text-xs font-bold hover:border-primary"
                >
                  <span>Lihat Halaman Toko</span>
                </Link>
              </div>
            </div>
          )}

          {shop.status === 'rejected' && (
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-12 h-12 rounded-full bg-accent/15 text-accent flex items-center justify-center">
                <XCircle className="w-6 h-6" />
              </div>
              <span className="px-3 py-1 rounded-full bg-accent/15 text-accent text-[11px] font-bold uppercase">
                Pengajuan Ditolak
              </span>
              <h1 className="text-2xl font-semibold font-display text-ink">{shop.name}</h1>
              <div className="w-full max-w-lg p-4 rounded-xl bg-accent/10 border border-accent/25 text-left text-xs text-accent">
                <span className="font-bold block mb-1">Alasan Penolakan:</span>
                <span>{shop.rejection_reason || 'Data atau dokumen belum memenuhi persyaratan.'}</span>
              </div>
              <Link
                href="/shop/register"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 mt-1"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Perbaiki Data &amp; Ajukan Ulang</span>
              </Link>
            </div>
          )}

          {shop.status === 'suspended' && (
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-12 h-12 rounded-full bg-accent/15 text-accent flex items-center justify-center">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <span className="px-3 py-1 rounded-full bg-accent/15 text-accent text-[11px] font-bold uppercase">
                Toko Ditangguhkan
              </span>
              <h1 className="text-2xl font-semibold font-display text-ink">{shop.name}</h1>
              <div className="w-full max-w-lg p-4 rounded-xl bg-accent/10 border border-accent/25 text-left text-xs">
                <span className="font-bold text-accent block mb-1">Alasan Penangguhan:</span>
                <p className="text-ink">{shop.suspension_reason || 'Pelanggaran kebijakan operasional toko.'}</p>
                {shop.suspended_at && (
                  <span className="text-[11px] text-ink-muted block mt-1.5">
                    Ditangguhkan pada: {new Date(shop.suspended_at).toLocaleString('id-ID')}
                  </span>
                )}
              </div>
              <div className="w-full max-w-lg p-4 rounded-xl bg-surface-muted border border-border text-left text-xs text-ink-muted leading-relaxed">
                <span className="font-bold text-ink block mb-1">Langkah Banding / Pemulihan:</span>
                Produk toko Anda disembunyikan dari katalog publik dan dashboard berada dalam{' '}
                <strong className="text-ink">mode baca saja</strong>. Jika penangguhan terkait dokumen
                legalitas, unggah dokumen perbaikan di bawah ini lalu hubungi tim admin Enaknyo untuk
                mengaktifkan kembali toko Anda.
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 mt-1">
                <Link
                  href="/shop/dashboard"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
                >
                  <span>Buka Dashboard (Mode Baca Saja)</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/shop/dashboard/settings"
                  className="px-5 py-2.5 rounded-xl border border-border bg-surface-muted text-xs font-bold text-ink hover:border-accent hover:text-accent"
                >
                  Pengaturan / Tutup Toko
                </Link>
              </div>
            </div>
          )}

          {shop.status === 'closed' && (
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-12 h-12 rounded-full bg-surface-muted text-ink-muted flex items-center justify-center border border-border">
                <Store className="w-6 h-6" />
              </div>
              <span className="px-3 py-1 rounded-full bg-surface-muted border border-border text-ink-muted text-[11px] font-bold uppercase">
                Toko Ditutup
              </span>
              <h1 className="text-2xl font-semibold font-display text-ink">{shop.name}</h1>
              <div className="w-full max-w-lg p-4 rounded-xl bg-surface-muted border border-border text-left text-xs">
                <span className="font-bold text-ink block mb-1">Catatan Penutupan:</span>
                <p className="text-ink-muted">{shop.closed_reason || 'Ditutup oleh pemilik toko.'}</p>
                {shop.closed_at && (
                  <span className="text-[11px] text-ink-muted block mt-1.5">
                    Ditutup pada: {new Date(shop.closed_at).toLocaleString('id-ID')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 mt-1">
                <button
                  type="button"
                  disabled={reapplying}
                  onClick={handleReapplyClosed}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                >
                  {reapplying ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  <span>Ajukan Buka Toko Kembali</span>
                </button>
                <Link
                  href="/shop/register"
                  className="px-5 py-2.5 rounded-xl border border-border bg-surface-muted text-xs font-bold text-ink hover:border-primary"
                >
                  Ubah Profil &amp; Ajukan Ulang
                </Link>
              </div>
            </div>
          )}

          {/* Documents status & replacement upload section */}
          <div className="border-t border-border pt-5 flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Dokumen Verifikasi Toko ({shop.shop_documents?.length ?? 0})
              </span>
              {shop.status !== 'closed' && (
                <div className="flex items-center gap-2">
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as ShopDocumentType)}
                    className="h-8 px-2.5 rounded-lg border border-border bg-bg text-xs text-ink"
                  >
                    {SHOP_DOCUMENT_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-primary/40 bg-primary/10 text-primary text-xs font-bold cursor-pointer hover:bg-primary/15">
                    {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>Unggah Dokumen Baru</span>
                    <input
                      type="file"
                      accept=".pdf,image/*"
                      onChange={handleUploadReplacementDoc}
                      disabled={uploading}
                      className="hidden"
                    />
                  </label>
                </div>
              )}
            </div>

            {shop.shop_documents && shop.shop_documents.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {shop.shop_documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-surface-muted border border-border text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-primary flex-shrink-0" />
                      <div className="min-w-0">
                        <span className="font-bold uppercase text-ink block">{doc.type}</span>
                        <span className="text-[11px] text-ink-muted truncate block">
                          {doc.file_url.split('/').pop()}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        doc.status === 'approved'
                          ? 'bg-primary/15 text-primary'
                          : doc.status === 'rejected'
                          ? 'bg-accent/15 text-accent'
                          : 'bg-secondary/15 text-secondary'
                      }`}
                    >
                      {doc.status === 'rejected' ? 'Perlu Unggah Ulang' : doc.status}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-ink-muted">Belum ada dokumen diunggah.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
