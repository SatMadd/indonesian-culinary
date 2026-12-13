import { requireApprovedShop } from '@/lib/auth/guards';
import type { PayoutLedgerEntry, PayoutRequest } from '@/types';
import ShopEarningsClient from './ShopEarningsClient';

export default async function ShopEarningsPage() {
  const { supabase, shop } = await requireApprovedShop();

  const [{ data: ledger }, { data: payouts }, { data: paySettings }] = await Promise.all([
    supabase
      .from('payout_ledger')
      .select('*')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false }),
    supabase
      .from('payouts')
      .select('*')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false }),
    supabase
      .from('shop_payment_settings')
      .select('payout_bank_name, payout_account_number, payout_account_holder')
      .eq('shop_id', shop.id)
      .maybeSingle(),
  ]);

  return (
    <ShopEarningsClient
      ledger={(ledger as PayoutLedgerEntry[]) ?? []}
      payouts={(payouts as PayoutRequest[]) ?? []}
      bankInfo={paySettings ?? null}
    />
  );
}
