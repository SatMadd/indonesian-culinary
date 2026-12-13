'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { confirmDeliveryReceivedAction, submitOrderItemReviewAction } from './actions';
import { formatIDR } from '@/lib/format';
import { firstRelation } from '@/lib/data/relations';
import { canShowDeliveryConfirmation } from '@/lib/state-machines';
import type { ShopReview } from '@/types';
import {
  ArrowLeft,
  Store,
  Truck,
  CheckCircle2,
  MapPin,
  AlertCircle,
  Loader2,
  Star,
} from 'lucide-react';

export interface DetailedOrder {
  id: string;
  order_number: string;
  payment_method: string;
  payment_status: string;
  subtotal: number;
  shipping_total: number;
  grand_total: number;
  created_at: string;
  address_snapshot: {
    recipient_name: string;
    phone: string;
    street_address: string;
    city: string;
    province: string;
    postal_code: string;
  };
  shop_orders: Array<{
    id: string;
    shop_id: string;
    status: string;
    subtotal: number;
    shipping_cost: number;
    courier: string;
    tracking_number: string | null;
    cancellation_reason?: string | null;
    shops: { id: string; name: string; slug: string; city: string; province: string };
    order_items: Array<{
      id: string;
      product_id: string;
      title_snapshot: string;
      kit_type_snapshot: string;
      serving_size: number;
      unit_price: number;
      quantity: number;
      line_total: number;
    }>;
    shipments: {
      id: string;
      courier: string;
      tracking_number: string | null;
      status: string;
      shipment_events: Array<{
        id: string;
        status: string;
        description: string;
        location?: string | null;
        occurred_at: string;
      }>;
    } | Array<{
      id: string;
      courier: string;
      tracking_number: string | null;
      status: string;
      shipment_events: Array<{
        id: string;
        status: string;
        description: string;
        location?: string | null;
        occurred_at: string;
      }>;
    }> | null;
  }>;
}

const TIMELINE_STEPS = [
  'awaiting_payment',
  'paid',
  'confirmed',
  'packed',
  'shipped',
  'delivered',
  'completed',
];

export default function OrderDetailClient({
  order,
  existingReviews,
}: {
  order: DetailedOrder;
  existingReviews: ShopReview[];
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviews, setReviews] = useState<ShopReview[]>(existingReviews);
  const [reviewDrafts, setReviewDrafts] = useState<
    Record<string, { rating: number; shopRating: number; comment: string }>
  >({});
  const [submittingReviewId, setSubmittingReviewId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleConfirmReceived = async (shopOrderId: string) => {
    setBusyId(shopOrderId);
    setErrorMsg('');
    setSuccessMsg('');
    const res = await confirmDeliveryReceivedAction(shopOrderId);
    setBusyId(null);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setSuccessMsg('Pesanan selesai! Anda kini dapat memberikan ulasan produk dan toko.');
      router.refresh();
    }
  };

  const getDraft = (itemId: string) =>
    reviewDrafts[itemId] || { rating: 5, shopRating: 5, comment: '' };

  const handleReviewSubmit = async (
    shopOrderId: string,
    shopId: string,
    itemId: string,
    productId: string,
  ) => {
    const draft = getDraft(itemId);
    setSubmittingReviewId(itemId);
    setErrorMsg('');
    setSuccessMsg('');

    const res = await submitOrderItemReviewAction({
      orderId: order.id,
      shopOrderId,
      orderItemId: itemId,
      productId,
      shopId,
      rating: draft.rating,
      shopRating: draft.shopRating,
      comment: draft.comment,
    });

    setSubmittingReviewId(null);
    if (res.error) {
      setErrorMsg(res.error);
    } else if (res.review) {
      setReviews((prev) => [...prev, res.review as ShopReview]);
      setSuccessMsg('Terima kasih! Ulasan Anda berhasil disimpan.');
      router.refresh();
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto py-6 flex flex-col gap-6">
      <Link
        href="/orders"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-muted hover:text-primary self-start"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Kembali ke Daftar Pesanan</span>
      </Link>

      <div className="bg-surface border border-border rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-mono text-ink-muted">
            {new Date(order.created_at).toLocaleString('id-ID')}
          </span>
          <h1 className="text-xl font-semibold font-display text-ink">
            Pesanan {order.order_number}
          </h1>
          <span
            className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
              order.payment_status === 'paid'
                ? 'bg-primary/15 text-primary'
                : order.payment_status === 'unpaid'
                ? 'bg-secondary/15 text-secondary'
                : 'bg-accent/15 text-accent'
            }`}
          >
            Pembayaran: {order.payment_status} ({order.payment_method})
          </span>
        </div>

        <div className="text-right">
          <span className="text-xs text-ink-muted block">Total Tagihan</span>
          <span className="text-xl font-extrabold font-mono text-primary">
            {formatIDR(Number(order.grand_total))}
          </span>
          {(order.payment_status === 'unpaid' || order.payment_status === 'failed') && (
            <Link
              href={`/payment/${order.id}`}
              className="mt-2 inline-block px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold"
            >
              Bayar Sekarang
            </Link>
          )}
        </div>
      </div>

      {/* Address */}
      <div className="bg-surface border border-border rounded-2xl p-5 flex items-start gap-3">
        <MapPin className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
        <div className="text-xs">
          <span className="font-bold text-ink block">Alamat Pengiriman</span>
          <p className="font-semibold text-ink mt-0.5">
            {order.address_snapshot.recipient_name} ({order.address_snapshot.phone})
          </p>
          <p className="text-ink-muted">
            {order.address_snapshot.street_address}, {order.address_snapshot.city},{' '}
            {order.address_snapshot.province} {order.address_snapshot.postal_code}
          </p>
        </div>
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

      {/* Per Shop Order Cards */}
      {order.shop_orders.map((so) => {
        const shipment = firstRelation(so.shipments);
        const events = (shipment?.shipment_events || [])
          .slice()
          .sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime());
        const currentIdx = TIMELINE_STEPS.indexOf(so.status);

        return (
          <div key={so.id} className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
              <Link
                href={`/shops/${so.shops.slug}`}
                className="flex items-center gap-2 text-sm font-bold text-ink hover:text-primary"
              >
                <Store className="w-4 h-4 text-primary" />
                <span>{so.shops.name}</span>
              </Link>
              <span className="px-2.5 py-0.5 rounded-full bg-surface-muted border border-border text-[10px] font-bold uppercase text-primary">
                Status: {so.status}
              </span>
            </div>

            {currentIdx >= 0 && (
              <div className="grid grid-cols-7 gap-1 text-center">
                {TIMELINE_STEPS.map((step, idx) => {
                  const done = idx <= currentIdx;
                  return (
                    <div key={step} className="flex flex-col items-center gap-1">
                      <div className={`w-full h-1.5 rounded-full ${done ? 'bg-primary' : 'bg-surface-muted'}`} />
                      <span
                        className={`text-[9px] uppercase font-bold truncate max-w-full ${
                          done ? 'text-primary' : 'text-ink-muted'
                        }`}
                      >
                        {step.replace('_', ' ')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {so.cancellation_reason && (
              <div className="p-3 rounded-xl bg-accent/10 border border-accent/25 text-xs text-accent">
                <strong>Dibatalkan / Refund:</strong> {so.cancellation_reason}
              </div>
            )}

            {/* Items & Verified Reviews */}
            <div className="flex flex-col gap-3">
              {so.order_items.map((item) => {
                const existingReview = reviews.find((r) => r.order_item_id === item.id);
                const draft = getDraft(item.id);
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2 p-3 rounded-xl bg-surface-muted border border-border text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-bold text-ink">{item.title_snapshot}</span>
                        <span className="text-ink-muted ml-2">
                          ({item.serving_size} porsi •{' '}
                          {item.kit_type_snapshot === 'raw' ? 'Mentah' : 'Setengah Matang'}) × {item.quantity}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-ink">{formatIDR(Number(item.line_total))}</span>
                    </div>

                    {so.status === 'completed' && (
                      <div className="pt-2 border-t border-border">
                        {existingReview ? (
                          <div className="flex flex-col gap-1 bg-surface p-2.5 rounded-lg border border-border">
                            <div className="flex items-center gap-3 text-[11px] font-bold text-ink">
                              <span className="inline-flex items-center gap-1 text-secondary">
                                <Star className="w-3.5 h-3.5 fill-secondary" />
                                Produk: {existingReview.rating}/5
                              </span>
                              <span className="inline-flex items-center gap-1 text-primary">
                                <Star className="w-3.5 h-3.5 fill-primary" />
                                Toko: {existingReview.shop_rating ?? existingReview.rating}/5
                              </span>
                            </div>
                            <p className="text-xs text-ink-muted">{existingReview.comment}</p>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2 bg-surface p-3 rounded-lg border border-border">
                            <span className="text-[11px] font-bold text-ink">
                              Beri Ulasan Pembeli Terverifikasi
                            </span>
                            <div className="flex flex-wrap gap-4 text-[11px]">
                              <label className="flex items-center gap-1.5">
                                <span className="font-semibold text-ink-muted">Rating Produk:</span>
                                <select
                                  value={draft.rating}
                                  onChange={(e) =>
                                    setReviewDrafts((prev) => ({
                                      ...prev,
                                      [item.id]: { ...draft, rating: Number(e.target.value) },
                                    }))
                                  }
                                  className="h-7 px-2 rounded border border-border bg-bg text-ink"
                                >
                                  {[5, 4, 3, 2, 1].map((n) => (
                                    <option key={n} value={n}>
                                      {n} ★
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="flex items-center gap-1.5">
                                <span className="font-semibold text-ink-muted">Rating Toko:</span>
                                <select
                                  value={draft.shopRating}
                                  onChange={(e) =>
                                    setReviewDrafts((prev) => ({
                                      ...prev,
                                      [item.id]: { ...draft, shopRating: Number(e.target.value) },
                                    }))
                                  }
                                  className="h-7 px-2 rounded border border-border bg-bg text-ink"
                                >
                                  {[5, 4, 3, 2, 1].map((n) => (
                                    <option key={n} value={n}>
                                      {n} ★
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            <div className="flex gap-2">
                              <input
                                type="text"
                                placeholder="Tulis pengalaman memasak dengan meal-kit ini..."
                                value={draft.comment}
                                onChange={(e) =>
                                  setReviewDrafts((prev) => ({
                                    ...prev,
                                    [item.id]: { ...draft, comment: e.target.value },
                                  }))
                                }
                                className="flex-1 h-8 px-2.5 rounded-lg border border-border bg-bg text-xs text-ink"
                              />
                              <button
                                type="button"
                                disabled={submittingReviewId === item.id}
                                onClick={() =>
                                  handleReviewSubmit(so.id, so.shop_id, item.id, item.product_id)
                                }
                                className="px-3 h-8 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                              >
                                {submittingReviewId === item.id ? 'Mengirim...' : 'Kirim Ulasan'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-4 rounded-xl bg-bg border border-border flex flex-col gap-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-ink flex items-center gap-1.5 uppercase">
                  <Truck className="w-4 h-4 text-secondary" />
                  Kurir: {so.courier}
                </span>
                {(so.tracking_number || shipment?.tracking_number) && (
                  <span className="font-mono font-bold text-primary">
                    Resi: {so.tracking_number || shipment?.tracking_number}
                  </span>
                )}
              </div>

              {events.length > 0 && (
                <div className="flex flex-col gap-1.5 mt-2 pt-2 border-t border-border">
                  {events.map((ev) => (
                    <div key={ev.id} className="flex items-start justify-between gap-2 text-[11px]">
                      <span className="text-ink font-medium">{ev.description}</span>
                      <span className="text-ink-muted font-mono flex-shrink-0">
                        {new Date(ev.occurred_at).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border text-xs">
              <div className="text-ink-muted">
                Subtotal: <span className="font-mono font-bold text-ink">{formatIDR(Number(so.subtotal))}</span> + Ongkir:{' '}
                <span className="font-mono font-bold text-ink">{formatIDR(Number(so.shipping_cost))}</span>
              </div>

              {canShowDeliveryConfirmation(so.status, shipment?.status ?? null) && (
                <button
                  type="button"
                  disabled={busyId === so.id}
                  onClick={() => handleConfirmReceived(so.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 cursor-pointer disabled:opacity-50"
                >
                  {busyId === so.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>Pesanan Diterima</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
