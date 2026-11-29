import { authorize } from '@/lib/shop-authorization';
import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';
import { generateLocalAliases } from "@/lib/alias-utils";
import { getShopType } from '@/lib/shop-types';

export async function GET(request: Request) {
  try {
    const access = await authorize(request, new URL(request.url).searchParams.get('shopId'));
    if (access instanceof Response) return access;
    const db = await serverDb();
    const { searchParams } = new URL(request.url);
    const shopId = searchParams.get('shopId');
    const search = searchParams.get('q');

    if (!shopId) return NextResponse.json({ error: 'Shop ID required' }, { status: 400 });

    const q = db.collection("products").where("shopId", "==", shopId);
    const querySnapshot = await q.get();
    let products = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    if (search) {
      const s = search.toLowerCase();
      products = products.filter((p: any) => 
        (p.name && p.name.toLowerCase().includes(s)) ||
        (p.localName && p.localName.toLowerCase().includes(s)) ||
        (p.barcode && p.barcode.toLowerCase().includes(s)) ||
        (p.localAliases && p.localAliases.some((alias: string) => alias.toLowerCase().includes(s)))
      );
    }

    // Products with a sortOrder come first (ascending); the rest sort alphabetically.
    products.sort((a: any, b: any) => {
      const aHas = typeof a.sortOrder === 'number';
      const bHas = typeof b.sortOrder === 'number';
      if (aHas && bHas) return a.sortOrder - b.sortOrder;
      if (aHas) return -1;
      if (bHas) return 1;
      return (a.name || '').localeCompare(b.name || '');
    });

    return NextResponse.json(products);
  } catch (error: any) {
    console.error("GET /api/products error:", error);
    const msg = error?.code === 'permission-denied'
      ? 'Firestore Permission Denied. Check your Firebase security rules.'
      : 'Failed to fetch products';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json();
    const access = await authorize(request, data.shopId);
    if (access instanceof Response) return access;
    const db = await serverDb();
    if (!data.shopId || !data.name || !data.sellingPrice || !data.unit) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const shop = await db.collection('shops').doc(data.shopId).get();
    if (!shop.exists) return NextResponse.json({ error: 'Shop not found' }, { status: 404 });

    // Use manually provided aliases if available; otherwise, auto-generate via Gemini
    let aliases = data.localAliases;
    if (aliases === undefined) {
      aliases = await generateLocalAliases(data.name, data.localName || null);
    }

    const newProduct = {
      name: data.name,
      localName: data.localName || null,
      localAliases: (Array.isArray(aliases) && aliases.length > 0) ? aliases : null,
      barcode: data.barcode || null,
      price: parseFloat(data.sellingPrice || 0),
      costPrice: parseFloat(data.costPrice || 0),
      baseUnit: data.unit || "pc",
      baseQuantity: (data.unit === "g" || data.unit === "ml") ? 100 : 1,
      packetWeight: data.packetWeight ? parseFloat(data.packetWeight) : null,
      packetUnit: data.unit === 'pkt' ? data.packetUnit : null,
      category: data.category || null,
      imageUrl: data.imageUrl || null,
      shopType: getShopType(shop.data()!),
      shopId: data.shopId
    };
    
    const docRef = await db.collection("products").add(newProduct);
    const product = { id: docRef.id, ...newProduct };

    return NextResponse.json(product);
  } catch (error: any) {
    console.error("POST /api/products error:", error);
    const msg = error?.code === 'permission-denied'
      ? 'Firestore Permission Denied. Check your Firebase security rules.'
      : 'Failed to create product';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
