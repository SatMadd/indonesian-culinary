'use client';

import { useState } from 'react';
import { updateShopShippingSettingsAction } from '../actions';
import { COURIER_OPTIONS, INDONESIAN_PROVINCES } from '@/lib/constants/indonesia';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';

interface ShopShippingClientProps {
  initialOriginCity: string;
  initialOriginProvince: string;
  initialCouriers: string[];
  initialFreeShippingMin: number;
}

export default function ShopShippingClient({
  initialOriginCity,
  initialOriginProvince,
  initialCouriers,
  initialFreeShippingMin,
}: ShopShippingClientProps) {
  const [originCity, setOriginCity] = useState(initialOriginCity);
  const [originProvince, setOriginProvince] = useState(initialOriginProvince);
  const [couriers, setCouriers] = useState<string[]>(initialCouriers);
  const [freeShippingMin, setFreeShippingMin] = useState(initialFreeShippingMin);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const toggleCourier = (id: string) => {
    setCouriers((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');

    const res = await updateShopShippingSettingsAction({
      origin_city: originCity,
      origin_province: originProvince as (typeof INDONESIAN_PROVINCES)[number],
      enabled_couriers: couriers as [string, ...string[]],
      free_shipping_min: freeShippingMin > 0 ? freeShippingMin : null,
    });

    if (res.error) setErrorMsg(res.error);
    else setSuccessMsg('Pengaturan pengiriman berhasil disimpan.');
    setSaving(false);
  };

  return (
    <form onSubmit={handleSubmit} className="bg-surface border border-border rounded-2xl p-6 flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-bold text-ink">Pengaturan Pengiriman Domestik</h2>
        <p className="text-xs text-ink-muted">
          Tentukan lokasi asal pengiriman dan layanan kurir domestik yang diaktifkan untuk toko Anda.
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Provinsi Asal</label>
          <select
            value={originProvince}
            onChange={(e) => setOriginProvince(e.target.value)}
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
          <label className="text-xs font-bold text-ink">Kota Asal</label>
          <input
            type="text"
            required
            value={originCity}
            onChange={(e) => setOriginCity(e.target.value)}
            className="h-10 px-3 rounded-xl border border-border bg-bg text-sm text-ink"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-bold text-ink">Minimal Gratis Ongkir (Rp, 0 = nonaktif)</label>
          <input
            type="number"
            min={0}
            step={5000}
            value={freeShippingMin}
            onChange={(e) => setFreeShippingMin(Number(e.target.value))}
            className="h-10 px-3 rounded-xl border border-border bg-bg text-sm font-mono text-ink"
          />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <span className="text-xs font-bold text-ink uppercase tracking-wider">Kurir Diaktifkan</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {COURIER_OPTIONS.map((c) => {
            const active = couriers.includes(c.id);
            return (
              <label
                key={c.id}
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                  active ? 'bg-primary/10 border-primary text-ink' : 'bg-surface-muted border-border text-ink-muted'
                }`}
              >
                <input
                  type="checkbox"
                  checked={active}
                  onChange={() => toggleCourier(c.id)}
                  className="mt-0.5 accent-primary"
                />
                <div className="flex flex-col">
                  <span className="text-xs font-bold text-ink">{c.label}</span>
                  {c.sameCityOnly && (
                    <span className="text-[10px] text-secondary font-semibold">
                      Khusus pengiriman dalam kota
                    </span>
                  )}
                </div>
              </label>
            );
          })}
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="px-6 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 disabled:opacity-50 cursor-pointer flex items-center gap-2"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan Pengiriman'}</span>
        </button>
      </div>
    </form>
  );
}
