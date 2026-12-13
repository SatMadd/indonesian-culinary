import { requireApprovedShop } from '@/lib/auth/guards';
import ShopSettingsClient from './ShopSettingsClient';

export default async function ShopSettingsPage() {
  const { shop } = await requireApprovedShop();
  return <ShopSettingsClient shop={shop} />;
}
