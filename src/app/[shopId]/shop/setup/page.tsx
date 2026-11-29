/**
 * /[shopId]/shop/setup
 * Multi-tenant shop setup page.
 */
'use client';

import { useShop } from '@/lib/shop-context';
import ShopSetupContent from '@/components/pages/ShopSetupContent';

export default function ShopSetupPage() {
  const { shop, shopId, loading, error, refreshShop } = useShop();

  if (loading && shop?.id !== shopId) {
    return <div className="flex min-h-full items-center justify-center bg-slate-50 p-4 text-sm text-slate-700" role="status">Loading shop setup…</div>;
  }
  if (error || !shop || shop.id !== shopId) {
    return <div className="flex min-h-full items-center justify-center bg-slate-50 p-4 text-sm text-rose-700" role="alert">{error || 'Shop not found.'}</div>;
  }

  return <ShopSetupContent key={shopId} shop={shop} shopId={shopId} onSaved={refreshShop} />;
}
