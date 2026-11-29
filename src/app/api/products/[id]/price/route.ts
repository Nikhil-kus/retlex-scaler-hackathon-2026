import { authorize } from '@/lib/shop-authorization';
import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const data = await request.json();
    const access = await authorize(request, data.shopId, { collection: 'products', id: (await params).id });
    if (access instanceof Response) return access;
    const db = await serverDb();
    const { id } = await params;
    
    // Only update price fields - much faster than full update
    const updateData = {
      price: parseFloat(data.sellingPrice || 0),
      costPrice: parseFloat(data.costPrice || 0),
    };
    
    await db.collection("products").doc(id).update(updateData);
    
    return NextResponse.json({ id, ...updateData });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update price' }, { status: 500 });
  }
}
