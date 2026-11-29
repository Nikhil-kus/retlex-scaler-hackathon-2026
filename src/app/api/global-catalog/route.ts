import { authorize } from '@/lib/shop-authorization';
import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';
import { STARTER_CATALOG } from '@/lib/starter-catalog';
import { getShopType, isShopType } from '@/lib/shop-types';
import { mergeCatalog, type StoredCatalogItem } from '@/lib/catalog-utils';

export async function GET(request: Request) {
  try {
    const access = await authorize(request, new URL(request.url).searchParams.get('shopId') ?? undefined);
    if (access instanceof Response) return access;
    const db = await serverDb();
    const params = new URL(request.url).searchParams;
    const shopId = params.get('shopId');
    const requestedType = params.get('shopType');
    if (requestedType && !isShopType(requestedType)) return NextResponse.json({ error: 'Invalid shop category' }, { status: 400 });
    let type = isShopType(requestedType) ? requestedType : 'kirana' as const;
    if (shopId) {
      const shop = await db.collection('shops').doc(shopId).get();
      if (!shop.exists) return NextResponse.json({ error: 'Shop not found' }, { status: 404 });
      type = getShopType(shop.data()!);
    }
    const shopTypes = new Map([[access.shopId, type]]);
    const [globalSnap, productsSnap] = await Promise.all([
      db.collection('globalCatalog').get(),
      db.collection('products').where('shopId', '==', access.shopId).get(),
    ]);
    const items: StoredCatalogItem[] = [
      ...STARTER_CATALOG,
      ...globalSnap.docs.filter(d => !d.data().sourceShopId || d.data().sourceShopId === access.shopId).map(d => ({ ...d.data(), id: d.id, name: d.data().name || '' })),
      ...productsSnap.docs.map(d => ({ ...d.data(), id: `shop_${d.id}`, name: d.data().name || '' })),
    ];
    return NextResponse.json(mergeCatalog(items, type, shopTypes));
  } catch (error) {
    console.error('GET /api/global-catalog error:', error);
    return NextResponse.json({ error: 'Failed to fetch catalog. Please try again.' }, { status: 500 });
  }
}
