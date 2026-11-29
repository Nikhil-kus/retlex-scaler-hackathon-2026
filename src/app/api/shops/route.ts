import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';
import { shopIdentity, denied } from '@/lib/shop-authorization';
import type { Shop } from '@/types';
import { isShopType, shopTypeName } from '@/lib/shop-types';

export async function GET(request: Request) {
  const identity = await shopIdentity(request);
  if (identity instanceof Response) return identity;
  const shop = await (await serverDb()).collection('shops').doc(identity.shopId).get();
  if (!shop.exists) return NextResponse.json([]);
  if (shop.data()?.ownerUid !== identity.uid) return denied();
  return NextResponse.json([{ ...shop.data(), id: shop.id }]);
}

export async function POST(request: Request) {
  try {
    const identity = await shopIdentity(request);
    if (identity instanceof Response) return identity;
    const data = await request.json();
    if (data.shopId !== undefined && data.shopId !== identity.shopId) return denied();

    if (typeof data.name !== 'string' || !data.name.trim() || typeof data.mobile !== 'string' || !data.mobile.trim()) {
      return NextResponse.json({ error: 'Name and mobile are required' }, { status: 400 });
    }

    if (!isShopType(data.shopType)) {
      return NextResponse.json({ error: 'Choose Kirana, Tent House or Electronics.' }, { status: 400 });
    }
    if (data.address !== undefined && typeof data.address !== 'string') {
      return NextResponse.json({ error: 'Address must be text' }, { status: 400 });
    }

    // Generate a permanent QR code ID for the customer-facing bill page
    const qrCodeId =
      Math.random().toString(36).substring(2, 10) +
      Date.now().toString(36);

    const newShop = {
      name: data.name.trim(),
      mobile: data.mobile.trim(),
      address: (data.address || '').trim(),
      shopType: data.shopType,
      businessType: { name: shopTypeName(data.shopType) },
      catalogSetupComplete: false,
      qrCodeId,
      createdAt: new Date().toISOString(),
    };

    const db = await serverDb();
    const docRef = db.collection('shops').doc(identity.shopId);
    const created = await db.runTransaction(async tx => {
      if ((await tx.get(docRef)).exists) return false;
      tx.set(docRef, { ...newShop, ownerUid: identity.uid });
      return true;
    });
    if (!created) return NextResponse.json({ error: 'Shop already exists' }, { status: 409 });
    const shop: Shop = { id: docRef.id, ...newShop };
    return NextResponse.json(shop, { status: 201 });
  } catch (error) {
    console.error('POST /api/shops error:', error);
    return NextResponse.json({ error: 'Failed to create shop' }, { status: 500 });
  }
}
