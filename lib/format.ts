const idrFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

export function formatIDR(amount: number): string {
  if (!Number.isFinite(amount)) return idrFormatter.format(0);
  return idrFormatter.format(Math.round(amount));
}

export function getDefaultAnalyticsDateRange(days = 30): { fromDate: string; toDate: string } {
  const now = new Date();
  const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return {
    fromDate: from.toISOString().slice(0, 10),
    toDate: now.toISOString().slice(0, 10),
  };
}

export function slugify(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface ParsedIngredient {
  name: string;
  quantity: number | null;
  unit: string | null;
  notes: string | null;
  raw: string;
}

const UNIT_PATTERN =
  /^([0-9]+(?:\.[0-9]+|\/[0-9]+)?)\s*(gram|gr|g|kg|ml|liter|l|sdm|sdt|siung|butir|buah|batang|lembar|cm|ekor|potong|ikat|bungkus|sachet|genggam|mangkok|gelas|keping|papan|ruas)\b\.?\s+(.+)$/i;

export function parseIngredientLine(rawLine: string): ParsedIngredient {
  const cleaned = rawLine.trim();
  if (!cleaned) {
    return { name: '', quantity: null, unit: null, notes: null, raw: rawLine };
  }

  const match = cleaned.match(UNIT_PATTERN);
  if (match) {
    const qtyRaw = match[1];
    const unit = match[2].toLowerCase();
    let rest = match[3].trim();
    let notes: string | null = null;

    let quantity: number | null = null;
    if (qtyRaw.includes('/')) {
      const [num, den] = qtyRaw.split('/').map(Number);
      if (den && Number.isFinite(num / den)) {
        quantity = Math.round((num / den) * 1000) / 1000;
      }
    } else {
      const parsed = Number(qtyRaw);
      if (Number.isFinite(parsed)) quantity = parsed;
    }

    const commaIndex = rest.indexOf(',');
    if (commaIndex > 0) {
      notes = rest.slice(commaIndex + 1).trim() || null;
      rest = rest.slice(0, commaIndex).trim();
    }

    return {
      name: (rest || cleaned).toLowerCase(),
      quantity,
      unit,
      notes,
      raw: cleaned,
    };
  }

  return {
    name: cleaned.slice(0, 120).toLowerCase(),
    quantity: null,
    unit: null,
    notes: cleaned,
    raw: cleaned,
  };
}
