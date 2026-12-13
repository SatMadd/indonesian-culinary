import { COURIER_OPTIONS, PROVINCE_TO_ISLAND, type CourierCode } from '@/lib/constants/indonesia';

export type ShippingZone = 'same_city' | 'same_province' | 'same_island' | 'different_island';

export function normalizeLocation(value: string): string {
  return value
    .toLowerCase()
    .replace(/^(kota|kabupaten|kab\.?)\s+/i, '')
    .trim();
}

export function isSameCity(cityA: string, provinceA: string, cityB: string, provinceB: string): boolean {
  return (
    normalizeLocation(cityA) !== '' &&
    normalizeLocation(cityA) === normalizeLocation(cityB) &&
    provinceA.trim().toLowerCase() === provinceB.trim().toLowerCase()
  );
}

export function getShippingZone(
  originCity: string,
  originProvince: string,
  destCity: string,
  destProvince: string,
): ShippingZone {
  if (isSameCity(originCity, originProvince, destCity, destProvince)) {
    return 'same_city';
  }
  if (originProvince.trim().toLowerCase() === destProvince.trim().toLowerCase()) {
    return 'same_province';
  }
  const originIsland = PROVINCE_TO_ISLAND[originProvince] || 'OtherOrigin';
  const destIsland = PROVINCE_TO_ISLAND[destProvince] || 'OtherDest';
  if (originIsland === destIsland) {
    return 'same_island';
  }
  return 'different_island';
}

const ZONE_MULTIPLIER: Record<ShippingZone, number> = {
  same_city: 1.0,
  same_province: 1.35,
  same_island: 1.75,
  different_island: 2.6,
};

export function calculateDomesticShippingFee(params: {
  courier: CourierCode;
  originCity: string;
  originProvince: string;
  destCity: string;
  destProvince: string;
  totalWeightGram: number;
  subtotal: number;
  freeShippingMin?: number | null;
}): { fee: number; zone: ShippingZone; allowed: boolean; reason?: string } {
  const courierInfo = COURIER_OPTIONS.find((c) => c.id === params.courier);
  if (!courierInfo) {
    return { fee: 0, zone: 'different_island', allowed: false, reason: 'Kurir tidak valid' };
  }

  const zone = getShippingZone(
    params.originCity,
    params.originProvince,
    params.destCity,
    params.destProvince,
  );

  if (courierInfo.sameCityOnly && zone !== 'same_city') {
    return {
      fee: 0,
      zone,
      allowed: false,
      reason: `${courierInfo.label} hanya tersedia untuk pengiriman dalam kota yang sama`,
    };
  }

  if (params.freeShippingMin && params.freeShippingMin > 0 && params.subtotal >= params.freeShippingMin && !courierInfo.sameCityOnly) {
    return { fee: 0, zone, allowed: true };
  }

  const weightKg = Math.max(1, Math.ceil(params.totalWeightGram / 1000));
  const multiplier = ZONE_MULTIPLIER[zone];
  const rawFee = Math.round((courierInfo.baseFee * multiplier + weightKg * courierInfo.perKg * multiplier) / 500) * 500;

  return { fee: rawFee, zone, allowed: true };
}
