import { requireShopAccess } from '@/lib/auth/guards';
import ShopSettingsClient, { type ClosureEligibility } from './ShopSettingsClient';

export default async function ShopSettingsPage() {
  const { supabase, shop, isSuspended } = await requireShopAccess();

  const { data: eligData } = await supabase.rpc('get_shop_closure_eligibility', {
    p_shop_id: shop.id,
  });

  const eligibility: ClosureEligibility = (eligData as ClosureEligibility | null) ?? {
    can_close: true,
    close_blockers: [],
    can_delete_permanently: false,
    history_counts: { orders: 0, payout_ledger: 0, reviews: 0 },
  };

  return (
    <ShopSettingsClient
      shop={shop}
      isSuspended={isSuspended}
      closureEligibility={eligibility}
    />
  );
}
