'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default function GlobalAppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Application error boundary:', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-8 text-center flex flex-col items-center gap-4">
        <div className="w-12 h-12 rounded-full bg-accent/15 text-accent flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-semibold font-display text-ink">Terjadi Kesalahan Sistem</h1>
        <p className="text-xs text-ink-muted leading-relaxed">
          Maaf, halaman mengalami gangguan sementara. Anda dapat mencoba memuat ulang atau kembali ke beranda.
        </p>
        <div className="flex items-center gap-3 mt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Coba Lagi</span>
          </button>
          <Link
            href="/"
            className="px-4 py-2 rounded-xl border border-border bg-surface-muted text-xs font-bold text-ink"
          >
            Ke Beranda
          </Link>
        </div>
      </div>
    </div>
  );
}
