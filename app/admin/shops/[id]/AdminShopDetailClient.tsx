'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  approveShop,
  rejectShop,
  suspendShop,
  reactivateShop,
  forceCloseShopAction,
  forceDeactivateProductAction,
  getShopDocumentSignedUrl,
} from '@/app/admin/actions';
import { updateShopCommissionAction } from '@/app/admin/phase4-actions';
import ShopDocumentViewerModal from '@/components/ShopDocumentViewerModal';
import { formatIDR } from '@/lib/format';
import type { AuditLog, PayoutLedgerEntry, Product, Shop, ShopDocument } from '@/types';
import {
  Store,
  FileText,
  ExternalLink,
  Package,
  ShoppingBag,
  Star,
  Wallet,
  ScrollText,
  ShieldAlert,
  CheckCircle2,
  Ban,
  AlertCircle,
  Loader2,
  Percent,
} from 'lucide-react';

interface AdminShopDetailClientProps {
  shop: Shop;
  documents: ShopDocument[];
  owner: {
    id: string;
    displayName: string | null;
    email: string | null;
    role: string;
    isSuspended: boolean;
  };
  products: Array<Product & { recipes_db?: { id: number; title: string; slug: string } | null }>;
  recentOrders: Array<{
    id: string;
    order_id: string;
    status: string;
    subtotal: number;
    shipping_cost: number;
    commission_amount: number;
    courier: string;
    tracking_number: string | null;
    created_at: string;
    orders?: { order_number: string; payment_status: string } | null;
  }>;
  reviews: Array<{
    id: string;
    rating: number;
    shop_rating: number | null;
    comment: string | null;
    created_at: string;
    product_id: string | null;
    products?: { title: string } | null;
  }>;
  ledger: PayoutLedgerEntry[];
  auditLogs: AuditLog[];
}

export default function AdminShopDetailClient({
  shop: initialShop,
  documents: initialDocuments,
  owner,
  products: initialProducts,
  recentOrders,
  reviews,
  ledger,
  auditLogs,
}: AdminShopDetailClientProps) {
  const [shop, setShop] = useState<Shop>(initialShop);
  const [documents, setDocuments] = useState<ShopDocument[]>(initialDocuments);
  const [products, setProducts] = useState(initialProducts);

  const [commissionRate, setCommissionRate] = useState<number>(Number(initialShop.commission_rate ?? 5));
  const [commissionReason, setCommissionReason] = useState('');

  const [actionMode, setActionMode] = useState<'reject' | 'suspend' | 'reactivate' | 'force_close' | null>(null);
  const [actionReason, setActionReason] = useState('');

  const [deactivatingProductId, setDeactivatingProductId] = useState<string | null>(null);
  const [deactivateReason, setDeactivateReason] = useState('');

  const [docPreview, setDocPreview] = useState<{
    document: ShopDocument;
    signedUrl: string;
    isPdf: boolean;
    fileName: string;
  } | null>(null);

  const [pendingId, setPendingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const clearFeedback = () => {
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleOpenDoc = async (doc: ShopDocument) => {
    clearFeedback();
    setPendingId(`doc-${doc.id}`);
    const res = await getShopDocumentSignedUrl(doc.file_url);
    setPendingId(null);
    if (res.error || !res.url) {
      setErrorMsg(res.error || 'Gagal membuka dokumen');
      return;
    }
    setDocPreview({
      document: doc,
      signedUrl: res.url,
      isPdf: Boolean(res.isPdf),
      fileName: res.fileName || doc.file_url,
    });
  };

  const handleApprove = async () => {
    clearFeedback();
    setPendingId('approve');
    const res = await approveShop(shop.id);
    setPendingId(null);
    if (res.error) setErrorMsg(res.error);
    else {
      setShop((prev) => ({ ...prev, status: 'approved', rejection_reason: null }));
      setSuccessMsg('Toko disetujui dan role pemilik disinkronkan ke shop_owner.');
    }
  };

  const handleReasonActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionMode || actionReason.trim().length < 5) {
      setErrorMsg('Alasan minimal 5 karakter wajib diisi.');
      return;
    }
    clearFeedback();
    setPendingId(actionMode);
    let res: { error?: string; success?: boolean } = {};
    if (actionMode === 'reject') res = await rejectShop(shop.id, actionReason);
    else if (actionMode === 'suspend') res = await suspendShop(shop.id, actionReason);
    else if (actionMode === 'reactivate') res = await reactivateShop(shop.id, actionReason);
    else if (actionMode === 'force_close') res = await forceCloseShopAction(shop.id, actionReason);
    setPendingId(null);

    if (res.error) {
      setErrorMsg(res.error);
      return;
    }

    if (actionMode === 'reject') {
      setShop((prev) => ({ ...prev, status: 'rejected', rejection_reason: actionReason }));
      setSuccessMsg('Pengajuan toko ditolak.');
    } else if (actionMode === 'suspend') {
      setShop((prev) => ({ ...prev, status: 'suspended', suspension_reason: actionReason }));
      setSuccessMsg('Toko ditangguhkan dan produk disembunyikan dari publik.');
    } else if (actionMode === 'reactivate') {
      setShop((prev) => ({ ...prev, status: 'approved', suspension_reason: null }));
      setSuccessMsg('Toko diaktifkan kembali.');
    } else if (actionMode === 'force_close') {
      setShop((prev) => ({ ...prev, status: 'closed', closed_reason: actionReason, is_open: false }));
      setProducts((prev) => prev.map((p) => ({ ...p, status: 'inactive' })));
      setSuccessMsg('Toko ditutup paksa dan seluruh produk dinonaktifkan.');
    }
    setActionMode(null);
    setActionReason('');
  };

  const handleSaveCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (commissionReason.trim().length < 5) {
      setErrorMsg('Alasan perubahan komisi minimal 5 karakter wajib diisi.');
      return;
    }
    clearFeedback();
    setPendingId('commission');
    const res = await updateShopCommissionAction(shop.id, Number(commissionRate), commissionReason);
    setPendingId(null);
    if (res.error) setErrorMsg(res.error);
    else {
      setShop((prev) => ({ ...prev, commission_rate: Number(commissionRate) }));
      setCommissionReason('');
      setSuccessMsg(`Tarif komisi diperbarui ke ${commissionRate}%.`);
    }
  };

  const handleDeactivateProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deactivatingProductId || deactivateReason.trim().length < 5) {
      setErrorMsg('Alasan penonaktifan produk minimal 5 karakter.');
      return;
    }
    clearFeedback();
    setPendingId(`deact-${deactivatingProductId}`);
    const res = await forceDeactivateProductAction(deactivatingProductId, deactivateReason);
    setPendingId(null);
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }
    setProducts((prev) =>
      prev.map((p) => (p.id === deactivatingProductId ? { ...p, status: 'inactive' } : p)),
    );
    setDeactivatingProductId(null);
    setDeactivateReason('');
    setSuccessMsg('Produk dinonaktifkan dan notifikasi dikirim ke pemilik toko.');
  };

  return (
    <div className="flex flex-col gap-6 font-sans">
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

      {/* Header & Admin Actions */}
      <div className="bg-surface border border-border rounded-2xl p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Store className="w-5 h-5 text-primary" />
              <h1 className="text-xl font-bold text-ink font-display">{shop.name}</h1>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                  shop.status === 'approved'
                    ? 'bg-primary/15 text-primary'
                    : shop.status === 'pending'
                    ? 'bg-secondary/15 text-secondary'
                    : shop.status === 'closed'
                    ? 'bg-surface-muted text-ink-muted border border-border'
                    : 'bg-accent/15 text-accent'
                }`}
              >
                {shop.status}
              </span>
              {shop.is_seed && (
                <span className="px-2 py-0.5 rounded bg-surface-muted border border-border text-[10px] font-mono text-ink-muted">
                  SEED
                </span>
              )}
            </div>
            <p className="text-xs text-ink-muted font-mono">
              ID: {shop.id} • /{shop.slug}
            </p>
            <p className="text-xs text-ink-muted">
              {shop.address} • {shop.city}, {shop.province} • Telp: {shop.phone}
            </p>
            <p className="text-xs text-ink-muted">
              Pemilik: <strong className="text-ink">{owner.displayName || 'Tanpa Nama'}</strong>{' '}
              ({owner.email || owner.id.slice(0, 8)}) • Role profil:{' '}
              <span className="font-mono text-primary font-bold">{owner.role}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {shop.status === 'approved' && (
              <Link
                href={`/shops/${shop.slug}`}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-border text-xs font-bold text-ink hover:border-primary"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Lihat Etalase</span>
              </Link>
            )}
            {shop.status === 'pending' && (
              <>
                <button
                  type="button"
                  disabled={!!pendingId}
                  onClick={handleApprove}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {pendingId === 'approve' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Setujui Toko</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActionMode('reject')}
                  className="px-3.5 py-1.5 rounded-xl border border-accent/40 text-accent text-xs font-bold cursor-pointer"
                >
                  Tolak
                </button>
              </>
            )}
            {shop.status === 'approved' && (
              <button
                type="button"
                onClick={() => setActionMode('suspend')}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl border border-accent/40 text-accent text-xs font-bold hover:bg-accent/10 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Tangguhkan</span>
              </button>
            )}
            {shop.status === 'suspended' && (
              <button
                type="button"
                onClick={() => setActionMode('reactivate')}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Aktifkan Kembali</span>
              </button>
            )}
            {(shop.status === 'approved' || shop.status === 'suspended') && (
              <button
                type="button"
                onClick={() => setActionMode('force_close')}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-accent text-white text-xs font-bold cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Tutup Paksa</span>
              </button>
            )}
          </div>
        </div>

        {(shop.rejection_reason || shop.suspension_reason || shop.closed_reason) && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-border">
            {shop.rejection_reason && (
              <div className="p-3 rounded-xl bg-accent/5 border border-accent/20">
                <span className="font-bold text-accent block">Alasan Penolakan:</span>
                <span className="text-ink">{shop.rejection_reason}</span>
              </div>
            )}
            {shop.suspension_reason && (
              <div className="p-3 rounded-xl bg-accent/5 border border-accent/20">
                <span className="font-bold text-accent block">Alasan Penangguhan:</span>
                <span className="text-ink">{shop.suspension_reason}</span>
              </div>
            )}
            {shop.closed_reason && (
              <div className="p-3 rounded-xl bg-surface-muted border border-border">
                <span className="font-bold text-ink block">Alasan Penutupan:</span>
                <span className="text-ink-muted">{shop.closed_reason}</span>
              </div>
            )}
          </div>
        )}

        {actionMode && (
          <form onSubmit={handleReasonActionSubmit} className="p-4 rounded-xl bg-surface-muted border border-border flex flex-col gap-3">
            <label className="text-xs font-bold text-ink">
              Alasan{' '}
              {actionMode === 'reject'
                ? 'Penolakan'
                : actionMode === 'suspend'
                ? 'Penangguhan'
                : actionMode === 'reactivate'
                ? 'Aktivasi Kembali'
                : 'Penutupan Paksa'}{' '}
              (Wajib, min. 5 karakter)
            </label>
            <input
              type="text"
              required
              minLength={5}
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder="Tuliskan alasan resmi yang akan dicatat di audit log dan dikirim ke pemilik toko..."
              className="h-10 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
            />
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={!!pendingId}
                className="px-4 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
              >
                {pendingId === actionMode ? 'Memproses...' : 'Kirim & Catat Audit'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionMode(null);
                  setActionReason('');
                }}
                className="px-4 py-1.5 rounded-xl border border-border text-xs font-bold text-ink-muted cursor-pointer"
              >
                Batal
              </button>
            </div>
          </form>
        )}

        {/* Commission adjustment */}
        <form onSubmit={handleSaveCommission} className="pt-3 border-t border-border flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-bold text-ink-muted flex items-center gap-1">
              <Percent className="w-3 h-3 text-primary" />
              Komisi Toko (%)
            </label>
            <input
              type="number"
              min={0}
              max={50}
              step={0.5}
              value={commissionRate}
              onChange={(e) => setCommissionRate(Number(e.target.value))}
              className="w-24 h-9 px-3 rounded-lg border border-border bg-bg text-xs font-bold text-ink"
            />
          </div>
          <div className="flex-1 min-w-[220px] flex flex-col gap-1">
            <label className="text-[11px] font-bold text-ink-muted">Alasan Perubahan Komisi (Wajib)</label>
            <input
              type="text"
              required
              minLength={5}
              value={commissionReason}
              onChange={(e) => setCommissionReason(e.target.value)}
              placeholder="Misal: Program promo mitra UMKM bulan ini"
              className="h-9 px-3 rounded-lg border border-border bg-bg text-xs text-ink"
            />
          </div>
          <button
            type="submit"
            disabled={pendingId === 'commission'}
            className="h-9 px-4 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Simpan Komisi
          </button>
        </form>
      </div>

      {/* Documents */}
      <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
        <h2 className="text-sm font-bold text-ink uppercase tracking-wider flex items-center gap-2">
          <FileText className="w-4 h-4 text-primary" />
          Dokumen Legalitas ({documents.length})
        </h2>
        {documents.length === 0 ? (
          <p className="text-xs text-ink-muted">Belum ada dokumen yang diunggah.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="p-3.5 rounded-xl bg-surface-muted border border-border flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase text-ink">{doc.type}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        doc.status === 'approved'
                          ? 'bg-primary/15 text-primary'
                          : doc.status === 'rejected'
                          ? 'bg-accent/15 text-accent'
                          : 'bg-secondary/15 text-secondary'
                      }`}
                    >
                      {doc.status}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-ink-muted truncate mt-1">{doc.file_url}</p>
                </div>
                <button
                  type="button"
                  disabled={pendingId === `doc-${doc.id}`}
                  onClick={() => handleOpenDoc(doc)}
                  className="px-3 py-1.5 rounded-lg bg-surface border border-border hover:border-primary text-xs font-bold text-ink cursor-pointer flex-shrink-0"
                >
                  {pendingId === `doc-${doc.id}` ? 'Memuat...' : 'Pratinjau & Verifikasi'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Products */}
      <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
        <h2 className="text-sm font-bold text-ink uppercase tracking-wider flex items-center gap-2">
          <Package className="w-4 h-4 text-primary" />
          Produk Toko ({products.length})
        </h2>
        {products.length === 0 ? (
          <p className="text-xs text-ink-muted">Toko ini belum memiliki produk meal-kit.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {products.map((prod) => (
              <div
                key={prod.id}
                className="p-3.5 rounded-xl bg-surface-muted border border-border flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          prod.status === 'active'
                            ? 'bg-primary/15 text-primary'
                            : 'bg-surface text-ink-muted border border-border'
                        }`}
                      >
                        {prod.status}
                      </span>
                      <span className="text-xs font-bold text-ink">{prod.title}</span>
                    </div>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      {formatIDR(Number(prod.price))} • Stok: {prod.stock} • {prod.serving_size} porsi • Resep:{' '}
                      {prod.recipes_db?.title || `#${prod.recipe_id}`}
                    </p>
                  </div>
                  {prod.status === 'active' && deactivatingProductId !== prod.id && (
                    <button
                      type="button"
                      onClick={() => setDeactivatingProductId(prod.id)}
                      className="px-3 py-1.5 rounded-lg border border-accent/40 text-accent text-xs font-bold hover:bg-accent/10 cursor-pointer"
                    >
                      Nonaktifkan Produk
                    </button>
                  )}
                </div>

                {deactivatingProductId === prod.id && (
                  <form onSubmit={handleDeactivateProductSubmit} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                    <input
                      type="text"
                      required
                      minLength={5}
                      value={deactivateReason}
                      onChange={(e) => setDeactivateReason(e.target.value)}
                      placeholder="Alasan menonaktifkan produk..."
                      className="flex-1 h-8 px-3 rounded-lg border border-border bg-bg text-xs text-ink"
                    />
                    <div className="flex gap-2">
                      <button type="submit" disabled={!!pendingId} className="px-3 h-8 rounded-lg bg-accent text-white text-xs font-bold cursor-pointer">
                        Konfirmasi
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeactivatingProductId(null);
                          setDeactivateReason('');
                        }}
                        className="px-3 h-8 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Orders & Payout Ledger */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold text-ink uppercase tracking-wider flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-primary" />
            Pesanan Terbaru ({recentOrders.length})
          </h2>
          {recentOrders.length === 0 ? (
            <p className="text-xs text-ink-muted">Belum ada pesanan.</p>
          ) : (
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
              {recentOrders.map((ord) => (
                <div key={ord.id} className="p-3 rounded-xl bg-surface-muted border border-border text-xs flex justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-ink">
                      {ord.orders?.order_number || ord.order_id.slice(0, 8)}
                    </span>
                    <span className="block text-[11px] text-ink-muted">
                      {ord.courier.toUpperCase()} • {ord.status} • Bayar: {ord.orders?.payment_status || '-'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-bold text-primary block">{formatIDR(Number(ord.subtotal))}</span>
                    <span className="text-[10px] text-ink-muted">
                      {new Date(ord.created_at).toLocaleDateString('id-ID')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold text-ink uppercase tracking-wider flex items-center gap-2">
            <Wallet className="w-4 h-4 text-primary" />
            Payout Ledger ({ledger.length})
          </h2>
          {ledger.length === 0 ? (
            <p className="text-xs text-ink-muted">Belum ada catatan settlement.</p>
          ) : (
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
              {ledger.map((l) => (
                <div key={l.id} className="p-3 rounded-xl bg-surface-muted border border-border text-xs flex justify-between gap-2">
                  <div>
                    <span className="font-bold uppercase text-ink">{l.status}</span>
                    <span className="block text-[11px] text-ink-muted">
                      Bruto {formatIDR(Number(l.gross_amount))} • Komisi {l.commission_rate}% (
                      {formatIDR(Number(l.commission_amount))})
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-bold text-primary block">{formatIDR(Number(l.net_amount))}</span>
                    <span className="text-[10px] text-ink-muted">
                      {new Date(l.created_at).toLocaleDateString('id-ID')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Reviews & Audit Trail */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold text-ink uppercase tracking-wider flex items-center gap-2">
            <Star className="w-4 h-4 text-secondary" />
            Ulasan Pembeli ({reviews.length})
          </h2>
          {reviews.length === 0 ? (
            <p className="text-xs text-ink-muted">Belum ada ulasan.</p>
          ) : (
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
              {reviews.map((rev) => (
                <div key={rev.id} className="p-3 rounded-xl bg-surface-muted border border-border text-xs flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span className="font-bold text-ink">
                      {rev.products?.title || 'Toko'} • ★ {rev.shop_rating ?? rev.rating}/5
                    </span>
                    <span className="text-[10px] text-ink-muted">
                      {new Date(rev.created_at).toLocaleDateString('id-ID')}
                    </span>
                  </div>
                  {rev.comment && <p className="text-ink-muted">{rev.comment}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold text-ink uppercase tracking-wider flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-primary" />
            Audit Trail Toko ({auditLogs.length})
          </h2>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-ink-muted">Belum ada riwayat audit untuk toko ini.</p>
          ) : (
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
              {auditLogs.map((log) => (
                <div key={log.id} className="p-3 rounded-xl bg-surface-muted border border-border text-xs flex flex-col gap-1">
                  <div className="flex justify-between items-center gap-2">
                    <span className="font-mono font-bold text-primary">{log.action}</span>
                    <span className="text-[10px] font-mono text-ink-muted">
                      {new Date(log.created_at).toLocaleString('id-ID')}
                    </span>
                  </div>
                  {log.after_data && (
                    <pre className="text-[10px] font-mono text-ink-muted whitespace-pre-wrap break-all">
                      {JSON.stringify(log.after_data)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {docPreview && (
        <ShopDocumentViewerModal
          document={docPreview.document}
          signedUrl={docPreview.signedUrl}
          isPdf={docPreview.isPdf}
          fileName={docPreview.fileName}
          onClose={() => setDocPreview(null)}
          onStatusUpdated={(docId, status) => {
            setDocuments((prev) => prev.map((d) => (d.id === docId ? { ...d, status } : d)));
            setSuccessMsg(
              status === 'approved'
                ? 'Dokumen diverifikasi valid.'
                : 'Permintaan unggah ulang dokumen dikirim ke pemilik toko.',
            );
          }}
        />
      )}
    </div>
  );
}
