import { redirect } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import type { Shop } from '@/types';
import ShopStatusClient from './ShopStatusClient';

export default async function ShopStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const { supabase, user } = await getAuthContext();
  if (!user) {
    redirect('/login?next=/shop/status');
  }

  const sp = await searchParams;
  const notice = sp.notice || '';

  const { data: shopData } = await supabase
    .from('shops')
    .select('*, shop_documents(*)')
    .eq('owner_id', user.id)
    .maybeSingle();

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <ShopStatusClient
            userId={user.id}
            shop={(shopData as Shop | null) ?? null}
            notice={notice}
          />
        </main>
      </div>
    </div>
  );
}
