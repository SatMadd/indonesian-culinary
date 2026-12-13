import { requireApprovedShop } from '@/lib/auth/guards';
import ShopPaymentClient from './ShopPaymentClient';

export default async function ShopPaymentPage() {
  const { supabase, shop } = await requireApprovedShop();

  const { data: settings } = await supabase
    .from('shop_payment_settings')
    .select('*')
    .eq('shop_id', shop.id)
    .maybeSingle();

  return (
    <ShopPaymentClient
      initialMethods={
        settings?.accepted_methods || [
          'qris',
          'va_bca',
          'va_bni',
          'va_mandiri',
          'dana',
          'gopay',
          'ovo',
          'shopeepay',
        ]
      }
      initialBankName={settings?.payout_bank_name || ''}
      initialAccountNumber={settings?.payout_account_number || ''}
      initialAccountHolder={settings?.payout_account_holder || ''}
    />
  );
}
