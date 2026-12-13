'use client';

import { formatIDR } from '@/lib/format';

export interface ChartPoint {
  label: string;
  value: number;
  secondaryValue?: number;
}

export function RevenueTrendChart({
  data,
  emptyText = 'Belum ada data transaksi pada rentang tanggal ini.',
}: {
  data: ChartPoint[];
  emptyText?: string;
}) {
  if (data.length === 0) {
    return <p className="text-xs text-ink-muted py-10 text-center">{emptyText}</p>;
  }

  const maxVal = Math.max(1, ...data.map((d) => d.value));
  const width = 640;
  const height = 220;
  const padX = 28;
  const padY = 24;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const coords = data.map((d, i) => {
    const x = data.length === 1 ? padX + plotW / 2 : padX + (i / (data.length - 1)) * plotW;
    const y = padY + plotH - (d.value / maxVal) * plotH;
    return { x, y, ...d };
  });

  const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const areaPath =
    coords.length > 0
      ? `M ${coords[0].x},${padY + plotH} L ${coords.map((c) => `${c.x},${c.y}`).join(' L ')} L ${coords[coords.length - 1].x},${padY + plotH} Z`
      : '';

  return (
    <div className="w-full flex flex-col gap-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-52 overflow-visible">
        <line x1={padX} y1={padY + plotH} x2={width - padX} y2={padY + plotH} stroke="var(--border)" strokeWidth="1" />
        <line x1={padX} y1={padY + plotH / 2} x2={width - padX} y2={padY + plotH / 2} stroke="var(--border)" strokeDasharray="4 4" strokeWidth="1" />
        {areaPath && <path d={areaPath} fill="var(--primary)" opacity="0.12" />}
        {coords.length > 1 && (
          <polyline fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinejoin="round" points={polyline} />
        )}
        {coords.map((c, idx) => (
          <g key={`${c.label}-${idx}`}>
            <circle cx={c.x} cy={c.y} r="4" fill="var(--primary)" />
            <title>{`${c.label}: ${formatIDR(c.value)}`}</title>
          </g>
        ))}
      </svg>
      <div className="flex items-center justify-between text-[10px] font-mono text-ink-muted px-2">
        <span>{data[0]?.label}</span>
        <span>Puncak: {formatIDR(maxVal)}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  );
}

export function HorizontalBarChart({
  data,
  isCurrency = true,
  emptyText = 'Belum ada data.',
}: {
  data: ChartPoint[];
  isCurrency?: boolean;
  emptyText?: string;
}) {
  if (data.length === 0) {
    return <p className="text-xs text-ink-muted py-8 text-center">{emptyText}</p>;
  }

  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <div className="flex flex-col gap-3">
      {data.map((item, idx) => {
        const pct = Math.max(4, Math.round((item.value / maxVal) * 100));
        return (
          <div key={`${item.label}-${idx}`} className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-ink truncate pr-2">{item.label}</span>
              <span className="font-mono font-bold text-primary flex-shrink-0">
                {isCurrency ? formatIDR(item.value) : item.value}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-surface-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
