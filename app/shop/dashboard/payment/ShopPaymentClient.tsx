'use client';

import { useState } from 'react';
import { updateShopPaymentSettingsAction } from '../actions';
import { PAYMENT_METHOD_OPTIONS } from '@/lib/constants/indonesia';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';

interface ShopPaymentClientProps {
  initialMethods: string[];
  initialBankName: string;
  initialAccountNumber: string;
  initialAccountHolder: string;
}

export default function ShopPaymentClient({
  initialMethods,
  initialBankName,
  initialAccountNumber,
  initialAccountHolder,
}: ShopPaymentClientProps) {
  const [methods, setMethods] = useState<string[]>(initialMethods);
  const [bankName, setBankName] = useState(initialBankName);
  const [accountNumber, setAccountNumber] = useState(initialAccountNumber);
  const [accountHolder, setAccountHolder] = useState(initialAccountHolder);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const toggleMethod = (id: string) => {
    setMethods((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    const res = await updateShopPaymentSettingsAction({
      accepted_methods: methods as [string, ...string[]],
      payout_bank_name: bankName,
      payout_account_number: accountNumber,
      payout_account_holder: accountHolder,
    });
    if (res.error) setErrorMsg(res.error);
    else setSuccessMsg('Pengaturan pembayaran dan rekening pencairan berhasil disimpan.');
    setSaving(false);
  };

  return (
    <form onSubmit={handleSubmit} className="bg-surface border border-border rounded-2xl p-6 flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-bold text-ink">Pengaturan Pembayaran & Rekening Pencairan</h2>
        <p className="text-xs text-ink-muted">
          Platform menampung pembayaran pelanggan terlebih dahulu. Pilih metode pembayaran yang didukung toko Anda dan lengkapi rekening pencairan dana.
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

      <div className="flex flex-col gap-3">
        <span className="text-xs font-bold text-ink uppercase tracking-wider">
          Metode Pembayaran Diterima (Simulasi)
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {PAYMENT_METHOD_OPTIONS.map((m) => {
            const active = methods.includes(m.id);
            return (
              <label
                key={m.id}
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                  active ? 'bg-primary/10 border-primary text-ink' : 'bg-surface-muted border-border text-ink-muted'
                }`}
              >
                <input
                  type="checkbox"
                  checked={active}
                  onChange={() => toggleMethod(m.id)}
                  className="mt-0.5 accent-primary"
                />
                <div className="flex flex-col">
                  <span className="text-xs font-bold text-ink">{m.label}</span>
                  {m.sameCityOnly && (
                    <span className="text-[10px] text-secondary font-semibold">Khusus pembeli sekota</span>
                  )}
                </div>
              </label>
            );
          })}
        </div>
      </div>

      <div className="border-t border-border pt-4 flex flex-col gap-4">
        <span className="text-xs font-bold text-ink uppercase tracking-wider">Rekening Pencairan Dana</span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink">Nama Bank</label>
            <input
              type="text"
              required
              placeholder="BCA / BNI / Mandiri / BRI"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink">Nomor Rekening</label>
            <input
              type="text"
              required
              placeholder="1234567890"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              className="h-10 px-3 rounded-xl border border-border bg-bg text-sm font-mono text-ink"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-ink">Nama Pemilik Rekening</label>
            <input
              type="text"
              required
              placeholder="Sesuai buku tabungan"
              value={accountHolder}
              onChange={(e) => setAccountHolder(e.target.value)}
              className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
            />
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
          <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan Pembayaran'}</span>
        </button>
      </div>
    </form>
  );
}
