import { calculateOrderLine, OrderValidationError } from '@/lib/order-calculation';

import { serverDb } from '@/lib/server-db';
import { documentId } from '@/lib/shop-authorization';
import { createBill } from '@/lib/create-bill';

const publicShop = (id: string, data: import('firebase-admin/firestore').DocumentData) => ({
  id, name: data.name, address: data.address || '', mobile: data.mobile || '', shopType: data.shopType,
  businessType: data.businessType, logoUrl: data.logoUrl || null,
});
const publicProduct = (id: string, data: import('firebase-admin/firestore').DocumentData) => Object.fromEntries(
  ['name', 'localName', 'imageUrl', 'category', 'baseUnit', 'baseQuantity', 'packetWeight', 'packetUnit', 'price', 'localAliases', 'shopId']
    .map(key => [key, data[key] ?? null]).concat([['id', id]])
);
type Context = { params: Promise<{ shopId: string }> };
export async function GET(request: Request, { params }: Context) {
  const { shopId } = await params;
  if (!documentId(shopId)) return Response.json({ error: 'Invalid shop' }, { status: 400 });
  const db = await serverDb();
  const shop = await db.collection('shops').doc(shopId).get();
  if (!shop.exists) return Response.json({ error: 'Shop not found' }, { status: 404 });
  if (new URL(request.url).searchParams.get('catalog') === '1') {
    const products = await db.collection('products').where('shopId', '==', shopId).get();
    return Response.json(products.docs.map(p => publicProduct(p.id, p.data())), { headers: { 'Cache-Control': 'no-store' } });
  }
  return Response.json(publicShop(shop.id, shop.data()!), { headers: { 'Cache-Control': 'no-store' } });
}
export async function POST(request: Request, { params }: Context) {
  const { shopId } = await params;
  if (!documentId(shopId)) return Response.json({ error: 'Invalid shop' }, { status: 400 });
  const body = await request.json();
  if ((body.shopId && body.shopId !== shopId) || !Array.isArray(body.items) || !body.items.length || body.items.length > 100)
    return Response.json({ error: 'Invalid order' }, { status: 400 });
  const db = await serverDb();
  const items = [];
  for (const item of body.items) {
    if (!item || typeof item !== 'object' || !documentId(item.productId) || typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 10000)
      return Response.json({ error: 'Choose a catalog product and quantity' }, { status: 400 });
    const product = await db.collection('products').doc(item.productId).get();
    if (product.data()?.shopId !== shopId) return Response.json({ error: 'Product unavailable' }, { status: 403 });
    const data = product.data()!;
    try { calculateOrderLine(data, item.quantity, item.unit); }
    catch (error) {
      if (error instanceof OrderValidationError) return Response.json({ error: error.message }, { status: 400 });
      throw error;
    }
    items.push({ ...data, productId: product.id, quantity: item.quantity, unit: item.unit });
  }
  const result = await createBill({ shopId, items, customerName: String(body.customerName || '').slice(0,100),
    customerPhone: String(body.customerPhone || '').slice(0,30), status: 'UNPAID', paymentMethod: null }, request.headers.get('Idempotency-Key'));
  if (!result.ok) return result;
  // The customer receives a receipt acknowledgement, never merchant costs/profit or other bills.
  const bill = await result.json();
  return Response.json({
    id: bill.id, billNumber: bill.billNumber, totalAmount: bill.totalAmount, status: bill.status,
    items: bill.items.map((item: Record<string, unknown>) => ({
      name: item.name, quantity: item.quantity, unit: item.unit, total: item.total,
    })),
  }, { status: 201 });
}
