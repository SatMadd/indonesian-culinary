import Link from 'next/link';
import { requireApprovedShop } from '@/lib/auth/guards';
import type { Recipe } from '@/types';
import { ChefHat, Plus } from 'lucide-react';

export default async function ShopRecipesPage() {
  const { supabase, user } = await requireApprovedShop();

  const { data: recipes } = await supabase
    .from('recipes_db')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  const list = (recipes as Recipe[]) ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Resep Saya ({list.length})</h2>
          <p className="text-xs text-ink-muted">
            Ajukan resep kuliner Nusantara baru. Setelah disetujui admin, resep dapat dijadikan produk meal-kit.
          </p>
        </div>
        <Link
          href="/write"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
        >
          <Plus className="w-4 h-4" />
          <span>Tulis Resep Baru</span>
        </Link>
      </div>

      {list.length === 0 ? (
        <div className="bg-surface border border-border rounded-2xl p-10 text-center flex flex-col items-center gap-3">
          <ChefHat className="w-10 h-10 text-ink-muted" />
          <p className="text-sm font-bold text-ink">Belum Ada Resep yang Dikirim</p>
          <Link
            href="/write"
            className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold"
          >
            Mulai Tulis Resep
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {list.map((r) => (
            <div
              key={r.id}
              className="bg-surface border border-border rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      r.status === 'approved'
                        ? 'bg-primary/15 text-primary'
                        : r.status === 'rejected'
                        ? 'bg-accent/15 text-accent'
                        : 'bg-secondary/15 text-secondary'
                    }`}
                  >
                    {r.status}
                  </span>
                  <span className="text-[11px] text-ink-muted">Khas {r.region}</span>
                </div>
                <h3 className="text-sm font-bold text-ink mt-1">{r.title}</h3>
                {r.rejection_reason && (
                  <p className="text-xs text-accent mt-0.5">Alasan: {r.rejection_reason}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {r.status === 'approved' && (
                  <Link
                    href={`/recipes/${r.slug}`}
                    className="px-3 py-1.5 rounded-lg border border-border text-xs font-bold text-ink hover:border-primary"
                  >
                    Lihat Resep
                  </Link>
                )}
                <Link
                  href={`/write?edit=${r.slug}`}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs font-bold text-ink-muted hover:text-ink"
                >
                  Edit
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
