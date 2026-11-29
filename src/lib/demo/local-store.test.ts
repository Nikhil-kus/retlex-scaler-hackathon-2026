import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bill, Product } from '@/types';
import { demoRequest, resetDemoStore } from './local-store';
import { demoCartKey, demoShopId } from './shop';

function localBrowser() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const call = (path: string, method = 'GET', body?: unknown, idempotencyKey?: string) =>
    demoRequest(new Request('http://localhost:3000/api' + path, {
      method, headers: { 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), storage);
  return { storage, call };
}

test('original catalogue, inventory and bills use persistent, isolated demo data', async () => {
  const { storage, call } = localBrowser();
  const products = await (await call('/products')).json() as Product[];
  assert.equal(products.length, 32);
  assert.deepEqual(products.slice(0, 8).map(product => product.id), ['rice', 'atta', 'toor', 'milk', 'sugar', 'salt', 'tea', 'parle']);
  assert.equal((await call('/products?shopId=another-shop')).status, 403);
  const before = products.find(product => product.id === 'rice')!.stockQuantity!;
  const order = { shopId: demoShopId, status: 'PAID', items: [{ productId: 'rice', quantity: 500, unit: 'g' }] };
  const key = 'tested-request-idempotency';
  const create = await call('/bills', 'POST', order, key);
  assert.equal(create.status, 201);
  const bill = await create.json() as Bill;
  assert.equal(bill.totalAmount, 37.5);
  assert.equal((await (await call('/bills', 'POST', order, key)).json()).id, bill.id);
  assert.equal((await call('/bills', 'POST', { ...order, status: 'UNPAID' }, key)).status, 409);
  assert.equal((await (await call('/products/rice')).json()).stockQuantity, before - 0.5);
  assert.equal((await (await call('/bills')).json() as Bill[]).length, 4);
  assert.equal((await call('/bills', 'POST', { ...order, items: [{ productId: 'rice', quantity: 99, unit: 'kg' }] })).status, 400);
  assert.equal((await (await call('/products/rice')).json()).stockQuantity, before - 0.5);
  assert.equal((await call('/bills/' + bill.id, 'PUT', { shopId: demoShopId, orderStatus: 'COMPLETED' })).status, 200);
  assert.equal((await (await call('/bills/' + bill.id)).json()).orderStatus, 'COMPLETED');

  storage.setItem(demoCartKey, '[{"productId":"rice","quantity":1}]');
  resetDemoStore(storage);
  assert.equal(storage.getItem(demoCartKey), null);
  assert.equal((await (await call('/products/rice')).json()).stockQuantity, before);
  assert.equal((await (await call('/bills')).json() as Bill[]).length, 3);
});

test('existing editor can add, restock and remove products without cloud access', async () => {
  const { call } = localBrowser();
  const create = await call('/products', 'POST', {
    shopId: demoShopId, name: 'Local juice', unit: 'ltr', sellingPrice: '52', costPrice: '', stockQuantity: '3.5',
  });
  assert.equal(create.status, 201);
  const product = await create.json() as Product;
  assert.equal(product.baseUnit, 'l');
  const path = '/products/' + product.id;
  assert.equal((await call(path, 'PUT', { shopId: demoShopId, stockQuantity: '5' })).status, 200);
  assert.equal((await (await call(path)).json()).stockQuantity, 5);
  assert.equal((await call('/voice/correction', 'POST')).status, 503);
  assert.equal((await call('/vision/ocr', 'POST')).status, 503);
  assert.equal((await call(path, 'DELETE')).status, 200);
  assert.equal((await call(path)).status, 404);
});
