import { createHash } from 'node:crypto';
import { calculateOrderLine, OrderValidationError } from './order-calculation';
import { FieldValue } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';

import type { DocumentData } from 'firebase-admin/firestore';
import { serverDb } from './server-db';

export async function createBill(data: DocumentData, requestKey?: string | null) {
    if (!data.shopId || !Array.isArray(data.items) || !data.items.length || data.items.some((item: unknown) => !item || typeof item !== 'object'))
      return NextResponse.json({ error: 'Choose at least one product.' }, { status: 400 });
    if (requestKey && !/^[a-zA-Z0-9_-]{16,100}$/.test(requestKey))
      return NextResponse.json({ error: 'Invalid order request key.' }, { status: 400 });
    if (!['PAID', 'UNPAID'].includes(data.status || 'UNPAID'))
      return NextResponse.json({ error: 'Invalid payment status.' }, { status: 400 });
    const db = await serverDb();
    const fingerprint = createHash('sha256').update(JSON.stringify({
      shopId: data.shopId, status: data.status || 'UNPAID', customerName: data.customerName ?? data.name ?? null,
      customerPhone: data.customerPhone ?? data.phone ?? null, paymentMethod: data.paymentMethod ?? null,
      items: data.items.map((item: DocumentData) => [item.productId ?? item.name, item.quantity, item.unit]),
    })).digest('hex');
    const target = requestKey ? db.collection('bills').doc('order-' + createHash('sha256')
      .update(data.shopId + '\0' + requestKey).digest('hex')) : null;
    const existingReceipt = async () => {
      const existing = await target!.get();
      if (!existing.exists) return null;
      if (existing.data()?.requestFingerprint !== fingerprint)
        return NextResponse.json({ error: 'This request key belongs to a different order.' }, { status: 409 });
      return NextResponse.json({ ...existing.data(), id: existing.id });
    };
    if (target) {
      const existing = await existingReceipt();
      if (existing) return existing;
    }
    const shop = await db.collection('shops').doc(data.shopId).get();
    if (!shop.exists) return NextResponse.json({ error: 'Shop not found.' }, { status: 404 });
    let itemsData;
    try {
      itemsData = data.items.map((item: DocumentData) => {
        if (!item || typeof item !== 'object') throw new OrderValidationError('Invalid product.');
        const line = calculateOrderLine(shop.data()?.businessType?.name === 'Tent House' ? { ...item, baseQuantity: 1 } : item, Number(item.quantity), item.unit || item.baseUnit || 'pc');
        return {
          productId: item.productId || null, name: item.name, localName: item.localName || null,
          imageUrl: item.imageUrl || null, quantity: line.quantity, unit: line.unit,
          sellingPrice: Number(item.price || 0), costPrice: Number(item.costPrice || 0),
          total: line.total, cost: line.cost,
          packetWeight: item.packetWeight || null, packetUnit: item.packetUnit || null,
        };
      });
    } catch (error) {
      if (error instanceof OrderValidationError)
        return NextResponse.json({ error: error.message }, { status: 400 });
      throw error;
    }
    const totalAmount = Math.round(itemsData.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
    const totalProfit = Math.round(itemsData.reduce((sum, item) => sum + item.total - item.cost, 0) * 100) / 100;
    if (!Number.isFinite(totalAmount) || totalAmount > Number.MAX_SAFE_INTEGER / 100 || !Number.isFinite(totalProfit) || Math.abs(totalProfit) > Number.MAX_SAFE_INTEGER / 100)
      return NextResponse.json({ error: 'Order total is outside the supported range.' }, { status: 400 });

    // Generate daily bill number (IST timezone)
    const now = new Date();
    // Offset for IST is +5:30
    const istOffset = 5.5 * 60 * 60 * 1000;
    const istTime = new Date(now.getTime() + istOffset);

    const startOfIstDayUTC = new Date(Date.UTC(istTime.getUTCFullYear(), istTime.getUTCMonth(), istTime.getUTCDate()));
    const endOfIstDayUTC = new Date(Date.UTC(istTime.getUTCFullYear(), istTime.getUTCMonth(), istTime.getUTCDate() + 1));

    const startOfDayISO = new Date(startOfIstDayUTC.getTime() - istOffset).toISOString();
    const endOfDayISO = new Date(endOfIstDayUTC.getTime() - istOffset).toISOString();

    // Get all bills for this shop and filter by date on client side
    const q = db.collection("bills").where("shopId", "==", data.shopId);
    const allBills = await q.get();

    // Count bills created today
    const todaysBillsCount = allBills.docs.filter(doc => {
      const createdAt = doc.data().createdAt;
      return createdAt >= startOfDayISO && createdAt < endOfDayISO;
    }).length;

    const billNumber = todaysBillsCount + 1;

    const billData = {
      ...(target ? { requestFingerprint: fingerprint } : {}),
      billNumber,
      shopId: data.shopId,
      customerName: (data.customerName ?? data.name)?.trim() || null,
      customerPhone: (data.customerPhone ?? data.phone)?.trim() || null,
      totalAmount,
      profit: totalProfit,
      status: data.status || 'UNPAID',
      paymentMethod: data.paymentMethod || null,
      notes: data.notes || null,
      items: itemsData.map(({ cost, ...item }) => { void cost; return item; }),
      orderStatus: 'PENDING',
      createdAt: new Date().toISOString(),
      date: FieldValue.serverTimestamp()
    };

    let billRef;
    if (target) {
      try { await target.create(billData); }
      catch (error) {
        if ((error as { code?: number }).code !== 6) throw error;
        const existing = await existingReceipt();
        if (existing) return existing;
        throw error;
      }
      billRef = target;
    } else billRef = await db.collection("bills").add(billData);
    const bill = { id: billRef.id, ...billData };

    return NextResponse.json(bill);
}
