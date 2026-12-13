import { redirect } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import type { Shop } from '@/types';
import ShopRegisterClient from './ShopRegisterClient';

export default async function ShopRegisterPage() {
  const { supabase, user } = await getAuthContext();

  if (!user) {
    redirect('/login?next=/shop/register');
  }

  const { data: existingShop } = await supabase
    .from('shops')
    .select('*, shop_documents(*)')
    .eq('owner_id', user.id)
    .maybeSingle();

  if (
    existingShop &&
    (existingShop.status === 'pending' ||
      existingShop.status === 'approved' ||
      existingShop.status === 'suspended')
  ) {
    redirect('/shop/status');
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <ShopRegisterClient
            userId={user.id}
            userEmail={user.email ?? ''}
            existingShop={(existingShop as Shop | null) ?? null}
          />
        </main>
      </div>
    </div>
  );
}
