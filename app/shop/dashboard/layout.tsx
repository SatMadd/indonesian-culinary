import { redirect } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import ShopDashboardNav from '@/components/ShopDashboardNav';
import { getAuthContext } from '@/lib/auth/guards';

export default async function ShopDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { supabase, user, profile } = await getAuthContext();

  if (!user) {
    redirect('/login?next=/shop/dashboard');
  }

  if (profile?.role !== 'shop_owner' && profile?.role !== 'admin') {
    redirect('/shop/register');
  }

  const { data: shop } = await supabase
    .from('shops')
    .select('id, name, status')
    .eq('owner_id', user.id)
    .maybeSingle();

  if (!shop || shop.status !== 'approved') {
    redirect('/shop/register');
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <div className="w-full max-w-5xl mx-auto py-6 flex flex-col gap-6">
            <ShopDashboardNav shopName={shop.name} />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
