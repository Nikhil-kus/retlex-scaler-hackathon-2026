
import { serverDb } from '@/lib/server-db';
export const dynamic = 'force-dynamic';
import { Store } from 'lucide-react';
import { getBillLabel } from '@/lib/bill-utils';
import CustomerQRClient from './CustomerQRClient';

export default async function CustomerQRPage({ params }: { params: Promise<{ shopId: string }> }) {
  const db = await serverDb();
  const { shopId } = await params;
  const shopQuery = db.collection("shops").where("qrCodeId", "==", shopId);
  const shopSnapshot = await shopQuery.get();
  const shop = shopSnapshot.empty ? null : { id: shopSnapshot.docs[0].id, ...shopSnapshot.docs[0].data() } as any;

  if (!shop) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <Store className="h-16 w-16 text-slate-300 mb-4" />
        <h1 className="text-2xl font-bold text-slate-800">Shop Not Found</h1>
        <p className="text-slate-500 mt-2">The QR code you scanned is invalid.</p>
      </div>
    );
  }

  const recentBills: never[] = [];

  return (
    <CustomerQRClient
      shop={{ id: shop.id, name: shop.name, address: shop.address || '' }}
      recentBills={recentBills}
      shopId={shop.id}
    />
  );
}
