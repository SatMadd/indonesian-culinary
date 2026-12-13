'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  confirmMockPaymentAction,
  simulatePaymentExpireAction,
  simulatePaymentFailureAction,
} from './actions';
import { formatIDR } from '@/lib/format';
import { PAYMENT_METHOD_OPTIONS } from '@/lib/constants/indonesia';
import {
  ShieldAlert,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  QrCode,
  Smartphone,
  Building2,
  Banknote,
  Copy,
} from 'lucide-react';

interface PaymentClientProps {
  order: {
    id: string;
    order_number: string;
    payment_method: string;
    payment_status: string;
    grand_total: number;
    expires_at: string;
  };
  payment: {
    id: string;
    method: string;
    amount: number;
    status: string;
    va_number?: string | null;
    qris_payload?: string | null;
    phone_number?: string | null;
  } | null;
}

export default function PaymentClient({ order, payment }: PaymentClientProps) {
  const router = useRouter();
  const [phoneNumber, setPhoneNumber] = useState(payment?.phone_number || '081234567890');
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [modalState, setModalState] = useState<'none' | 'success' | 'failed' | 'expired'>('none');
  const [remainingText, setRemainingText] = useState('--:--:--');
  const [copied, setCopied] = useState(false);

  const methodMeta = PAYMENT_METHOD_OPTIONS.find((m) => m.id === order.payment_method);
  const isEwallet = ['dana', 'shopeepay', 'gopay', 'ovo'].includes(order.payment_method);
  const isQris = order.payment_method === 'qris';
  const isVa = order.payment_method.startsWith('va_');
  const isCod = order.payment_method === 'cod';

  useEffect(() => {
    const updateTimer = () => {
      const diff = new Date(order.expires_at).getTime() - Date.now();
      if (diff <= 0) {
        setRemainingText('00:00:00');
        return;
      }
      const hrs = Math.floor(diff / 3_600_000);
      const mins = Math.floor((diff % 3_600_000) / 60_000);
      const secs = Math.floor((diff % 60_000) / 1000);
      setRemainingText(
        `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
      );
    };
    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [order.expires_at]);

  const handlePayNow = async () => {
    if (processing) return;
    setErrorMsg('');
    setProcessing(true);

    // 2-second simulated gateway delay
    await new Promise((r) => setTimeout(r, 2000));

    const res = await confirmMockPaymentAction({
      orderId: order.id,
      phoneNumber: isEwallet ? phoneNumber : '',
    });

    setProcessing(false);
    if (res.error) {
      setErrorMsg(res.error);
      setModalState('failed');
      return;
    }

    window.dispatchEvent(new Event('cart-updated'));
    setModalState('success');
    setTimeout(() => {
      router.push(`/orders/${order.id}`);
      router.refresh();
    }, 1500);
  };

  const handleSimulateFail = async () => {
    if (processing) return;
    setProcessing(true);
    const res = await simulatePaymentFailureAction(order.id);
    setProcessing(false);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setErrorMsg('Simulasi pembayaran gagal. Anda dapat mencoba membayar ulang.');
      setModalState('failed');
    }
  };

  const handleSimulateExpire = async () => {
    if (processing) return;
    setProcessing(true);
    const res = await simulatePaymentExpireAction(order.id);
    setProcessing(false);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setModalState('expired');
      router.refresh();
    }
  };

  const copyVa = () => {
    if (!payment?.va_number) return;
    navigator.clipboard?.writeText(payment.va_number);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (order.payment_status === 'paid') {
    return (
      <div className="max-w-lg mx-auto py-12">
        <div className="bg-surface border border-border rounded-2xl p-8 text-center flex flex-col items-center gap-4">
          <CheckCircle2 className="w-12 h-12 text-primary" />
          <h1 className="text-xl font-semibold font-display text-ink">Pembayaran Sudah Lunas</h1>
          <p className="text-xs text-ink-muted">
            Pesanan <span className="font-mono font-bold">{order.order_number}</span> sudah dibayar.
          </p>
          <Link
            href={`/orders/${order.id}`}
            className="px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold"
          >
            Lihat Detail Pesanan
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto py-8 flex flex-col gap-5">
      <div className="bg-surface border border-border rounded-2xl p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-border">
          <div>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-secondary/15 text-secondary text-[10px] font-extrabold uppercase tracking-wider">
              <ShieldAlert className="w-3 h-3" />
              Mode Simulasi (No Real API)
            </span>
            <h1 className="text-xl font-semibold font-display text-ink mt-1.5">
              Pembayaran {methodMeta?.label || order.payment_method}
            </h1>
            <p className="text-xs text-ink-muted font-mono">No. Pesanan: {order.order_number}</p>
          </div>
          <div className="text-right">
            <span className="text-[10px] font-bold uppercase text-ink-muted block">Batas Waktu</span>
            <span className="inline-flex items-center gap-1 text-xs font-mono font-bold text-accent">
              <Clock className="w-3.5 h-3.5" />
              {remainingText}
            </span>
          </div>
        </div>

        {/* Total Amount */}
        <div className="p-4 rounded-xl bg-surface-muted border border-border flex items-center justify-between">
          <span className="text-xs font-bold text-ink-muted">Total Pembayaran</span>
          <span className="text-xl font-extrabold font-mono text-primary">
            {formatIDR(Number(order.grand_total))}
          </span>
        </div>

        {/* Method-specific Mock UI */}
        {isEwallet && (
          <div className="p-4 rounded-xl border border-border bg-bg flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-ink">
              <Smartphone className="w-4 h-4 text-primary" />
              <span>Masukkan Nomor HP {methodMeta?.label}</span>
            </div>
            <input
              type="tel"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="081234567890"
              className="h-10 px-3 rounded-xl border border-border bg-surface text-sm font-mono text-ink"
            />
            <p className="text-[11px] text-ink-muted">
              Simulasi: Tidak ada saldo nyata atau OTP yang dikirim. Klik &quot;Bayar Sekarang&quot; untuk konfirmasi.
            </p>
          </div>
        )}

        {isQris && (
          <div className="p-5 rounded-xl border border-border bg-bg flex flex-col items-center gap-3 text-center">
            <div className="flex items-center gap-2 text-xs font-bold text-ink">
              <QrCode className="w-4 h-4 text-primary" />
              <span>Pindai Kode QRIS Simulasi</span>
            </div>
            <div className="w-44 h-44 bg-white p-3 rounded-xl border border-border flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="w-full h-full text-zinc-900">
                <rect x="5" y="5" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="5" />
                <rect x="12" y="12" width="11" height="11" fill="currentColor" />
                <rect x="70" y="5" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="5" />
                <rect x="77" y="12" width="11" height="11" fill="currentColor" />
                <rect x="5" y="70" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="5" />
                <rect x="12" y="77" width="11" height="11" fill="currentColor" />
                <rect x="38" y="12" width="8" height="8" fill="currentColor" />
                <rect x="50" y="20" width="8" height="14" fill="currentColor" />
                <rect x="38" y="38" width="24" height="24" fill="currentColor" />
                <rect x="14" y="42" width="14" height="8" fill="currentColor" />
                <rect x="72" y="44" width="18" height="8" fill="currentColor" />
                <rect x="42" y="72" width="16" height="8" fill="currentColor" />
                <rect x="70" y="70" width="12" height="12" fill="currentColor" />
                <rect x="85" y="85" width="10" height="10" fill="currentColor" />
              </svg>
            </div>
            <span className="text-[10px] font-mono text-ink-muted">
              {payment?.qris_payload || `ENAKNYO-QRIS-${order.order_number}`}
            </span>
          </div>
        )}

        {isVa && (
          <div className="p-4 rounded-xl border border-border bg-bg flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-ink">
              <Building2 className="w-4 h-4 text-primary" />
              <span>Nomor {methodMeta?.label}</span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-surface border border-border">
              <span className="text-base font-extrabold font-mono text-ink tracking-wider">
                {payment?.va_number || '88010000123456'}
              </span>
              <button
                type="button"
                onClick={copyVa}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-muted text-xs font-bold text-primary cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copied ? 'Tersalin' : 'Salin'}</span>
              </button>
            </div>
          </div>
        )}

        {isCod && (
          <div className="p-4 rounded-xl border border-border bg-bg flex items-center gap-3 text-xs text-ink">
            <Banknote className="w-5 h-5 text-primary flex-shrink-0" />
            <span>
              Bayar di Tempat (COD) tersedia karena semua toko berada di kota yang sama. Klik tombol di bawah untuk mengonfirmasi pesanan.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        {order.payment_status === 'expired' || modalState === 'expired' ? (
          <div className="p-4 rounded-xl bg-accent/10 border border-accent/25 text-center flex flex-col gap-2">
            <span className="text-sm font-bold text-accent">Pesanan Kedaluwarsa</span>
            <p className="text-xs text-ink-muted">
              Batas waktu pembayaran telah habis dan pesanan dibatalkan otomatis.
            </p>
            <Link href="/?tab=kit" className="text-xs font-bold text-primary hover:underline">
              Belanja Ulang →
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={processing}
              onClick={handlePayNow}
              className="w-full h-11 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {processing && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{processing ? 'Memproses Pembayaran Simulasi...' : 'Bayar Sekarang'}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={processing}
                onClick={handleSimulateFail}
                className="h-9 rounded-xl border border-border hover:border-accent text-ink-muted hover:text-accent text-xs font-bold cursor-pointer"
              >
                Simulasikan Gagal
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={handleSimulateExpire}
                className="h-9 rounded-xl border border-border hover:border-accent text-ink-muted hover:text-accent text-xs font-bold cursor-pointer"
              >
                Simulasikan Kedaluwarsa
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      {modalState === 'success' && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-2xl p-6 max-w-sm w-full text-center flex flex-col items-center gap-3">
            <CheckCircle2 className="w-12 h-12 text-primary" />
            <h2 className="text-lg font-bold text-ink">Pembayaran Berhasil!</h2>
            <p className="text-xs text-ink-muted">
              Stok kit telah diperbarui dan pesanan diteruskan ke masing-masing toko. Mengalihkan ke detail pesanan...
            </p>
          </div>
        </div>
      )}

      {modalState === 'failed' && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-2xl p-6 max-w-sm w-full text-center flex flex-col items-center gap-3">
            <XCircle className="w-12 h-12 text-accent" />
            <h2 className="text-lg font-bold text-ink">Pembayaran Gagal (Simulasi)</h2>
            <p className="text-xs text-ink-muted">
              {errorMsg || 'Terjadi kegagalan simulasi pembayaran. Silakan coba lagi.'}
            </p>
            <button
              type="button"
              onClick={() => setModalState('none')}
              className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
