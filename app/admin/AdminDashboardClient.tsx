'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  approveRecipe,
  rejectRecipe,
  approveChangeRequest,
  rejectChangeRequest,
  approveShop,
  rejectShop,
  suspendShop,
  reactivateShop,
  forceCloseShopAction,
  getShopDocumentSignedUrl,
} from './actions';
import ShopDocumentViewerModal from '@/components/ShopDocumentViewerModal';
import {
  processPayoutAction,
  toggleUserSuspensionAction,
  updateDefaultCommissionAction,
  updateShopCommissionAction,
  updateUserRoleAction,
} from './phase4-actions';
import { formatIDR } from '@/lib/format';
import {
  ChefHat,
  AlertCircle,
  BookOpen,
  Clock,
  BarChart,
  User,
  Loader2,
  Store,
  FileText,
  MapPin,
  Phone,
  ExternalLink,
  ShieldAlert,
  CheckCircle2,
  Package,
  Wallet,
  Percent,
  Users,
  ScrollText,
  Search,
  Star,
  Ban,
  Eye,
} from 'lucide-react';
import type { AuditLog, PayoutRequest, Recipe, Shop, ShopDocument, UserRole } from '@/types';

export interface AdminShopKpi {
  shopId: string;
  productsCount: number;
  activeProductsCount: number;
  ordersCount: number;
  gmv: number;
  avgRating: number | null;
  reviewsCount: number;
  lastActivityAt: string | null;
}

export interface ChangeRequestRecord {
  id: number;
  recipe_id: number;
  requested_by: string;
  type: 'edit' | 'delete';
  proposed_data: Record<string, unknown> | null;
  status: string;
  created_at: string;
  recipes_db?: Recipe | null;
}

export interface AdminOrderSummary {
  id: string;
  order_number: string;
  payment_method: string;
  payment_status: string;
  grand_total: number;
  created_at: string;
  address_snapshot: { recipient_name: string; city: string; province: string };
  shop_orders: Array<{
    id: string;
    status: string;
    subtotal: number;
    courier: string;
    shops: { name: string; slug: string } | null;
    order_items: Array<{ id: string; title_snapshot: string; quantity: number; serving_size: number }>;
  }>;
}

export interface AdminUserRecord {
  id: string;
  email: string | null;
  display_name: string | null;
  role: UserRole;
  is_suspended: boolean;
  suspended_reason: string | null;
  created_at: string;
}

interface AdminDashboardClientProps {
  pendingRecipes: Recipe[];
  pendingRequests: ChangeRequestRecord[];
  pendingShops: Shop[];
  activeShops: Shop[];
  allShops: Shop[];
  shopKpis: Record<string, AdminShopKpi>;
  allOrders: AdminOrderSummary[];
  payouts: PayoutRequest[];
  defaultCommissionRate: number;
  users: AdminUserRecord[];
  auditLogs: AuditLog[];
}

type AdminTab = 'shops' | 'all-shops' | 'recipes' | 'requests' | 'orders' | 'payouts' | 'commission' | 'users' | 'audit';

export default function AdminDashboardClient({
  pendingRecipes: initialRecipes,
  pendingRequests: initialRequests,
  pendingShops: initialPendingShops,
  activeShops: initialActiveShops,
  allShops: initialAllShops,
  shopKpis,
  allOrders,
  payouts: initialPayouts,
  defaultCommissionRate: initialDefaultRate,
  users: initialUsers,
  auditLogs,
}: AdminDashboardClientProps) {
  const [recipes, setRecipes] = useState<Recipe[]>(initialRecipes);
  const [requests, setRequests] = useState<ChangeRequestRecord[]>(initialRequests);
  const [pendingShops, setPendingShops] = useState<Shop[]>(initialPendingShops);
  const [activeShops, setActiveShops] = useState<Shop[]>(initialActiveShops);
  const [shopsList, setShopsList] = useState<Shop[]>(initialAllShops);
  const [payouts, setPayouts] = useState<PayoutRequest[]>(initialPayouts);
  const [users, setUsers] = useState<AdminUserRecord[]>(initialUsers);

  const [activeTab, setActiveTab] = useState<AdminTab>('shops');

  // Shop monitoring filters & modals
  const [shopSearch, setShopSearch] = useState('');
  const [shopStatusFilter, setShopStatusFilter] = useState<'all' | Shop['status']>('all');
  const [shopProvinceFilter, setShopProvinceFilter] = useState('all');
  const [shopOriginFilter, setShopOriginFilter] = useState<'all' | 'real' | 'seed'>('all');
  const [forceCloseShopId, setForceCloseShopId] = useState<string | null>(null);
  const [forceCloseReason, setForceCloseReason] = useState('');
  const [reactivateShopId, setReactivateShopId] = useState<string | null>(null);
  const [reactivateReason, setReactivateReason] = useState('');
  const [docPreview, setDocPreview] = useState<{
    document: ShopDocument;
    signedUrl: string;
    isPdf: boolean;
    fileName: string;
  } | null>(null);

  // Recipe / Shop rejection state
  const [recipeRejectId, setRecipeRejectId] = useState<number | null>(null);
  const [recipeReason, setRecipeReason] = useState('');
  const [requestRejectId, setRequestRejectId] = useState<number | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [shopRejectId, setShopRejectId] = useState<string | null>(null);
  const [shopReason, setShopReason] = useState('');
  const [suspendShopId, setSuspendShopId] = useState<string | null>(null);
  const [suspendReason, setSuspendReason] = useState('');

  // Orders tab filters
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  // Commission state
  const [defaultRate, setDefaultRate] = useState<number>(initialDefaultRate);
  const [shopRates, setShopRates] = useState<Record<string, number>>(() =>
    Object.fromEntries(initialActiveShops.map((s) => [s.id, Number(s.commission_rate ?? 5)])),
  );

  // Audit log filters
  const [auditEntityFilter, setAuditEntityFilter] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditActorFilter, setAuditActorFilter] = useState('');

  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);

  const provinces = useMemo(
    () => Array.from(new Set(shopsList.map((s) => s.province).filter(Boolean))).sort(),
    [shopsList],
  );

  const filteredShops = useMemo(() => {
    const q = shopSearch.trim().toLowerCase();
    return shopsList.filter((s) => {
      if (shopStatusFilter !== 'all' && s.status !== shopStatusFilter) return false;
      if (shopProvinceFilter !== 'all' && s.province !== shopProvinceFilter) return false;
      if (shopOriginFilter === 'seed' && !s.is_seed) return false;
      if (shopOriginFilter === 'real' && s.is_seed) return false;
      if (q) {
        const match =
          s.name.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q) ||
          s.province.toLowerCase().includes(q) ||
          s.slug.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [shopsList, shopSearch, shopStatusFilter, shopProvinceFilter, shopOriginFilter]);

  const filteredOrders = useMemo(() => {
    if (orderStatusFilter === 'all') return allOrders;
    return allOrders.filter((o) => o.payment_status === orderStatusFilter);
  }, [allOrders, orderStatusFilter]);

  const filteredLogs = useMemo(() => {
    return auditLogs.filter((log) => {
      if (auditEntityFilter && !log.entity.toLowerCase().includes(auditEntityFilter.toLowerCase())) {
        return false;
      }
      if (auditActionFilter && !log.action.toLowerCase().includes(auditActionFilter.toLowerCase())) {
        return false;
      }
      if (auditActorFilter && !(log.actor_id || '').toLowerCase().includes(auditActorFilter.toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [auditLogs, auditEntityFilter, auditActionFilter, auditActorFilter]);

  const clearFeedback = () => {
    setActionError('');
    setActionSuccess('');
  };

  const handleApproveRecipe = async (id: number) => {
    if (pendingActionId) return;
    setPendingActionId(`recipe-approve-${id}`);
    clearFeedback();
    const res = await approveRecipe(id);
    if (res.error) setActionError(res.error);
    else {
      setRecipes((prev) => prev.filter((r) => r.id !== id));
      setActionSuccess('Resep disetujui.');
    }
    setPendingActionId(null);
  };

  const handleRejectRecipeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipeRejectId || !recipeReason.trim() || pendingActionId) return;
    setPendingActionId(`recipe-reject-${recipeRejectId}`);
    clearFeedback();
    const res = await rejectRecipe(recipeRejectId, recipeReason);
    if (res.error) setActionError(res.error);
    else {
      setRecipes((prev) => prev.filter((r) => r.id !== recipeRejectId));
      setRecipeRejectId(null);
      setRecipeReason('');
      setActionSuccess('Resep ditolak.');
    }
    setPendingActionId(null);
  };

  const handleApproveRequest = async (id: number) => {
    if (pendingActionId) return;
    setPendingActionId(`request-approve-${id}`);
    clearFeedback();
    const res = await approveChangeRequest(id);
    if (res.error) setActionError(res.error);
    else {
      setRequests((prev) => prev.filter((r) => r.id !== id));
      setActionSuccess('Usulan perubahan disetujui.');
    }
    setPendingActionId(null);
  };

  const handleRejectRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestRejectId || !requestReason.trim() || pendingActionId) return;
    setPendingActionId(`request-reject-${requestRejectId}`);
    clearFeedback();
    const res = await rejectChangeRequest(requestRejectId, requestReason);
    if (res.error) setActionError(res.error);
    else {
      setRequests((prev) => prev.filter((r) => r.id !== requestRejectId));
      setRequestRejectId(null);
      setRequestReason('');
      setActionSuccess('Usulan perubahan ditolak.');
    }
    setPendingActionId(null);
  };

  const handleApproveShop = async (shop: Shop) => {
    if (pendingActionId) return;
    setPendingActionId(`shop-approve-${shop.id}`);
    clearFeedback();
    const res = await approveShop(shop.id);
    if (res.error) setActionError(res.error);
    else {
      setPendingShops((prev) => prev.filter((s) => s.id !== shop.id));
      setActiveShops((prev) => [{ ...shop, status: 'approved' }, ...prev]);
      setShopsList((prev) =>
        prev.map((s) => (s.id === shop.id ? { ...s, status: 'approved', rejection_reason: null } : s)),
      );
      setShopRates((prev) => ({ ...prev, [shop.id]: Number(shop.commission_rate ?? 5) }));
      setActionSuccess(`Toko "${shop.name}" disetujui.`);
    }
    setPendingActionId(null);
  };

  const handleRejectShopSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopRejectId || !shopReason.trim() || pendingActionId) return;
    setPendingActionId(`shop-reject-${shopRejectId}`);
    clearFeedback();
    const res = await rejectShop(shopRejectId, shopReason);
    if (res.error) setActionError(res.error);
    else {
      setPendingShops((prev) => prev.filter((s) => s.id !== shopRejectId));
      setShopsList((prev) =>
        prev.map((s) =>
          s.id === shopRejectId ? { ...s, status: 'rejected', rejection_reason: shopReason } : s,
        ),
      );
      setShopRejectId(null);
      setShopReason('');
      setActionSuccess('Pengajuan toko ditolak.');
    }
    setPendingActionId(null);
  };

  const handleSuspendShopSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suspendShopId || !suspendReason.trim() || pendingActionId) return;
    setPendingActionId(`shop-suspend-${suspendShopId}`);
    clearFeedback();
    const res = await suspendShop(suspendShopId, suspendReason);
    if (res.error) setActionError(res.error);
    else {
      setActiveShops((prev) =>
        prev.map((s) =>
          s.id === suspendShopId ? { ...s, status: 'suspended', suspension_reason: suspendReason } : s,
        ),
      );
      setShopsList((prev) =>
        prev.map((s) =>
          s.id === suspendShopId ? { ...s, status: 'suspended', suspension_reason: suspendReason } : s,
        ),
      );
      setSuspendShopId(null);
      setSuspendReason('');
      setActionSuccess('Toko berhasil ditangguhkan.');
    }
    setPendingActionId(null);
  };

  const handleReactivateShopSubmit = async (e: React.FormEvent, shop: Shop) => {
    e.preventDefault();
    if (pendingActionId || !reactivateReason.trim()) return;
    setPendingActionId(`shop-reactivate-${shop.id}`);
    clearFeedback();
    const res = await reactivateShop(shop.id, reactivateReason);
    if (res.error) setActionError(res.error);
    else {
      setActiveShops((prev) =>
        prev.map((s) =>
          s.id === shop.id ? { ...s, status: 'approved', suspension_reason: null } : s,
        ),
      );
      setShopsList((prev) =>
        prev.map((s) =>
          s.id === shop.id ? { ...s, status: 'approved', suspension_reason: null } : s,
        ),
      );
      setReactivateShopId(null);
      setReactivateReason('');
      setActionSuccess(`Toko "${shop.name}" diaktifkan kembali.`);
    }
    setPendingActionId(null);
  };

  const handleForceCloseShopSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forceCloseShopId || !forceCloseReason.trim() || pendingActionId) return;
    setPendingActionId(`shop-force-close-${forceCloseShopId}`);
    clearFeedback();
    const res = await forceCloseShopAction(forceCloseShopId, forceCloseReason);
    if (res.error) setActionError(res.error);
    else {
      setActiveShops((prev) => prev.filter((s) => s.id !== forceCloseShopId));
      setShopsList((prev) =>
        prev.map((s) =>
          s.id === forceCloseShopId ? { ...s, status: 'closed', closed_reason: forceCloseReason } : s,
        ),
      );
      setForceCloseShopId(null);
      setForceCloseReason('');
      setActionSuccess('Toko berhasil ditutup paksa dan produk dinonaktifkan.');
    }
    setPendingActionId(null);
  };

  const handleOpenDoc = async (doc: ShopDocument) => {
    clearFeedback();
    setPendingActionId(`doc-${doc.id}`);
    const res = await getShopDocumentSignedUrl(doc.file_url);
    setPendingActionId(null);
    if (res.error || !res.url) {
      setActionError(res.error || 'Gagal membuka dokumen');
      return;
    }
    setDocPreview({
      document: doc,
      signedUrl: res.url,
      isPdf: Boolean(res.isPdf),
      fileName: res.fileName || doc.file_url,
    });
  };

  const handleDocStatusUpdated = (docId: string, status: 'approved' | 'rejected') => {
    const patchDocs = (list: Shop[]) =>
      list.map((s) => ({
        ...s,
        shop_documents: (s.shop_documents ?? []).map((d) =>
          d.id === docId ? { ...d, status } : d,
        ),
      }));
    setPendingShops(patchDocs);
    setShopsList(patchDocs);
    setActionSuccess(
      status === 'approved'
        ? 'Dokumen toko ditandai valid.'
        : 'Permintaan unggah ulang dokumen telah dikirim ke pemilik toko.',
    );
  };

  const handlePayoutAction = async (
    id: string,
    action: 'approved' | 'paid' | 'rejected',
    notes?: string,
  ) => {
    if (pendingActionId) return;
    setPendingActionId(`payout-${id}`);
    clearFeedback();
    const res = await processPayoutAction(id, action, notes);
    if (res.error) setActionError(res.error);
    else {
      setPayouts((prev) => prev.map((p) => (p.id === id ? { ...p, status: action } : p)));
      setActionSuccess(`Status payout diperbarui ke "${action}".`);
    }
    setPendingActionId(null);
  };

  const handleSaveDefaultRate = async () => {
    setPendingActionId('comm-default');
    clearFeedback();
    const res = await updateDefaultCommissionAction(Number(defaultRate));
    if (res.error) setActionError(res.error);
    else setActionSuccess(`Tarif komisi default diperbarui menjadi ${defaultRate}%.`);
    setPendingActionId(null);
  };

  const handleSaveShopRate = async (shopId: string) => {
    setPendingActionId(`comm-${shopId}`);
    clearFeedback();
    const rate = Number(shopRates[shopId] ?? 5);
    const res = await updateShopCommissionAction(shopId, rate);
    if (res.error) setActionError(res.error);
    else setActionSuccess('Tarif komisi toko berhasil diperbarui.');
    setPendingActionId(null);
  };

  const handleRoleChange = async (userId: string, role: UserRole) => {
    setPendingActionId(`role-${userId}`);
    clearFeedback();
    const res = await updateUserRoleAction(userId, role);
    if (res.error) setActionError(res.error);
    else {
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role } : u)));
      setActionSuccess(`Role pengguna diperbarui ke "${role}".`);
    }
    setPendingActionId(null);
  };

  const handleToggleSuspendUser = async (userRec: AdminUserRecord) => {
    setPendingActionId(`suspend-${userRec.id}`);
    clearFeedback();
    const nextSuspend = !userRec.is_suspended;
    const res = await toggleUserSuspensionAction(
      userRec.id,
      nextSuspend,
      nextSuspend ? 'Ditangguhkan oleh admin' : undefined,
    );
    if (res.error) setActionError(res.error);
    else {
      setUsers((prev) =>
        prev.map((u) => (u.id === userRec.id ? { ...u, is_suspended: nextSuspend } : u)),
      );
      setActionSuccess(nextSuspend ? 'Akun pengguna ditangguhkan.' : 'Akun pengguna diaktifkan kembali.');
    }
    setPendingActionId(null);
  };

  function RecipeDiff({
    current,
    proposed,
  }: {
    current: Recipe | null | undefined;
    proposed: Record<string, unknown> | null;
  }) {
    if (!current || !proposed) return null;
    const fields = Object.keys(proposed).filter((f) => f !== 'slug');
    const currentRecord = current as unknown as Record<string, unknown>;
    return (
      <div className="overflow-x-auto border border-border rounded-xl mt-3 bg-surface">
        <table className="min-w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-surface-muted border-b border-border">
              <th className="p-3 font-bold text-ink">Field</th>
              <th className="p-3 font-bold text-ink">Data Sekarang (Live)</th>
              <th className="p-3 font-bold text-ink">Usulan Perubahan</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => {
              let oldVal = currentRecord[field];
              let newVal = proposed[field];
              if (Array.isArray(oldVal)) oldVal = oldVal.join(', ');
              if (Array.isArray(newVal)) newVal = newVal.join(', ');
              const isChanged = JSON.stringify(currentRecord[field]) !== JSON.stringify(proposed[field]);

              return (
                <tr key={field} className={`border-b border-border last:border-0 ${isChanged ? 'bg-secondary/5' : ''}`}>
                  <td className="p-3 border-r border-border text-ink font-bold capitalize">{field.replace('_', ' ')}</td>
                  <td className="p-3 border-r border-border text-ink-muted/80 line-through truncate max-w-xs">{String(oldVal ?? '-')}</td>
                  <td className={`p-3 font-medium ${isChanged ? 'text-primary' : 'text-ink-muted'}`}>{String(newVal ?? '-')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'shops', label: `Verifikasi Toko (${pendingShops.length})` },
    { id: 'all-shops', label: `Toko (${shopsList.length})` },
    { id: 'recipes', label: `Moderasi Resep (${recipes.length})` },
    { id: 'requests', label: `Usulan Edit (${requests.length})` },
    { id: 'orders', label: `Pesanan (${allOrders.length})` },
    { id: 'payouts', label: `Payout (${payouts.filter((p) => p.status !== 'paid').length})` },
    { id: 'commission', label: 'Komisi' },
    { id: 'users', label: `Pengguna (${users.length})` },
    { id: 'audit', label: `Audit Log (${auditLogs.length})` },
  ];

  return (
    <div className="w-full max-w-5xl mx-auto py-6 flex flex-col gap-6 font-sans">
      <div className="flex flex-col gap-1.5 pb-4 border-b border-border">
        <h1 className="text-2xl font-semibold text-ink leading-tight font-display">
          Panel Admin Enterprise Enaknyo
        </h1>
        <p className="text-xs text-ink-muted">
          Verifikasi toko, moderasi resep, pemantauan pesanan, persetujuan payout, komisi, manajemen pengguna, dan audit log.
        </p>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>Error: {actionError}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="p-3 rounded-xl bg-primary/10 border border-primary/25 text-primary text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-2 rounded-xl font-bold text-xs transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-primary text-white'
                : 'bg-surface border border-border text-ink-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Verifikasi Toko */}
      {activeTab === 'shops' && (
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <h2 className="text-sm font-bold text-ink uppercase tracking-wider">
              Antrean Verifikasi Toko ({pendingShops.length})
            </h2>
            {pendingShops.length === 0 ? (
              <div className="bg-surface border border-border p-10 rounded-2xl text-center flex flex-col items-center gap-3">
                <Store className="w-10 h-10 text-ink-muted" />
                <h3 className="text-sm font-bold text-ink">Tidak Ada Pengajuan Toko Baru</h3>
                <p className="text-xs text-ink-muted">Semua pengajuan toko mitra sudah ditinjau.</p>
              </div>
            ) : (
              pendingShops.map((shop) => (
                <div key={shop.id} className="bg-surface border border-border rounded-xl p-5 flex flex-col gap-4">
                  <div className="flex justify-between items-start flex-wrap gap-3">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-secondary/15 text-secondary text-[10px] font-bold uppercase">
                          Pending
                        </span>
                        <span className="text-xs font-mono text-ink-muted">/{shop.slug}</span>
                      </div>
                      <h3 className="text-base font-extrabold text-ink">{shop.name}</h3>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-primary" />
                          {shop.city}, {shop.province}
                        </span>
                        <span className="flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-primary" />
                          {shop.phone}
                        </span>
                        <span>Dikirim: {new Date(shop.created_at).toLocaleDateString('id-ID')}</span>
                      </div>
                    </div>

                    {shopRejectId !== shop.id && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/admin/shops/${shop.id}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-border bg-surface hover:border-primary text-xs font-bold text-ink"
                        >
                          <Eye className="w-3.5 h-3.5 text-primary" />
                          <span>Detail</span>
                        </Link>
                        <button
                          onClick={() => handleApproveShop(shop)}
                          disabled={!!pendingActionId}
                          className="px-3.5 py-1.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                        >
                          {pendingActionId === `shop-approve-${shop.id}` && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>Setujui Toko</span>
                        </button>
                        <button
                          onClick={() => setShopRejectId(shop.id)}
                          disabled={!!pendingActionId}
                          className="px-3.5 py-1.5 rounded-xl border border-border hover:border-accent hover:text-accent bg-surface text-xs font-bold text-ink-muted cursor-pointer disabled:opacity-50"
                        >
                          Tolak
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-ink-muted leading-relaxed">{shop.description}</p>
                  <p className="text-xs text-ink">
                    <span className="font-bold">Alamat:</span> {shop.address}
                  </p>

                  {shop.shop_documents && shop.shop_documents.length > 0 && (
                    <div className="p-3 rounded-xl bg-surface-muted border border-border flex flex-col gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                        Dokumen Legalitas ({shop.shop_documents.length})
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {shop.shop_documents.map((doc) => (
                          <button
                            key={doc.id}
                            type="button"
                            disabled={pendingActionId === `doc-${doc.id}`}
                            onClick={() => handleOpenDoc(doc)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-border hover:border-primary text-xs font-semibold text-ink cursor-pointer disabled:opacity-60"
                          >
                            {pendingActionId === `doc-${doc.id}` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-primary" />
                            )}
                            <span className="uppercase">{doc.type}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                doc.status === 'approved'
                                  ? 'bg-primary/15 text-primary'
                                  : doc.status === 'rejected'
                                  ? 'bg-accent/15 text-accent'
                                  : 'bg-secondary/15 text-secondary'
                              }`}
                            >
                              {doc.status}
                            </span>
                            <ExternalLink className="w-3 h-3 text-ink-muted" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {shopRejectId === shop.id && (
                    <form onSubmit={handleRejectShopSubmit} className="border-t border-border pt-4 flex flex-col gap-3">
                      <label className="text-xs font-bold text-accent">Alasan Penolakan Toko (Wajib)</label>
                      <input
                        type="text"
                        required
                        placeholder="Contoh: Dokumen NIB/P-IRT tidak terbaca..."
                        value={shopReason}
                        onChange={(e) => setShopReason(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-border text-xs bg-bg text-ink"
                      />
                      <div className="flex items-center gap-2 self-end">
                        <button type="submit" className="px-3 py-1.5 rounded-xl bg-accent text-white text-xs font-bold cursor-pointer">
                          Kirim Penolakan
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShopRejectId(null);
                            setShopReason('');
                          }}
                          className="px-3 py-1.5 rounded-xl border border-border bg-surface text-xs font-bold text-ink-muted cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ))
            )}
          </div>

          {activeShops.length > 0 && (
            <div className="flex flex-col gap-3">
              <h2 className="text-sm font-bold text-ink uppercase tracking-wider">
                Daftar Toko Aktif / Ditangguhkan ({activeShops.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeShops.map((shop) => (
                  <div key={shop.id} className="bg-surface border border-border rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              shop.status === 'approved' ? 'bg-primary/15 text-primary' : 'bg-accent/15 text-accent'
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
                        <h3 className="text-sm font-bold text-ink mt-1">{shop.name}</h3>
                        <p className="text-xs text-ink-muted">
                          {shop.city}, {shop.province}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/admin/shops/${shop.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:border-primary text-[11px] font-bold text-ink"
                        >
                          <Eye className="w-3.5 h-3.5 text-primary" />
                          <span>Detail</span>
                        </Link>
                        {shop.status === 'approved' && suspendShopId !== shop.id && (
                          <button
                            onClick={() => setSuspendShopId(shop.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:border-accent text-[11px] font-bold text-ink-muted hover:text-accent cursor-pointer"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Tangguhkan</span>
                          </button>
                        )}
                        {shop.status === 'suspended' && reactivateShopId !== shop.id && (
                          <button
                            type="button"
                            disabled={!!pendingActionId}
                            onClick={() => setReactivateShopId(shop.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-primary/40 hover:bg-primary/10 text-[11px] font-bold text-primary cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Aktifkan Kembali</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {reactivateShopId === shop.id && (
                      <form
                        onSubmit={(e) => handleReactivateShopSubmit(e, shop)}
                        className="flex flex-col gap-2 pt-2 border-t border-border"
                      >
                        <input
                          type="text"
                          required
                          minLength={5}
                          placeholder="Alasan aktivasi kembali..."
                          value={reactivateReason}
                          onChange={(e) => setReactivateReason(e.target.value)}
                          className="h-9 px-3 rounded-lg border border-border bg-bg text-xs text-ink"
                        />
                        <div className="flex justify-end gap-2">
                          <button type="submit" className="px-3 py-1 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer">
                            Konfirmasi Aktifkan
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReactivateShopId(null);
                              setReactivateReason('');
                            }}
                            className="px-3 py-1 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </form>
                    )}

                    {suspendShopId === shop.id && (
                      <form onSubmit={handleSuspendShopSubmit} className="flex flex-col gap-2 pt-2 border-t border-border">
                        <input
                          type="text"
                          required
                          placeholder="Alasan penangguhan..."
                          value={suspendReason}
                          onChange={(e) => setSuspendReason(e.target.value)}
                          className="h-9 px-3 rounded-lg border border-border bg-bg text-xs text-ink"
                        />
                        <div className="flex justify-end gap-2">
                          <button type="submit" className="px-3 py-1 rounded-lg bg-accent text-white text-xs font-bold cursor-pointer">
                            Konfirmasi
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSuspendShopId(null);
                              setSuspendReason('');
                            }}
                            className="px-3 py-1 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 1B: Monitoring Semua Toko */}
      {activeTab === 'all-shops' && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-ink uppercase tracking-wider flex items-center gap-2">
              <Store className="w-4 h-4 text-primary" />
              Direktori & Monitoring Toko ({filteredShops.length} / {shopsList.length})
            </h2>
          </div>

          {/* Filter bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-surface border border-border rounded-2xl p-4">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cari nama, kota, slug..."
                value={shopSearch}
                onChange={(e) => setShopSearch(e.target.value)}
                className="w-full h-9 pl-8 pr-3 rounded-xl border border-border bg-bg text-xs text-ink"
              />
            </div>

            <select
              value={shopStatusFilter}
              onChange={(e) => setShopStatusFilter(e.target.value as 'all' | Shop['status'])}
              className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
            >
              <option value="all">Semua Status</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved (Aktif)</option>
              <option value="suspended">Suspended (Ditangguhkan)</option>
              <option value="rejected">Rejected (Ditolak)</option>
              <option value="closed">Closed (Ditutup)</option>
            </select>

            <select
              value={shopProvinceFilter}
              onChange={(e) => setShopProvinceFilter(e.target.value)}
              className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
            >
              <option value="all">Semua Provinsi</option>
              {provinces.map((prov) => (
                <option key={prov} value={prov}>
                  {prov}
                </option>
              ))}
            </select>

            <select
              value={shopOriginFilter}
              onChange={(e) => setShopOriginFilter(e.target.value as 'all' | 'real' | 'seed')}
              className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
            >
              <option value="all">Seed & Toko Asli</option>
              <option value="real">Toko Pendaftar Asli</option>
              <option value="seed">Seed Demo</option>
            </select>
          </div>

          {filteredShops.length === 0 ? (
            <div className="bg-surface border border-border rounded-2xl p-10 text-center text-xs text-ink-muted">
              Tidak ada toko yang cocok dengan filter.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredShops.map((shop) => {
                const kpi = shopKpis[shop.id];
                const isInlineOpen =
                  suspendShopId === shop.id ||
                  reactivateShopId === shop.id ||
                  forceCloseShopId === shop.id;

                return (
                  <div
                    key={shop.id}
                    className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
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
                          <span className="px-2 py-0.5 rounded bg-surface-muted border border-border text-[10px] font-mono text-ink-muted">
                            {shop.is_seed ? 'SEED' : 'REAL'}
                          </span>
                          {shop.status === 'approved' && (!shop.is_open || shop.holiday_mode) && (
                            <span className="px-2 py-0.5 rounded bg-secondary/15 text-secondary text-[10px] font-bold">
                              {shop.holiday_mode ? 'Mode Libur' : 'Tutup Sementara'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <h3 className="text-sm font-bold text-ink">{shop.name}</h3>
                          <span className="text-[11px] font-mono text-ink-muted">/{shop.slug}</span>
                        </div>
                        <p className="text-xs text-ink-muted">
                          {shop.city}, {shop.province} • Komisi: {shop.commission_rate}%
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/admin/shops/${shop.id}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-surface-muted border border-border hover:border-primary text-xs font-bold text-ink"
                        >
                          <Eye className="w-3.5 h-3.5 text-primary" />
                          <span>Detail Toko</span>
                        </Link>
                        {shop.status === 'approved' && !isInlineOpen && (
                          <button
                            type="button"
                            onClick={() => setSuspendShopId(shop.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-accent/40 text-accent text-xs font-bold hover:bg-accent/10 cursor-pointer"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Tangguhkan</span>
                          </button>
                        )}
                        {shop.status === 'suspended' && !isInlineOpen && (
                          <button
                            type="button"
                            onClick={() => setReactivateShopId(shop.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-primary/40 text-primary text-xs font-bold hover:bg-primary/10 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Aktifkan</span>
                          </button>
                        )}
                        {(shop.status === 'approved' || shop.status === 'suspended') && !isInlineOpen && (
                          <button
                            type="button"
                            onClick={() => setForceCloseShopId(shop.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-accent/10 border border-accent/30 text-accent text-xs font-bold hover:bg-accent/20 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Tutup Paksa</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* KPI strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-border/70 text-xs">
                      <div className="p-2 rounded-lg bg-surface-muted/70">
                        <span className="text-[10px] text-ink-muted block">Produk (Aktif)</span>
                        <span className="font-bold text-ink">
                          {kpi?.productsCount ?? 0} ({kpi?.activeProductsCount ?? 0})
                        </span>
                      </div>
                      <div className="p-2 rounded-lg bg-surface-muted/70">
                        <span className="text-[10px] text-ink-muted block">Pesanan</span>
                        <span className="font-bold text-ink">{kpi?.ordersCount ?? 0}</span>
                      </div>
                      <div className="p-2 rounded-lg bg-surface-muted/70">
                        <span className="text-[10px] text-ink-muted block">GMV</span>
                        <span className="font-bold text-primary font-mono">{formatIDR(kpi?.gmv ?? 0)}</span>
                      </div>
                      <div className="p-2 rounded-lg bg-surface-muted/70">
                        <span className="text-[10px] text-ink-muted block">Rating</span>
                        <span className="font-bold text-ink inline-flex items-center gap-1">
                          <Star className="w-3 h-3 text-secondary fill-secondary" />
                          {kpi?.avgRating !== null && kpi?.avgRating !== undefined
                            ? `${kpi.avgRating} (${kpi.reviewsCount})`
                            : '-'}
                        </span>
                      </div>
                      <div className="p-2 rounded-lg bg-surface-muted/70">
                        <span className="text-[10px] text-ink-muted block">Komisi</span>
                        <span className="font-bold text-ink">{shop.commission_rate}%</span>
                      </div>
                      <div className="p-2 rounded-lg bg-surface-muted/70">
                        <span className="text-[10px] text-ink-muted block">Aktivitas Terakhir</span>
                        <span className="font-mono text-[11px] text-ink">
                          {kpi?.lastActivityAt
                            ? new Date(kpi.lastActivityAt).toLocaleDateString('id-ID')
                            : '-'}
                        </span>
                      </div>
                    </div>

                    {suspendShopId === shop.id && (
                      <form onSubmit={handleSuspendShopSubmit} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                        <input
                          type="text"
                          required
                          minLength={5}
                          placeholder="Alasan penangguhan wajib diisi..."
                          value={suspendReason}
                          onChange={(e) => setSuspendReason(e.target.value)}
                          className="flex-1 h-9 px-3 rounded-lg border border-border bg-bg text-xs text-ink"
                        />
                        <div className="flex gap-2">
                          <button type="submit" disabled={!!pendingActionId} className="px-3 h-9 rounded-lg bg-accent text-white text-xs font-bold cursor-pointer">
                            Konfirmasi Tangguhkan
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSuspendShopId(null);
                              setSuspendReason('');
                            }}
                            className="px-3 h-9 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </form>
                    )}

                    {reactivateShopId === shop.id && (
                      <form onSubmit={(e) => handleReactivateShopSubmit(e, shop)} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                        <input
                          type="text"
                          required
                          minLength={5}
                          placeholder="Alasan aktivasi kembali wajib diisi..."
                          value={reactivateReason}
                          onChange={(e) => setReactivateReason(e.target.value)}
                          className="flex-1 h-9 px-3 rounded-lg border border-border bg-bg text-xs text-ink"
                        />
                        <div className="flex gap-2">
                          <button type="submit" disabled={!!pendingActionId} className="px-3 h-9 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer">
                            Konfirmasi Aktifkan
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReactivateShopId(null);
                              setReactivateReason('');
                            }}
                            className="px-3 h-9 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </form>
                    )}

                    {forceCloseShopId === shop.id && (
                      <form onSubmit={handleForceCloseShopSubmit} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                        <input
                          type="text"
                          required
                          minLength={5}
                          placeholder="Alasan Tutup Paksa wajib diisi..."
                          value={forceCloseReason}
                          onChange={(e) => setForceCloseReason(e.target.value)}
                          className="flex-1 h-9 px-3 rounded-lg border border-border bg-bg text-xs text-ink"
                        />
                        <div className="flex gap-2">
                          <button type="submit" disabled={!!pendingActionId} className="px-3 h-9 rounded-lg bg-accent text-white text-xs font-bold cursor-pointer">
                            Konfirmasi Tutup Paksa
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setForceCloseShopId(null);
                              setForceCloseReason('');
                            }}
                            className="px-3 h-9 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Moderasi Resep */}
      {activeTab === 'recipes' && (
        <div className="flex flex-col gap-6">
          {recipes.length === 0 ? (
            <div className="bg-surface border border-border p-10 rounded-2xl text-center flex flex-col items-center gap-4">
              <ChefHat className="w-12 h-12 text-ink-muted" />
              <h3 className="text-sm font-bold text-ink">Tidak Ada Antrean Resep Baru</h3>
              <p className="text-xs text-ink-muted">Semua resep baru yang dikirimkan pengguna sudah selesai ditinjau.</p>
            </div>
          ) : (
            recipes.map((recipe) => (
              <div key={recipe.id} className="bg-surface border border-border rounded-xl p-5 flex flex-col gap-4">
                <div className="flex justify-between items-start flex-wrap gap-2">
                  <div className="flex flex-col gap-1">
                    <span className="px-2 py-0.5 rounded bg-surface-muted text-secondary text-[9px] font-bold uppercase border border-border self-start">
                      Khas {recipe.region || 'Nusantara'}
                    </span>
                    <h3 className="text-base font-extrabold text-ink mt-1">{recipe.title}</h3>
                    <p className="text-xs text-ink-muted">
                      Penulis: <span className="font-semibold">{recipe.author_name || 'Anonim'}</span> | Dikirim pada:{' '}
                      {recipe.created_at ? new Date(recipe.created_at).toLocaleDateString('id-ID') : '-'}
                    </p>
                  </div>

                  {recipeRejectId !== recipe.id && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleApproveRecipe(Number(recipe.id))}
                        disabled={!!pendingActionId}
                        className="px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Setujui
                      </button>
                      <button
                        onClick={() => setRecipeRejectId(Number(recipe.id))}
                        disabled={!!pendingActionId}
                        className="px-3 py-1.5 rounded-xl border border-border hover:border-accent hover:text-accent bg-surface text-xs font-bold text-ink-muted cursor-pointer disabled:opacity-50"
                      >
                        Tolak
                      </button>
                    </div>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-ink-muted">{recipe.description}</p>

                <div className="p-3 bg-surface-muted rounded-xl border border-border flex flex-col gap-2.5">
                  <span className="text-[10px] font-bold text-ink-muted uppercase tracking-wider flex items-center gap-1">
                    <BookOpen className="w-3.5 h-3.5 text-secondary" /> Detail Resep
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-b border-border pb-2.5">
                    <div>
                      <span className="text-[9px] text-ink-muted uppercase block">Prep Time</span>
                      <span className="font-bold flex items-center gap-1 font-mono mt-0.5">
                        <Clock className="w-3 h-3 text-secondary" />
                        {recipe.prep_time} mnt
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] text-ink-muted uppercase block">Cook Time</span>
                      <span className="font-bold flex items-center gap-1 font-mono mt-0.5">
                        <Clock className="w-3 h-3 text-secondary" />
                        {recipe.cook_time} mnt
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] text-ink-muted uppercase block">Porsi</span>
                      <span className="font-bold flex items-center gap-1 font-mono mt-0.5">
                        <User className="w-3 h-3 text-secondary" />
                        {recipe.servings} porsi
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] text-ink-muted uppercase block">Kesulitan</span>
                      <span className="font-bold flex items-center gap-1 capitalize font-mono mt-0.5">
                        <BarChart className="w-3 h-3 text-secondary" />
                        {recipe.difficulty}
                      </span>
                    </div>
                  </div>
                </div>

                {recipeRejectId === recipe.id && (
                  <form onSubmit={handleRejectRecipeSubmit} className="border-t border-border pt-4 mt-1 flex flex-col gap-3">
                    <label className="text-xs font-bold text-accent">Alasan Penolakan (Wajib)</label>
                    <input
                      type="text"
                      required
                      value={recipeReason}
                      onChange={(e) => setRecipeReason(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-border text-xs bg-bg text-ink"
                    />
                    <div className="flex items-center gap-2 self-end">
                      <button type="submit" className="px-3 py-1.5 rounded-xl bg-accent text-white text-xs font-bold cursor-pointer">
                        Kirim Penolakan
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRecipeRejectId(null);
                          setRecipeReason('');
                        }}
                        className="px-3 py-1.5 rounded-xl border border-border bg-surface text-xs font-bold text-ink-muted cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: Usulan Perubahan */}
      {activeTab === 'requests' && (
        <div className="flex flex-col gap-6">
          {requests.length === 0 ? (
            <div className="bg-surface border border-border p-10 rounded-2xl text-center flex flex-col items-center gap-4">
              <ChefHat className="w-12 h-12 text-ink-muted" />
              <h3 className="text-sm font-bold text-ink">Tidak Ada Usulan Perubahan Pending</h3>
            </div>
          ) : (
            requests.map((req) => (
              <div key={req.id} className="bg-surface border border-border rounded-xl p-5 flex flex-col gap-4">
                <div className="flex justify-between items-start flex-wrap gap-2">
                  <div>
                    <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase border bg-secondary/10 text-secondary border-secondary/20">
                      Usulan {req.type === 'edit' ? 'Edit' : 'Hapus'}
                    </span>
                    <p className="text-xs text-ink-muted mt-1">
                      Resep: <strong className="text-ink">&quot;{req.recipes_db?.title}&quot;</strong>
                    </p>
                  </div>
                  {requestRejectId !== req.id && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleApproveRequest(req.id)}
                        className="px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
                      >
                        Setujui
                      </button>
                      <button
                        onClick={() => setRequestRejectId(req.id)}
                        className="px-3 py-1.5 rounded-xl border border-border text-xs font-bold text-ink-muted cursor-pointer"
                      >
                        Tolak
                      </button>
                    </div>
                  )}
                </div>
                {req.type === 'edit' && <RecipeDiff current={req.recipes_db} proposed={req.proposed_data} />}
                {requestRejectId === req.id && (
                  <form onSubmit={handleRejectRequestSubmit} className="flex flex-col gap-2 pt-2 border-t border-border">
                    <input
                      type="text"
                      required
                      placeholder="Alasan penolakan..."
                      value={requestReason}
                      onChange={(e) => setRequestReason(e.target.value)}
                      className="h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
                    />
                    <div className="flex justify-end gap-2">
                      <button type="submit" className="px-3 py-1 rounded-xl bg-accent text-white text-xs font-bold cursor-pointer">
                        Kirim Penolakan
                      </button>
                      <button
                        type="button"
                        onClick={() => setRequestRejectId(null)}
                        className="px-3 py-1 rounded-xl border border-border text-xs text-ink-muted cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 4: Pesanan Platform */}
      {activeTab === 'orders' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-ink uppercase tracking-wider flex items-center gap-2">
              <Package className="w-4 h-4 text-primary" />
              Semua Pesanan Platform ({filteredOrders.length})
            </h2>
            <select
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value)}
              className="h-9 px-3 rounded-xl border border-border bg-surface text-xs text-ink"
            >
              <option value="all">Semua Status Pembayaran</option>
              <option value="unpaid">Unpaid</option>
              <option value="paid">Paid</option>
              <option value="failed">Failed</option>
              <option value="expired">Expired</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="bg-surface border border-border rounded-2xl p-10 text-center text-xs text-ink-muted">
              Belum ada pesanan dengan filter ini.
            </div>
          ) : (
            filteredOrders.map((ord) => {
              const isOpen = expandedOrderId === ord.id;
              return (
                <div key={ord.id} className="bg-surface border border-border rounded-xl p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-extrabold text-ink">{ord.order_number}</span>
                        <span className="px-2 py-0.5 rounded bg-primary/15 text-primary text-[10px] font-bold uppercase">
                          {ord.payment_status}
                        </span>
                        <span className="text-[11px] text-ink-muted uppercase">{ord.payment_method}</span>
                      </div>
                      <p className="text-xs text-ink-muted mt-0.5">
                        {ord.address_snapshot?.recipient_name} • {ord.address_snapshot?.city},{' '}
                        {ord.address_snapshot?.province}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-extrabold text-primary">
                        {formatIDR(Number(ord.grand_total))}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedOrderId(isOpen ? null : ord.id)}
                        className="px-3 py-1 rounded-lg border border-border text-xs font-bold text-ink hover:border-primary cursor-pointer"
                      >
                        {isOpen ? 'Tutup' : 'Detail'}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="pt-3 border-t border-border flex flex-col gap-2">
                      {(ord.shop_orders || []).map((so) => (
                        <div key={so.id} className="p-3 rounded-xl bg-surface-muted border border-border text-xs flex flex-col gap-1">
                          <div className="flex justify-between font-bold text-ink">
                            <span>{so.shops?.name}</span>
                            <span className="uppercase text-primary">{so.status}</span>
                          </div>
                          {(so.order_items || []).map((item) => (
                            <div key={item.id} className="text-ink-muted">
                              • {item.title_snapshot} ({item.serving_size} porsi) × {item.quantity}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 5: Payout */}
      {activeTab === 'payouts' && (
        <div className="flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink uppercase tracking-wider flex items-center gap-2">
            <Wallet className="w-4 h-4 text-primary" />
            Permintaan Pencairan Dana Toko ({payouts.length})
          </h2>

          {payouts.length === 0 ? (
            <div className="bg-surface border border-border rounded-2xl p-10 text-center text-xs text-ink-muted">
              Belum ada pengajuan pencairan dana.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {payouts.map((p) => (
                <div key={p.id} className="bg-surface border border-border rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-ink">{p.shops?.name || p.shop_id}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          p.status === 'paid'
                            ? 'bg-primary/15 text-primary'
                            : p.status === 'rejected'
                            ? 'bg-accent/15 text-accent'
                            : 'bg-secondary/15 text-secondary'
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {p.bank_name} • {p.account_number} a.n. {p.account_holder}
                    </p>
                    <span className="text-xs font-mono font-extrabold text-primary">
                      {formatIDR(Number(p.amount))}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {p.status === 'requested' && (
                      <button
                        type="button"
                        disabled={!!pendingActionId}
                        onClick={() => handlePayoutAction(p.id, 'approved')}
                        className="px-3 py-1.5 rounded-xl border border-primary text-primary text-xs font-bold hover:bg-primary/10 cursor-pointer"
                      >
                        Setujui
                      </button>
                    )}
                    {(p.status === 'requested' || p.status === 'approved') && (
                      <>
                        <button
                          type="button"
                          disabled={!!pendingActionId}
                          onClick={() => handlePayoutAction(p.id, 'paid')}
                          className="px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
                        >
                          Tandai Dibayar
                        </button>
                        <button
                          type="button"
                          disabled={!!pendingActionId}
                          onClick={() => handlePayoutAction(p.id, 'rejected', 'Ditolak oleh admin')}
                          className="px-3 py-1.5 rounded-xl border border-border text-accent text-xs font-bold cursor-pointer"
                        >
                          Tolak
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: Komisi */}
      {activeTab === 'commission' && (
        <div className="flex flex-col gap-6">
          <div className="bg-surface border border-border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Percent className="w-4 h-4 text-primary" />
                Tarif Komisi Default Platform (%)
              </h2>
              <p className="text-xs text-ink-muted">
                Diterapkan sebagai standar awal saat toko baru mendaftar.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={defaultRate}
                onChange={(e) => setDefaultRate(Number(e.target.value))}
                className="w-24 h-10 px-3 rounded-xl border border-border bg-bg text-sm font-mono text-ink"
              />
              <button
                type="button"
                disabled={pendingActionId === 'comm-default'}
                onClick={handleSaveDefaultRate}
                className="px-4 h-10 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
              >
                Simpan Default
              </button>
            </div>
          </div>

          <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
            <h3 className="text-sm font-bold text-ink">Komisi per Toko ({activeShops.length})</h3>
            <div className="flex flex-col gap-2">
              {activeShops.map((shop) => (
                <div
                  key={shop.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-surface-muted border border-border text-xs"
                >
                  <div>
                    <span className="font-bold text-ink">{shop.name}</span>
                    <span className="text-ink-muted ml-2">({shop.city})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={0.5}
                      value={shopRates[shop.id] ?? Number(shop.commission_rate ?? 5)}
                      onChange={(e) =>
                        setShopRates((prev) => ({ ...prev, [shop.id]: Number(e.target.value) }))
                      }
                      className="w-20 h-8 px-2 rounded-lg border border-border bg-surface font-mono text-ink"
                    />
                    <span className="text-ink-muted">%</span>
                    <button
                      type="button"
                      disabled={pendingActionId === `comm-${shop.id}`}
                      onClick={() => handleSaveShopRate(shop.id)}
                      className="px-3 h-8 rounded-lg bg-primary text-white font-bold cursor-pointer"
                    >
                      Simpan
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: Pengguna */}
      {activeTab === 'users' && (
        <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-ink flex items-center gap-2">
            <Users className="w-4 h-4 text-primary" />
            Manajemen Pengguna ({users.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs text-left">
              <thead>
                <tr className="border-b border-border text-ink-muted">
                  <th className="py-2">Pengguna</th>
                  <th className="py-2">Role</th>
                  <th className="py-2">Status</th>
                  <th className="py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-border last:border-0">
                    <td className="py-2.5">
                      <span className="font-bold text-ink block">{u.display_name || 'Tanpa Nama'}</span>
                      <span className="text-[11px] font-mono text-ink-muted">{u.email || u.id}</span>
                    </td>
                    <td className="py-2.5">
                      <select
                        value={u.role}
                        disabled={pendingActionId === `role-${u.id}`}
                        onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                        className="h-8 px-2 rounded-lg border border-border bg-bg text-xs text-ink"
                      >
                        <option value="customer">customer</option>
                        <option value="shop_owner">shop_owner</option>
                        <option value="admin">admin</option>
                      </select>
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          u.is_suspended ? 'bg-accent/15 text-accent' : 'bg-primary/15 text-primary'
                        }`}
                      >
                        {u.is_suspended ? 'Suspended' : 'Aktif'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        disabled={pendingActionId === `suspend-${u.id}`}
                        onClick={() => handleToggleSuspendUser(u)}
                        className="px-3 py-1 rounded-lg border border-border hover:border-accent text-xs font-bold text-ink-muted hover:text-accent cursor-pointer"
                      >
                        {u.is_suspended ? 'Aktifkan' : 'Tangguhkan'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 8: Audit Log */}
      {activeTab === 'audit' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <ScrollText className="w-4 h-4 text-primary" />
              Audit Log Sistem ({filteredLogs.length})
            </h2>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Filter entity (shops, orders...)"
                value={auditEntityFilter}
                onChange={(e) => setAuditEntityFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs text-ink"
              />
              <input
                type="text"
                placeholder="Filter action..."
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs text-ink"
              />
              <input
                type="text"
                placeholder="Filter actor UUID..."
                value={auditActorFilter}
                onChange={(e) => setAuditActorFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs font-mono text-ink"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {filteredLogs.map((log) => (
              <div key={log.id} className="bg-surface border border-border rounded-xl p-3.5 text-xs flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-mono font-bold">
                      {log.action}
                    </span>
                    <span className="font-mono text-ink-muted">
                      {log.entity}#{log.entity_id.slice(0, 12)}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-ink-muted">
                    {new Date(log.created_at).toLocaleString('id-ID')} • Actor: {log.actor_id?.slice(0, 8) || 'system'}
                  </span>
                </div>
                {(log.before_data || log.after_data) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] font-mono bg-surface-muted p-2 rounded-lg overflow-x-auto">
                    <div>
                      <span className="text-ink-muted font-bold block">BEFORE:</span>
                      <pre className="whitespace-pre-wrap break-all">{JSON.stringify(log.before_data)}</pre>
                    </div>
                    <div>
                      <span className="text-ink-muted font-bold block">AFTER:</span>
                      <pre className="whitespace-pre-wrap break-all">{JSON.stringify(log.after_data)}</pre>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {docPreview && (
        <ShopDocumentViewerModal
          document={docPreview.document}
          signedUrl={docPreview.signedUrl}
          isPdf={docPreview.isPdf}
          fileName={docPreview.fileName}
          onClose={() => setDocPreview(null)}
          onStatusUpdated={handleDocStatusUpdated}
        />
      )}
    </div>
  );
}
