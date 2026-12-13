'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { requestShopPayoutAction } from './actions';
import { formatIDR } from '@/lib/format';
import type { PayoutLedgerEntry, PayoutRequest } from '@/types';
import { Wallet, Clock, CheckCircle2, AlertCircle, Loader2, ArrowUpRight } from 'lucide-react';

interface ShopEarningsClientProps {
  ledger: PayoutLedgerEntry[];
  payouts: PayoutRequest[];
  bankInfo: {
    payout_bank_name?: string | null;
    payout_account_number?: string | null;
    payout_account_holder?: string | null;
  } | null;
}

export default function ShopEarningsClient({
  ledger,
  payouts,
  bankInfo,
}: ShopEarningsClientProps) {
  const router = useRouter();
  const [requesting, setRequesting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const availableBalance = ledger
    .filter((l) => l.status === 'pending' && !l.payout_id)
    .reduce((sum, l) => sum + Number(l.net_amount), 0);

  const pendingPayoutBalance = payouts
    .filter((p) => p.status === 'requested' || p.status === 'approved')
    .reduce((sum, p) => sum + Number(p.amount), 0);

  const paidOutTotal = payouts
    .filter((p) => p.status === 'paid')
    .reduce((sum, p) => sum + Number(p.amount), 0);

  const hasBankInfo = Boolean(bankInfo?.payout_bank_name && bankInfo?.payout_account_number);

  const handleRequestPayout = async () => {
    setRequesting(true);
    setErrorMsg('');
    setSuccessMsg('');
    const res = await requestShopPayoutAction();
    setRequesting(false);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setSuccessMsg(`Permintaan pencairan sebesar ${formatIDR(res.amount || 0)} berhasil dikirim (Mode Simulasi).`);
      router.refresh();
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Pendapatan & Pencairan Dana (Settlement)</h2>
          <p className="text-xs text-ink-muted">
            Dana penjualan dicatat otomatis saat pesanan selesai. Ajukan pencairan simulasi ke rekening toko Anda.
          </p>
        </div>

        <button
          type="button"
          disabled={requesting || availableBalance <= 0 || !hasBankInfo}
          onClick={handleRequestPayout}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
        >
          {requesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
          <span>Ajukan Pencairan ({formatIDR(availableBalance)})</span>
        </button>
      </div>

      {!hasBankInfo && (
        <div className="p-3.5 rounded-xl bg-secondary/10 border border-secondary/25 text-xs text-ink flex items-center justify-between gap-2">
          <span>Lengkapi rekening bank pencairan terlebih dahulu agar dapat mengajukan payout.</span>
          <Link href="/shop/dashboard/payment" className="font-bold text-primary underline flex-shrink-0">
            Atur Rekening →
          </Link>
        </div>
      )}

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

      {/* Balance Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-primary" />
            Saldo Tersedia (Siap Cair)
          </span>
          <span className="text-2xl font-extrabold font-mono text-primary">
            {formatIDR(availableBalance)}
          </span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-secondary" />
            Saldo Menunggu Proses Payout
          </span>
          <span className="text-2xl font-extrabold font-mono text-secondary">
            {formatIDR(pendingPayoutBalance)}
          </span>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
            Total Sudah Dicairkan
          </span>
          <span className="text-2xl font-extrabold font-mono text-ink">
            {formatIDR(paidOutTotal)}
          </span>
        </div>
      </div>

      {/* Payout History */}
      <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
        <h3 className="text-sm font-bold text-ink">Riwayat Pengajuan Payout ({payouts.length})</h3>
        {payouts.length === 0 ? (
          <p className="text-xs text-ink-muted">Belum ada pengajuan pencairan dana.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs text-left">
              <thead>
                <tr className="border-b border-border text-ink-muted">
                  <th className="py-2">Tanggal</th>
                  <th className="py-2">Rekening Tujuan</th>
                  <th className="py-2 text-right">Nominal</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0">
                    <td className="py-2.5 font-mono text-ink-muted">
                      {new Date(p.created_at).toLocaleDateString('id-ID')}
                    </td>
                    <td className="py-2.5 text-ink">
                      {p.bank_name} • {p.account_number} ({p.account_holder})
                    </td>
                    <td className="py-2.5 text-right font-mono font-bold text-primary">
                      {formatIDR(Number(p.amount))}
                    </td>
                    <td className="py-2.5 text-right">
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Ledger Details */}
      <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
        <h3 className="text-sm font-bold text-ink">Buku Besar Settlement ({ledger.length})</h3>
        {ledger.length === 0 ? (
          <p className="text-xs text-ink-muted">Belum ada transaksi pesanan selesai.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs text-left">
              <thead>
                <tr className="border-b border-border text-ink-muted">
                  <th className="py-2">Tanggal</th>
                  <th className="py-2">Order Toko</th>
                  <th className="py-2 text-right">Bruto</th>
                  <th className="py-2 text-right">Komisi</th>
                  <th className="py-2 text-right">Bersih</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((l) => (
                  <tr key={l.id} className="border-b border-border last:border-0">
                    <td className="py-2.5 font-mono text-ink-muted">
                      {new Date(l.created_at).toLocaleDateString('id-ID')}
                    </td>
                    <td className="py-2.5 font-mono text-ink">#{l.shop_order_id.slice(0, 8)}</td>
                    <td className="py-2.5 text-right font-mono">{formatIDR(Number(l.gross_amount))}</td>
                    <td className="py-2.5 text-right font-mono text-accent">
                      -{formatIDR(Number(l.commission_amount))} ({l.commission_rate}%)
                    </td>
                    <td className="py-2.5 text-right font-mono font-bold text-primary">
                      {formatIDR(Number(l.net_amount))}
                    </td>
                    <td className="py-2.5 text-right uppercase text-[10px] font-bold">{l.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
