import { authorize } from '@/lib/shop-authorization';
import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = await authorize(request, new URL(request.url).searchParams.get('shopId') ?? undefined, { collection: 'bills', id: (await params).id });
    if (access instanceof Response) return access;
    const db = await serverDb();
    const { id } = await params;
    const docSnap = await db.collection("bills").doc(id).get();
    if (!docSnap.exists) return NextResponse.json({ error: 'Bill not found' }, { status: 404 });
    const bill = { id: docSnap.id, ...docSnap.data() };
    return NextResponse.json(bill);
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch bill' }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const body = await request.json();
    const access = await authorize(request, body.shopId, { collection: 'bills', id: (await params).id });
    if (access instanceof Response) return access;
    const db = await serverDb();
    const { id } = await params;
    
    const updateData: any = {};
    if (body.status !== undefined) updateData.status = body.status;
    if (body.orderStatus !== undefined) updateData.orderStatus = body.orderStatus;
    
    await db.collection("bills").doc(id).update(updateData);
    return NextResponse.json({ id, ...updateData });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update bill' }, { status: 500 });
  }
}
