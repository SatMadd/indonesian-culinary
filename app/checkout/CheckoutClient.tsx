'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createAddressAction, createOrderAction } from './actions';
import { formatIDR } from '@/lib/format';
import {
  COURIER_OPTIONS,
  INDONESIAN_PROVINCES,
  PAYMENT_METHOD_OPTIONS,
  type CourierCode,
} from '@/lib/constants/indonesia';
import { calculateDomesticShippingFee, isSameCity } from '@/lib/shipping';
import {
  MapPin,
  Store,
  CreditCard,
  Plus,
  AlertCircle,
  Loader2,
  Truck,
  ArrowLeft,
} from 'lucide-react';

export interface AddressRecord {
  id: string;
  label: string;
  recipient_name: string;
  phone: string;
  province: string;
  city: string;
  postal_code: string;
  street_address: string;
}

export interface CheckoutShopGroup {
  shop: {
    id: string;
    name: string;
    slug: string;
    city: string;
    province: string;
    status: string;
    is_open: boolean;
    holiday_mode: boolean;
    isOwnShop?: boolean;
  };
  originCity: string;
  originProvince: string;
  enabledCouriers: string[];
  freeShippingMin: number | null;
  acceptedMethods: string[];
  items: {
    productId: string;
    title: string;
    kitType: string;
    servingSize: number;
    quantity: number;
    unitPrice: number;
    weightGram: number;
    stock: number;
    status: string;
  }[];
  subtotal: number;
  totalWeightGram: number;
}

interface CheckoutClientProps {
  initialAddresses: AddressRecord[];
  shopGroups: CheckoutShopGroup[];
  buyNow?: { productId: string; servingSize: number; quantity: number };
}

export default function CheckoutClient({
  initialAddresses,
  shopGroups,
  buyNow,
}: CheckoutClientProps) {
  const router = useRouter();
  const [addresses, setAddresses] = useState<AddressRecord[]>(initialAddresses);
  const [selectedAddressId, setSelectedAddressId] = useState<string>(initialAddresses[0]?.id || '');
  const [showNewAddress, setShowNewAddress] = useState(initialAddresses.length === 0);

  // New address form state
  const [label, setLabel] = useState('Rumah');
  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('');
  const [province, setProvince] = useState<string>('DKI Jakarta');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [savingAddress, setSavingAddress] = useState(false);

  // Courier selection per shop
  const [shopCouriers, setShopCouriers] = useState<Record<string, CourierCode>>(() => {
    const initial: Record<string, CourierCode> = {};
    for (const g of shopGroups) {
      const firstNonInstant = g.enabledCouriers.find(
        (c) => c !== 'gojek_instant' && c !== 'grab_instant',
      );
      initial[g.shop.id] = (firstNonInstant || g.enabledCouriers[0] || 'jne') as CourierCode;
    }
    return initial;
  });

  const selectedAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) || null,
    [addresses, selectedAddressId],
  );

  // Payment method intersection across all shops
  const availablePaymentMethods = useMemo(() => {
    if (shopGroups.length === 0) return [];
    let common: string[] | null = null;
    for (const g of shopGroups) {
      const sameCity = selectedAddress
        ? isSameCity(g.originCity, g.originProvince, selectedAddress.city, selectedAddress.province)
        : false;
      const filtered = g.acceptedMethods.filter((m) => (m === 'cod' ? sameCity : true));
      if (common === null) common = filtered;
      else common = common.filter((m) => filtered.includes(m));
    }
    return PAYMENT_METHOD_OPTIONS.filter((opt) => (common || []).includes(opt.id));
  }, [shopGroups, selectedAddress]);

  const [selectedPayment, setSelectedPayment] = useState<string>('qris');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Ensure selectedPayment stays valid when availablePaymentMethods changes
  const effectivePayment = availablePaymentMethods.some((m) => m.id === selectedPayment)
    ? selectedPayment
    : availablePaymentMethods[0]?.id || '';

  const shippingBreakdown = useMemo(() => {
    const map: Record<string, { fee: number; allowed: boolean; reason?: string }> = {};
    for (const g of shopGroups) {
      const courier = shopCouriers[g.shop.id] || 'jne';
      if (!selectedAddress) {
        map[g.shop.id] = { fee: 0, allowed: true };
        continue;
      }
      map[g.shop.id] = calculateDomesticShippingFee({
        courier,
        originCity: g.originCity,
        originProvince: g.originProvince,
        destCity: selectedAddress.city,
        destProvince: selectedAddress.province,
        totalWeightGram: g.totalWeightGram,
        subtotal: g.subtotal,
        freeShippingMin: g.freeShippingMin,
      });
    }
    return map;
  }, [shopGroups, shopCouriers, selectedAddress]);

  const subtotalAll = shopGroups.reduce((s, g) => s + g.subtotal, 0);
  const shippingAll = shopGroups.reduce((s, g) => s + (shippingBreakdown[g.shop.id]?.fee || 0), 0);
  const grandTotal = subtotalAll + shippingAll;

  const hasBlockedItem = shopGroups.some(
    (g) =>
      g.shop.status !== 'approved' ||
      !g.shop.is_open ||
      g.shop.holiday_mode ||
      g.shop.isOwnShop ||
      g.items.some((i) => i.stock < i.quantity || i.status !== 'active') ||
      shippingBreakdown[g.shop.id]?.allowed === false,
  );

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAddress(true);
    setErrorMsg('');
    const res = await createAddressAction({
      label,
      recipient_name: recipientName,
      phone,
      province: province as (typeof INDONESIAN_PROVINCES)[number],
      city,
      postal_code: postalCode,
      street_address: streetAddress,
    });
    if (res.error) {
      setErrorMsg(res.error);
    } else if (res.address) {
      setAddresses((prev) => [res.address, ...prev]);
      setSelectedAddressId(res.address.id);
      setShowNewAddress(false);
      setRecipientName('');
      setPhone('');
      setCity('');
      setPostalCode('');
      setStreetAddress('');
    }
    setSavingAddress(false);
  };

  const handlePlaceOrder = async () => {
    setErrorMsg('');
    if (!selectedAddressId) {
      setErrorMsg('Silakan pilih atau tambahkan alamat pengiriman terlebih dahulu.');
      return;
    }
    if (!effectivePayment) {
      setErrorMsg('Tidak ada metode pembayaran yang cocok untuk semua toko.');
      return;
    }
    if (hasBlockedItem) {
      setErrorMsg('Terdapat item stok habis, toko tutup/libur, produk toko sendiri, atau kurir tidak tersedia.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createOrderAction({
        addressId: selectedAddressId,
        paymentMethod: effectivePayment,
        shopCouriers,
        buyNow,
      });

      if (res.error) {
        setErrorMsg(res.error);
      } else if (res.orderId) {
        router.push(`/payment/${res.orderId}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (shopGroups.length === 0) {
    return (
      <div className="max-w-2xl mx-auto py-12 text-center bg-surface border border-border rounded-2xl p-8 flex flex-col items-center gap-4 mt-6">
        <p className="text-sm font-bold text-ink">Tidak ada item untuk di-checkout.</p>
        <Link href="/?tab=kit" className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-bold">
          Belanja Meal-Kit
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto py-6 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-2 pb-4 border-b border-border">
        <div>
          <Link href="/cart" className="inline-flex items-center gap-1 text-xs font-bold text-ink-muted hover:text-primary mb-1">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Keranjang</span>
          </Link>
          <h1 className="text-2xl font-semibold font-display text-ink">Checkout Pesanan</h1>
        </div>
        <span className="px-3 py-1 rounded-full bg-secondary/15 text-secondary text-[11px] font-bold">
          Pengiriman Domestik Indonesia
        </span>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 flex flex-col gap-6">
          {/* 1. Delivery Address */}
          <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <MapPin className="w-4 h-4 text-primary" />
                <span>1. Alamat Pengiriman</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowNewAddress((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showNewAddress ? 'Tutup Form' : 'Tambah Alamat Baru'}</span>
              </button>
            </div>

            {addresses.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {addresses.map((addr) => {
                  const active = addr.id === selectedAddressId;
                  return (
                    <button
                      key={addr.id}
                      type="button"
                      onClick={() => setSelectedAddressId(addr.id)}
                      className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        active ? 'bg-primary/10 border-primary' : 'bg-surface-muted border-border'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-ink">{addr.label}</span>
                        <span className="text-[10px] font-mono text-ink-muted">{addr.postal_code}</span>
                      </div>
                      <p className="text-xs font-semibold text-ink mt-1">
                        {addr.recipient_name} ({addr.phone})
                      </p>
                      <p className="text-[11px] text-ink-muted mt-0.5 line-clamp-2">
                        {addr.street_address}, {addr.city}, {addr.province}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {showNewAddress && (
              <form onSubmit={handleSaveAddress} className="p-4 rounded-xl bg-surface-muted border border-border flex flex-col gap-3">
                <span className="text-xs font-bold text-ink">Alamat Baru</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Label (Rumah / Kantor)"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-border bg-surface text-xs text-ink"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Nama Penerima"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-border bg-surface text-xs text-ink"
                  />
                  <input
                    type="tel"
                    required
                    placeholder="No. HP (0812...)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-border bg-surface text-xs text-ink"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-border bg-surface text-xs text-ink"
                  >
                    {INDONESIAN_PROVINCES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Kota / Kabupaten"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-border bg-surface text-xs text-ink"
                  />
                  <input
                    type="text"
                    required
                    maxLength={5}
                    placeholder="Kode Pos (5 digit)"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-border bg-surface text-xs font-mono text-ink"
                  />
                </div>
                <textarea
                  required
                  rows={2}
                  placeholder="Alamat jalan lengkap, RT/RW, patokan..."
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  className="p-3 rounded-lg border border-border bg-surface text-xs text-ink"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingAddress}
                    className="px-4 py-2 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer"
                  >
                    {savingAddress ? 'Menyimpan...' : 'Simpan Alamat'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* 2. Per-shop items & Courier */}
          {shopGroups.map((group) => {
            const sameCity = selectedAddress
              ? isSameCity(
                  group.originCity,
                  group.originProvince,
                  selectedAddress.city,
                  selectedAddress.province,
                )
              : false;
            const shipResult = shippingBreakdown[group.shop.id];

            return (
              <div key={group.shop.id} className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
                  <div className="flex items-center gap-2">
                    <Store className="w-4 h-4 text-primary" />
                    <span className="text-sm font-bold text-ink">{group.shop.name}</span>
                    <span className="text-xs text-ink-muted">
                      ({group.originCity}, {group.originProvince})
                    </span>
                  </div>
                  <span className="text-xs font-mono text-ink-muted">
                    Berat: {(group.totalWeightGram / 1000).toFixed(2)} kg
                  </span>
                </div>

                {(group.shop.isOwnShop ||
                  group.shop.status !== 'approved' ||
                  !group.shop.is_open ||
                  group.shop.holiday_mode) && (
                  <div className="p-3 rounded-xl bg-accent/10 border border-accent/25 text-accent text-xs font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    <span>
                      {group.shop.isOwnShop
                        ? 'Anda tidak dapat membeli produk dari toko Anda sendiri.'
                        : group.shop.holiday_mode
                        ? 'Toko sedang dalam mode libur dan tidak menerima pesanan.'
                        : 'Toko sedang tutup atau tidak aktif.'}
                    </span>
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  {group.items.map((item) => (
                    <div
                      key={`${item.productId}-${item.servingSize}`}
                      className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-surface-muted border border-border"
                    >
                      <div>
                        <span className="font-bold text-ink">{item.title}</span>
                        <span className="text-ink-muted ml-2">
                          ({item.servingSize} porsi × {item.quantity})
                        </span>
                      </div>
                      <span className="font-mono font-bold text-ink">
                        {formatIDR(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-col gap-2 pt-2 border-t border-border">
                  <label className="text-xs font-bold text-ink flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-secondary" />
                    <span>Pilih Kurir Pengiriman</span>
                  </label>
                  <select
                    value={shopCouriers[group.shop.id] || ''}
                    onChange={(e) =>
                      setShopCouriers((prev) => ({
                        ...prev,
                        [group.shop.id]: e.target.value as CourierCode,
                      }))
                    }
                    className="h-10 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
                  >
                    {group.enabledCouriers.map((code) => {
                      const opt = COURIER_OPTIONS.find((c) => c.id === code);
                      if (!opt) return null;
                      const disabled = opt.sameCityOnly && !sameCity;
                      return (
                        <option key={opt.id} value={opt.id} disabled={disabled}>
                          {opt.label} {disabled ? '(Hanya untuk kota yang sama)' : ''}
                        </option>
                      );
                    })}
                  </select>
                  {shipResult && !shipResult.allowed && (
                    <p className="text-[11px] text-accent font-semibold">{shipResult.reason}</p>
                  )}
                  <div className="flex items-center justify-between text-xs mt-1">
                    <span className="text-ink-muted">Ongkos Kirim</span>
                    <span className="font-mono font-bold text-primary">
                      {shipResult?.fee === 0 && shipResult.allowed && selectedAddress
                        ? 'Gratis Ongkir (Rp 0)'
                        : formatIDR(shipResult?.fee || 0)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}

          {/* 3. Payment Method Intersection */}
          <div className="bg-surface border border-border rounded-2xl p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-primary" />
                <span>3. Metode Pembayaran (Simulasi)</span>
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-secondary/15 text-secondary">
                Didukung semua toko
              </span>
            </div>

            {availablePaymentMethods.length === 0 ? (
              <p className="text-xs text-accent font-semibold">
                Tidak ada metode pembayaran yang sama-sama diterima oleh semua toko di keranjang Anda.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {availablePaymentMethods.map((m) => {
                  const active = effectivePayment === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedPayment(m.id)}
                      className={`p-3 rounded-xl border text-left text-xs font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-primary/10 border-primary text-primary'
                          : 'bg-surface-muted border-border text-ink hover:border-primary'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Summary Card */}
        <div className="lg:col-span-4 bg-surface border border-border rounded-2xl p-5 flex flex-col gap-4 sticky top-[76px]">
          <h2 className="text-sm font-bold text-ink border-b border-border pb-3">
            Ringkasan Pembayaran
          </h2>

          <div className="flex flex-col gap-2 text-xs">
            <div className="flex justify-between">
              <span className="text-ink-muted">Subtotal Kit ({shopGroups.length} Toko)</span>
              <span className="font-mono font-bold text-ink">{formatIDR(subtotalAll)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Ongkos Kirim</span>
              <span className="font-mono font-bold text-ink">{formatIDR(shippingAll)}</span>
            </div>
            <div className="h-[1px] bg-border my-1" />
            <div className="flex justify-between text-sm">
              <span className="font-bold text-ink">Total Tagihan</span>
              <span className="font-mono font-extrabold text-primary">{formatIDR(grandTotal)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting || hasBlockedItem || !selectedAddressId || !effectivePayment}
            onClick={handlePlaceOrder}
            className="w-full h-11 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-50 text-white text-xs font-bold cursor-pointer flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{submitting ? 'Membuat Pesanan...' : 'Buat Pesanan & Bayar'}</span>
          </button>

          <p className="text-[11px] text-ink-muted text-center">
            Dana ditampung oleh platform dan pesanan kedaluwarsa otomatis dalam 24 jam jika belum dibayar.
          </p>
        </div>
      </div>
    </div>
  );
}
