import { authorize } from '@/lib/shop-authorization';
/**
 * /api/shops/[shopId]
 * ─────────────────────────────────────────────────────────────────────────────
 * Per-shop REST endpoint. This is the multi-tenant replacement for /api/shop.
 *
 * Architecture:
 *   - shopId comes from the URL, not from env or a global singleton.
 *   - Each shop is a separate Firestore document — O(1) lookup.
 *   - When auth is added, add a check here: verify the authenticated user
 *     owns this shopId before returning data.
 *
 * GET  /api/shops/[shopId]        — fetch shop by ID
 * PUT  /api/shops/[shopId]        — update shop (name, mobile, address)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';
import type { Shop } from '@/types';
import { isShopType, shopTypeName } from '@/lib/shop-types';

function generateQrCodeId(): string {
  return Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
}

type Params = { params: Promise<{ shopId: string }> };

export async function GET(_req: Request, { params }: Params) {
  try {
    const access = await authorize(_req, (await params).shopId);
    if (access instanceof Response) return access;
    const db = await serverDb();
    const { shopId } = await params;
    if (!shopId) {
      return NextResponse.json({ error: 'Shop ID required' }, { status: 400 });
    }

    const shopDoc = await db.collection('shops').doc(shopId).get();
    if (!shopDoc.exists) {
      return NextResponse.json({ error: 'Shop not found' }, { status: 404 });
    }

    const data = shopDoc.data() as Omit<Shop, 'id'>;

    // Backfill qrCodeId if missing — happens for shops created before this field existed
    if (!data.qrCodeId) {
      const qrCodeId = generateQrCodeId();
      await db.collection('shops').doc(shopId).update({ qrCodeId });
      data.qrCodeId = qrCodeId;
    }

    const shop: Shop = { id: shopDoc.id, ...data };
    return NextResponse.json(shop);
  } catch (error: any) {
    console.error('GET /api/shops/[shopId] error:', error);
    const msg = error?.code === 'permission-denied'
      ? 'Firestore Permission Denied. Check your Firebase security rules.'
      : 'Failed to fetch shop';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: Params) {
  try {
    const { shopId } = await params;
    if (!shopId) {
      return NextResponse.json({ error: 'Shop ID required' }, { status: 400 });
    }

    const data = await request.json();
    const access = await authorize(request, (await params).shopId);
    if (access instanceof Response) return access;
    const db = await serverDb();

    if (data.shopType !== undefined && !isShopType(data.shopType)) {
      return NextResponse.json({ error: 'Invalid shop category' }, { status: 400 });
    }
    for (const field of ['name', 'mobile', 'address']) {
      if (data[field] !== undefined && (typeof data[field] !== 'string' || (field !== 'address' && !data[field].trim()))) {
        return NextResponse.json({ error: `Invalid ${field}` }, { status: 400 });
      }
    }

    // TODO: When auth is added, verify request.user.uid owns this shopId

    const shopDoc = await db.collection('shops').doc(shopId).get();
    if (!shopDoc.exists) {
      return NextResponse.json({ error: 'Shop not found' }, { status: 404 });
    }

    const existing = shopDoc.data() as Omit<Shop, 'id'>;

    // Backfill qrCodeId if the shop was created before this field was introduced
    const qrCodeId =
      existing.qrCodeId ||
      Math.random().toString(36).substring(2, 10) + Date.now().toString(36);

    const updateData: Partial<Omit<Shop, 'id'>> & { qrCodeId: string } = {
      qrCodeId,
    };
    if (data.name !== undefined) updateData.name = data.name.trim();
    if (data.mobile !== undefined) updateData.mobile = data.mobile.trim();
    if (data.address !== undefined) updateData.address = data.address.trim();
    if (isShopType(data.shopType)) {
      updateData.shopType = data.shopType;
      updateData.businessType = { name: shopTypeName(data.shopType) };
    }
    if (data.catalogSetupComplete === true) updateData.catalogSetupComplete = true;

    // Persist logoUrl if provided (Firebase Storage URL)
    if (typeof data.logoUrl === 'string' || data.logoUrl === null) {
      updateData.logoUrl = data.logoUrl;
    }

    await db.collection('shops').doc(shopId).update(updateData);
    const updated: Shop = { id: shopId, ...existing, ...updateData };
    return NextResponse.json(updated);
  } catch (error: any) {
    console.error('PUT /api/shops/[shopId] error:', error);
    const msg = error?.code === 'permission-denied'
      ? 'Firestore Permission Denied. Check your Firebase security rules.'
      : 'Failed to update shop';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
