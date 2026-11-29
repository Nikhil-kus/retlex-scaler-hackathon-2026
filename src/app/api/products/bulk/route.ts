import { authorize } from '@/lib/shop-authorization';
import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';

export async function POST(request: Request) {
  try {
    const { shopId, items, businessTypeId } = await request.json();
    const access = await authorize(request, shopId);
    if (access instanceof Response) return access;
    const db = await serverDb();
    
    if (!shopId || !items || !Array.isArray(items)) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    if (items.some((item: { shopId?: string }) => item.shopId !== undefined && item.shopId !== shopId))
      return NextResponse.json({ error: 'Mixed shop request' }, { status: 403 });
    // Optional: update the shop's business type if provided
    if (businessTypeId) {
      await db.collection("shops").doc(shopId).update({ businessTypeId });
    }

    const createdItems = [];
    for (const item of items) {
      // Check if it already exists
      const q = db.collection("products").where("shopId", "==", shopId).where("name", "==", item.name);
      const existing = await q.get();

      if (existing.empty) {
        const prodData = {
          shopId,
          name: item.name,
          baseUnit: item.baseUnit,
          baseQuantity: 1, // Default for templates, users can edit later if kirana, but strict 1 for tent house
          price: 0, // Default to 0, owner must update
          costPrice: 0,
        };
        const docRef = await db.collection("products").add(prodData);
        createdItems.push({ id: docRef.id, ...prodData });
      }
    }

    return NextResponse.json({ success: true, count: createdItems.length });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Failed to copy items' }, { status: 500 });
  }
}
