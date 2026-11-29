import { authorize } from '@/lib/shop-authorization';
/**
 * POST /api/products/ingest/confirm
 * ─────────────────────────────────────────────────────────────────────────────
 * Saves reviewed + confirmed products to:
 *   1. `products` collection (shopId-scoped)
 *   2. `globalCatalog` collection (shared, if not already present)
 *
 * Body: { shopId, products: ConfirmedProduct[] }
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';
import { generateLocalAliases } from '@/lib/alias-utils';

interface ConfirmedProduct {
  name: string;
  localName?: string;
  brand?: string;
  variant?: string;
  category?: string;
  price?: number;
  costPrice?: number;
  baseUnit?: string;
  baseQuantity?: number;
  imageUrl?: string;
  globalCatalogId?: string;
}

export async function POST(request: Request) {
  try {
    const { shopId, products } = await request.json();
    const access = await authorize(request, shopId);
    if (access instanceof Response) return access;
    const db = await serverDb();

    if (!shopId || !Array.isArray(products) || products.length === 0) {
      return NextResponse.json({ error: 'Missing shopId or products' }, { status: 400 });
    }

    if (products.some((item: { shopId?: string }) => item.shopId !== undefined && item.shopId !== shopId))
      return NextResponse.json({ error: 'Mixed shop request' }, { status: 403 });
    // Fetch existing shop product names to prevent duplicates
    const existingSnap = await db.collection('products').where('shopId', '==', shopId).get();
    const existingNames = new Set(
      existingSnap.docs.map(d => ((d.data() as any).name || '').toLowerCase().trim())
    );

    const saved: string[] = [];
    const skipped: string[] = [];
    const errors: string[] = [];

    for (const product of products as ConfirmedProduct[]) {
      const name = (product.name || '').trim();
      if (!name) continue;

      const nameKey = name.toLowerCase();

      // Skip duplicates
      if (existingNames.has(nameKey)) {
        skipped.push(name);
        continue;
      }

      try {
        const baseUnit = product.baseUnit || 'pc';
        const isWeight = ['g', 'ml'].includes(baseUnit);

        // Generate aliases using Gemini
        const aliases = await generateLocalAliases(name, product.localName || null);

        const productDoc = {
          name,
          localName: product.localName || null,
          localAliases: aliases.length > 0 ? aliases : null,
          brand: product.brand || null,
          variant: product.variant || null,
          category: product.category || 'Other',
          price: Number(product.price) || 0,
          costPrice: Number(product.costPrice) || 0,
          baseUnit,
          baseQuantity: product.baseQuantity ?? (isWeight ? 100 : 1),
          packetWeight: null,
          packetUnit: null,
          imageUrl: product.imageUrl || null,
          shopId,
          createdAt: new Date().toISOString(),
          source: 'image_ingest',
        };

        // Save to shop products
        await db.collection('products').add(productDoc);
        saved.push(name);
        existingNames.add(nameKey); // prevent duplicates within same batch

      } catch (err: any) {
        console.error(`Failed to save product "${name}":`, err);
        errors.push(name);
      }
    }

    return NextResponse.json({
      success: true,
      saved: saved.length,
      skipped: skipped.length,
      errors: errors.length,
      savedNames: saved,
      skippedNames: skipped,
      errorNames: errors,
    });

  } catch (error: any) {
    console.error('Ingest confirm error:', error);
    return NextResponse.json({ error: error.message || 'Failed to save products' }, { status: 500 });
  }
}
