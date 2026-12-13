import { notFound, redirect } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { getAuthContext } from '@/lib/auth/guards';
import PaymentClient from './PaymentClient';

export default async function PaymentPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;
  const { supabase, user } = await getAuthContext();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/payment/${orderId}`)}`);
  }

  const [{ data: order }, { data: payment }] = await Promise.all([
    supabase.from('orders').select('*').eq('id', orderId).eq('user_id', user.id).maybeSingle(),
    supabase.from('payments').select('*').eq('order_id', orderId).maybeSingle(),
  ]);

  if (!order) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-bg font-sans flex flex-col transition-colors">
      <Navbar />
      <div className="flex flex-1 pt-[56px]">
        <Sidebar />
        <main className="flex-1 min-w-0 md:pl-[175px] px-6 md:px-8 bg-bg">
          <PaymentClient order={order} payment={payment} />
        </main>
      </div>
    </div>
  );
}
