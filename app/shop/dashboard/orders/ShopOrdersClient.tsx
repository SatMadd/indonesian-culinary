'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  simulateCourierStepAction,
  triggerDemoAutoCompleteAction,
  updateShopOrderStatusAction,
} from './actions';
import { formatIDR } from '@/lib/format';
import { COURIER_OPTIONS, type CourierCode } from '@/lib/constants/indonesia';
import { firstRelation } from '@/lib/data/relations';
import { canShipOrder, canShowCourierStepAction, COURIER_SIMULATION_STAGES } from '@/lib/state-machines';
import {
  AlertCircle,
  CheckCircle2,
  Truck,
  PackageCheck,
  Loader2,
  FastForward,
  Sparkles,
} from 'lucide-react';

export interface ShopOrderRecord {
  id: string;
  order_id: string;
  status: string;
  subtotal: number;
  shipping_cost: number;
  commission_amount: number;
  courier: string;
  tracking_number: string | null;
  cancellation_reason?: string | null;
  created_at: string;
  orders: {
    order_number: string;
    payment_status: string;
    address_snapshot: {
      recipient_name: string;
      city: string;
      province: string;
      phone: string;
    };
  } | Array<{
    order_number: string;
    payment_status: string;
    address_snapshot: {
      recipient_name: string;
      city: string;
      province: string;
      phone: string;
    };
  }> | null;
  order_items: Array<{
    id: string;
    title_snapshot: string;
    serving_size: number;
    quantity: number;
    line_total: number;
  }>;
  shipments?: {
    id: string;
    status: string;
    tracking_number: string | null;
    shipment_events: Array<{ status: string; description: string; occurred_at: string }>;
  } | Array<{
    id: string;
    status: string;
    tracking_number: string | null;
    shipment_events: Array<{ status: string; description: string; occurred_at: string }>;
  }> | null;
}

const STATUS_TABS = [
  { key: 'all', label: 'Semua' },
  { key: 'paid', label: 'Perlu Diterima' },
  { key: 'confirmed', label: 'Dikonfirmasi' },
  { key: 'packed', label: 'Dikemas' },
  { key: 'shipped', label: 'Dikirim' },
  { key: 'delivered', label: 'Tiba' },
  { key: 'completed', label: 'Selesai' },
  { key: 'cancelled_group', label: 'Dibatalkan / Refund' },
] as const;

export default function ShopOrdersClient({ initialOrders }: { initialOrders: ShopOrderRecord[] }) {
  const router = useRouter();
  const [orders, setOrders] = useState<ShopOrderRecord[]>(initialOrders);
  const [activeTab, setActiveTab] = useState<string>('all');
  const [trackingInputs, setTrackingInputs] = useState<Record<string, string>>({});
  const [courierInputs, setCourierInputs] = useState<Record<string, CourierCode>>({});
  const [rejectOpenId, setRejectOpenId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [autoCompleting, setAutoCompleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const filteredOrders = useMemo(() => {
    if (activeTab === 'all') return orders;
    if (activeTab === 'cancelled_group') {
      return orders.filter((o) => o.status === 'cancelled' || o.status === 'refunded');
    }
    return orders.filter((o) => o.status === activeTab);
  }, [orders, activeTab]);

  const handleTransition = async (
    so: ShopOrderRecord,
    nextStatus: 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'cancelled',
    reason?: string,
  ) => {
    setBusyId(so.id);
    setErrorMsg('');
    setSuccessMsg('');
    const trackingNumber = trackingInputs[so.id] || '';
    const courier = (courierInputs[so.id] || so.courier) as CourierCode;

    const res = await updateShopOrderStatusAction({
      shopOrderId: so.id,
      nextStatus,
      trackingNumber: nextStatus === 'shipped' ? trackingNumber : undefined,
      courier: nextStatus === 'shipped' ? courier : undefined,
      reason,
    });

    setBusyId(null);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      const updatedStatus = res.finalStatus || nextStatus;
      setOrders((prev) =>
        prev.map((o) =>
          o.id === so.id
            ? {
                ...o,
                status: updatedStatus,
                courier: nextStatus === 'shipped' ? courier : o.courier,
                tracking_number: nextStatus === 'shipped' ? trackingNumber : o.tracking_number,
                cancellation_reason: reason || o.cancellation_reason,
              }
            : o,
        ),
      );
      setRejectOpenId(null);
      setRejectReason('');
      setSuccessMsg(
        updatedStatus === 'refunded'
          ? 'Pesanan dibatalkan, stok dikembalikan, dan refund simulasi dicatat.'
          : `Status pesanan diperbarui ke "${updatedStatus}".`,
      );
      router.refresh();
    }
  };

  const handleSimulateCourier = async (so: ShopOrderRecord) => {
    setBusyId(so.id);
    setErrorMsg('');
    setSuccessMsg('');
    const res = await simulateCourierStepAction(so.id);
    setBusyId(null);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setSuccessMsg(`Simulasi Kurir: ${res.label}`);
      router.refresh();
      if (res.delivered) {
        setOrders((prev) =>
          prev.map((o) => (o.id === so.id ? { ...o, status: 'delivered' } : o)),
        );
      }
    }
  };

  const handleDemoAutoComplete = async () => {
    setAutoCompleting(true);
    setErrorMsg('');
    setSuccessMsg('');
    const res = await triggerDemoAutoCompleteAction();
    setAutoCompleting(false);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setSuccessMsg(`${res.count} pesanan berstatus delivered diselesaikan otomatis & masuk saldo pendapatan.`);
      router.refresh();
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Kelola Pesanan Masuk ({orders.length})</h2>
          <p className="text-xs text-ink-muted">
            Terima atau tolak pesanan (refund & restore stok otomatis), kemas, kirim dengan resi, dan simulasikan pelacakan kurir.
          </p>
        </div>

        <button
          type="button"
          disabled={autoCompleting}
          onClick={handleDemoAutoComplete}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-secondary/40 bg-secondary/10 text-secondary text-xs font-bold hover:bg-secondary/20 cursor-pointer disabled:opacity-50"
          title="Demo: Auto-complete pesanan berstatus delivered & catat settlement"
        >
          {autoCompleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>Demo: Auto-Selesai Pesanan Delivered</span>
        </button>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {STATUS_TABS.map((t) => {
          const count =
            t.key === 'all'
              ? orders.length
              : t.key === 'cancelled_group'
              ? orders.filter((o) => o.status === 'cancelled' || o.status === 'refunded').length
              : orders.filter((o) => o.status === t.key).length;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                activeTab === t.key
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface border-border text-ink-muted hover:text-ink'
              }`}
            >
              {t.label} ({count})
            </button>
          );
        })}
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

      {filteredOrders.length === 0 ? (
        <div className="bg-surface border border-border rounded-2xl p-10 text-center text-xs text-ink-muted">
          Tidak ada pesanan pada tab status ini.
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {filteredOrders.map((so) => {
            const netEarnings = Number(so.subtotal) - Number(so.commission_amount || 0);
            const shipment = firstRelation(so.shipments);
            const order = firstRelation(so.orders);
            if (!order) return null;
            const events = shipment?.shipment_events || [];
            const eventKeys = new Set(events.map((e) => e.status));
            const nextSimStage = COURIER_SIMULATION_STAGES.find((s) => !eventKeys.has(s.key));

            return (
              <div key={so.id} className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-extrabold text-ink">
                        {order.order_number}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-primary/15 text-primary text-[10px] font-bold uppercase">
                        {so.status}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-surface-muted border border-border text-[10px] font-bold uppercase text-ink-muted">
                        Bayar: {order.payment_status}
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted mt-1">
                      Penerima: {order.address_snapshot.recipient_name} • {order.address_snapshot.city},{' '}
                      {order.address_snapshot.province}
                    </p>
                  </div>
                  <div className="text-right text-xs">
                    <span className="text-ink-muted block">Pendapatan Bersih</span>
                    <span className="font-mono font-extrabold text-primary">{formatIDR(netEarnings)}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  {so.order_items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-surface-muted border border-border text-xs"
                    >
                      <span>
                        <strong className="text-ink">{item.title_snapshot}</strong> ({item.serving_size} porsi) ×{' '}
                        {item.quantity}
                      </span>
                      <span className="font-mono font-bold text-ink">{formatIDR(Number(item.line_total))}</span>
                    </div>
                  ))}
                </div>

                {so.cancellation_reason && (
                  <p className="text-xs text-accent font-semibold">
                    Alasan Pembatalan: {so.cancellation_reason}
                  </p>
                )}

                {!shipment && ['paid', 'confirmed', 'packed', 'shipped'].includes(so.status) && (
                  <p className="text-xs font-semibold text-accent">
                    Data pengiriman belum tersedia. Hubungi admin sebelum memproses pesanan ini.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
                  <span className="text-xs text-ink-muted uppercase font-semibold">
                    Kurir: {so.courier}
                    {so.tracking_number ? ` • Resi: ${so.tracking_number}` : ''}
                  </span>

                  <div className="flex flex-wrap items-center gap-2">
                    {so.status === 'paid' && shipment && rejectOpenId !== so.id && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === so.id}
                          onClick={() => handleTransition(so, 'confirmed')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
                        >
                          {busyId === so.id && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>Terima Pesanan</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === so.id}
                          onClick={() => setRejectOpenId(so.id)}
                          className="px-3 py-1.5 rounded-xl border border-border hover:border-accent text-xs font-bold text-accent cursor-pointer"
                        >
                          Tolak / Batalkan
                        </button>
                      </>
                    )}

                    {so.status === 'confirmed' && shipment && rejectOpenId !== so.id && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === so.id}
                          onClick={() => handleTransition(so, 'packed')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          <span>Tandai Dikemas</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === so.id}
                          onClick={() => setRejectOpenId(so.id)}
                          className="px-3 py-1.5 rounded-xl border border-border hover:border-accent text-xs font-bold text-accent cursor-pointer"
                        >
                          Batalkan
                        </button>
                      </>
                    )}

                    {so.status === 'packed' && shipment && rejectOpenId !== so.id && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={courierInputs[so.id] || so.courier}
                          onChange={(e) =>
                            setCourierInputs((prev) => ({
                              ...prev,
                              [so.id]: e.target.value as CourierCode,
                            }))
                          }
                          className="h-9 px-2.5 rounded-xl border border-border bg-bg text-xs text-ink"
                        >
                          {COURIER_OPTIONS.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          placeholder="Masukkan No. Resi"
                          value={trackingInputs[so.id] || ''}
                          onChange={(e) =>
                            setTrackingInputs((prev) => ({ ...prev, [so.id]: e.target.value }))
                          }
                          className="h-9 px-3 rounded-xl border border-border bg-bg text-xs font-mono text-ink"
                        />
                        <button
                          type="button"
                          disabled={busyId === so.id || !canShipOrder(so.status, trackingInputs[so.id] || '')}
                          onClick={() => handleTransition(so, 'shipped')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          <span>Kirim</span>
                        </button>
                      </div>
                    )}

                    {canShowCourierStepAction(so.status, Boolean(shipment), Boolean(nextSimStage)) && (
                      <button
                        type="button"
                        disabled={busyId === so.id}
                        onClick={() => handleSimulateCourier(so)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-secondary text-white text-xs font-bold cursor-pointer hover:bg-secondary/90"
                      >
                        {busyId === so.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FastForward className="w-3.5 h-3.5" />
                        )}
                        <span>
                          Simulasi Kurir: {nextSimStage ? nextSimStage.label : 'Tiba di Tujuan'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {rejectOpenId === so.id && (
                  <div className="p-3 rounded-xl bg-accent/5 border border-accent/25 flex flex-col gap-2">
                    <label className="text-xs font-bold text-accent">
                      Alasan Penolakan / Pembatalan (Wajib — stok akan dikembalikan & dana di-refund)
                    </label>
                    <input
                      type="text"
                      placeholder="Contoh: Bahan baku utama sedang kosong di pasar..."
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      className="h-9 px-3 rounded-lg border border-border bg-surface text-xs text-ink"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleTransition(so, 'cancelled', rejectReason)}
                        disabled={busyId === so.id}
                        className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-bold cursor-pointer"
                      >
                        Konfirmasi Batalkan & Refund
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectOpenId(null);
                          setRejectReason('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
                      >
                        Tutup
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
