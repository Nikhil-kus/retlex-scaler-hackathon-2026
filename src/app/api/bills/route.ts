import { createBill } from '@/lib/create-bill';
import { authorize } from '@/lib/shop-authorization';
import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';

export async function POST(request: Request) {
  const data = await request.json();
  const access = await authorize(request, data.shopId);
  if (access instanceof Response) return access;
  const ids = Array.isArray(data.items) ? data.items.map((item: { productId?: string }) => item.productId).filter(Boolean) : [];
  for (const id of ids) {
    const item = await authorize(request, access.shopId, { collection: 'products', id });
    if (item instanceof Response) return item;
  }
  return createBill(data, request.headers.get('Idempotency-Key'));
}

export async function GET(request: Request) {
  try {
    const access = await authorize(request, new URL(request.url).searchParams.get('shopId'));
    if (access instanceof Response) return access;
    const db = await serverDb();
    const { searchParams } = new URL(request.url);
    const shopId = searchParams.get('shopId');
    if (!shopId) return NextResponse.json({ error: 'Shop ID required' }, { status: 400 });

    try {
      // Try with orderBy first (requires Firestore index)
      const q = db.collection("bills").where("shopId", "==", shopId).orderBy("date", "desc");
      const querySnapshot = await q.get();
      const bills = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      return NextResponse.json(bills);
    } catch (indexError) {
      const failure = indexError as { code?: string; message?: string };
      // If index error, fall back to client-side sorting
      if (failure.code === 'failed-precondition' || failure.message?.includes('index')) {
        const q = db.collection("bills").where("shopId", "==", shopId);
        const querySnapshot = await q.get();
        const bills = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as (import('firebase-admin/firestore').DocumentData & { id: string })[];
        
        // Sort by createdAt (ISO string) in descending order
        bills.sort((a, b) => {
          const dateA = new Date(a.createdAt || 0).getTime();
          const dateB = new Date(b.createdAt || 0).getTime();
          return dateB - dateA;
        });
        
        return NextResponse.json(bills);
      }
      throw indexError;
    }
  } catch (error) {
    console.error('Bills fetch error:', error);
    return NextResponse.json({ error: 'Failed to fetch bills' }, { status: 500 });
  }
}
