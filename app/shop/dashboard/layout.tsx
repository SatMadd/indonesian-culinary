import { redirect } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import ShopDashboardNav from '@/components/ShopDashboardNav';
import { getAuthContext } from '@/lib/auth/guards';
import type { Shop } from '@/types';
import { ShieldAlert } from 'lucide-react';

export default async function ShopDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { supabase, user } = await getAuthContext();

  if (!user) {
    redirect('/login?next=/shop/dashboard');
  }

  const { data: shopData } = await supabase
    .from('shops')
    .select('*')
    .eq('owner_id', user.id)
    .maybeSingle();

  const shop = shopData as Shop | null;

  if (!shop) {
    redirect(
      `/shop/status?notice=${encodeURIComponent(
        'Anda belum memiliki toko terdaftar. Silakan ajukan pendaftaran toko terlebih dahulu.',
      )}`,
    );
  }

  if (shop.status !== 'approved' && shop.status !== 'suspended') {
    const statusReasonMap: Record<string, string> = {
      pending: 'Toko Anda masih menunggu verifikasi admin.',
      rejected: `Pengajuan toko Anda ditolak${shop.rejection_reason ? `: ${shop.rejection_reason}` : '.'}`,
      closed: `Toko Anda telah ditutup${shop.closed_reason ? `: ${shop.closed_reason}` : '.'}`,
    };
    const msg =
      statusReasonMap[shop.status] ||
      `Toko Anda berstatus "${shop.status}" dan belum dapat mengakses Dashboard Toko.`;
    redirect(`/shop/status?notice=${encodeURIComponent(msg)}`);
  }

  const isSuspended = shop.status === 'suspended';

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <div className="w-full max-w-5xl mx-auto py-6 flex flex-col gap-6">
            {isSuspended && (
              <div className="p-4 rounded-2xl bg-accent/10 border border-accent/30 flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs">
                  <ShieldAlert className="w-5 h-5 text-accent flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-accent block">
                      Toko Anda Sedang Ditangguhkan (Mode Baca Saja)
                    </span>
                    <p className="text-ink-muted mt-0.5">
                      Alasan: {shop.suspension_reason || 'Peninjauan operasional admin.'} Produk Anda
                      disembunyikan dari katalog publik sampai admin mengaktifkan kembali toko ini.
                    </p>
                  </div>
                </div>
                <Link
                  href="/shop/status"
                  className="px-3 py-1.5 rounded-xl border border-accent/40 bg-surface text-accent text-xs font-bold hover:bg-accent/10"
                >
                  Lihat Info Banding
                </Link>
              </div>
            )}

            <ShopDashboardNav shopName={shop.name} />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
