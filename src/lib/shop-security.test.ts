import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import type { DocumentData } from 'firebase/firestore';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';

// Run actual handlers and authorization through a deterministic in-memory Firestore.
function harness(shop: string | null = 'A') {
  const data = new Map<string, DocumentData>([
    ['shops/A', { ownerUid: 'user', name: 'A', shopType: 'kirana' }],
    ['shops/B', { ownerUid: 'other', name: 'B' }],
    ['products/a', { shopId: 'A', name: 'Jeera', baseUnit: 'kg', price: 40, costPrice: 10 }],
    ['products/b', { shopId: 'B', name: 'Private', price: 50 }],
    ['bills/b', { shopId: 'B', customerPhone: 'private' }],
  ]);
  let writes = 0;
  let provider = 0;
  const claims = { sub: 'user', aud: 'retlex-ai', iss: 'https://securetoken.google.com/retlex-ai', ...(shop ? { shopId: shop } : {}) };
  const token = 'x.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.x';
  const snap = (path: string) => ({ id: path.split('/')[1], exists: data.has(path), data: () => data.get(path) });
  const reference = (path: string) => ({
    id: path.split('/')[1],
    get: async () => snap(path),
    create: async (item: DocumentData) => {
      if (data.has(path)) throw Object.assign(new Error('exists'), { code: 6 });
      writes++; data.set(path, item);
    },
    update: async (item: DocumentData) => { writes++; data.set(path, { ...data.get(path), ...item }); },
    delete: async () => { writes++; data.delete(path); },
  });
  const collection = (group: string, filters: [string, string, unknown][] = []) => ({
    doc: (id = 'new') => reference(group + '/' + id),
    where: (key: string, op: string, value: unknown) => collection(group, [...filters, [key, op, value]]),
    orderBy: () => collection(group, filters),
    get: async () => {
      const docs = [...data.keys()].filter(path => path.startsWith(group + '/') &&
        filters.every(([key, , value]) => data.get(path)?.[key] === value)).map(snap);
      return { docs, empty: !docs.length };
    },
    add: async (item: DocumentData) => { writes++; data.set(group + '/new', item); return { id: 'new' }; },
  });
  const store = {
    collection,
    runTransaction: async (work: (tx: { get: (ref: ReturnType<typeof reference>) => Promise<ReturnType<typeof snap>>; set: (ref: ReturnType<typeof reference>, item: DocumentData) => void }) => Promise<unknown>) => work({
      get: async ref => snap('shops/' + ref.id),
      set: (ref, item) => { writes++; data.set('shops/' + ref.id, item); },
    }),
  };
  type Loaded = Record<string, (...args: unknown[]) => Promise<Response>>;
  const cache = new Map<string, Loaded>();
  const load = (filename: string): Loaded => {
    const path = resolve(filename);
    if (cache.has(path)) return cache.get(path)!;
    const fixtureModule = { exports: {} as Loaded }; cache.set(path, fixtureModule.exports);
    const require = (id: string): unknown => {
      if (id === 'node:crypto') return { createHash };
      if (id === 'firebase-admin/firestore') return { FieldValue: { serverTimestamp: () => 'now' } };
      if (id.endsWith('/firebase') || id === './firebase') return { db: { app: { options: { apiKey: 'public-config', projectId: 'retlex-ai' } } } };
      if (id.endsWith('server-db')) return { serverDb: async () => store, serverAuth: () => ({
        verifyIdToken: async (value: string) => {
          if (value !== token) throw Object.assign(new Error('invalid'), { code: 'auth/invalid-id-token' });
          return { ...claims, uid: 'user' };
        },
      }) };
      if (id === 'next/server') return { NextResponse: { json: Response.json } };
      if (id.startsWith('@/')) return load(resolve('src', id.slice(2)) + '.ts');
      if (id.startsWith('.')) return load(resolve(dirname(path), id) + '.ts');
      throw new Error('Unexpected dependency ' + id);
    };
    const code = transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
    new Function('require', 'module', 'exports', 'fetch', code)(require, fixtureModule, fixtureModule.exports, async (url: string) => {
      if (!url.startsWith('https://identitytoolkit.googleapis.com/')) { provider++; throw new Error('Paid provider'); }
      return Response.json({ users: [{ localId: 'user', customAttributes: JSON.stringify(shop ? { shopId: shop } : {}) }] });
    });
    return fixtureModule.exports;
  };
  const request = (url: string, body?: unknown, authenticated = true) => new Request('https://retlex.test' + url, {
    method: body ? 'POST' : 'GET', headers: { ...(authenticated ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { load, request, data, writes: () => writes, provider: () => provider };
}

test('catalog rejects anonymous and cross-shop reads and returns the owned catalog', async () => {
  const h = harness(); const route = h.load('src/app/api/products/route.ts');
  assert.equal((await route.GET(h.request('/api/products?shopId=A', undefined, false))).status, 401);
  assert.equal((await route.GET(h.request('/api/products?shopId=B'))).status, 403);
  const own = await route.GET(h.request('/api/products?shopId=A'));
  assert.equal(own.status, 200); assert.equal((await own.json())[0].id, 'a');
  assert.equal(h.writes(), 0); assert.equal(h.provider(), 0);
});
test('known foreign product and bill IDs cannot be changed or read without a shop parameter', async () => {
  const h = harness();
  for (const [file, method, body] of [
    ['products/[id]/price', 'PUT', { sellingPrice: 1 }],
    ['products/[id]', 'PATCH', { price: 1 }],
    ['products/[id]', 'DELETE', undefined],
    ['bills/[id]', 'GET', undefined],
    ['bills/[id]', 'PUT', { status: 'PAID' }],
  ] as const) {
    const route = h.load('src/app/api/' + file + '/route.ts');
    assert.equal((await route[method](h.request('/api/x', body), { params: Promise.resolve({ id: 'b' }) })).status, 403);
  }
  assert.equal(h.writes(), 0);
});
test('mixed-shop bulk delete is rejected before deleting the first owned product', async () => {
  const h = harness(); const route = h.load('src/app/api/products/bulk-delete/route.ts');
  assert.equal((await route.POST(h.request('/api/x', { shopId: 'A', productIds: ['a', 'b'] }))).status, 403);
  assert(h.data.has('products/a')); assert.equal(h.writes(), 0);
});
test('public catalog omits costs and bills and public orders reject foreign products', async () => {
  const h = harness(); const route = h.load('src/app/api/customer/[shopId]/route.ts');
  const context = { params: Promise.resolve({ shopId: 'A' }) };
  const catalog = await route.GET(h.request('/api/customer/A?catalog=1', undefined, false), context);
  assert.doesNotMatch(await catalog.text(), /costPrice|Private|customerPhone/);
  const bad = await route.POST(h.request('/api/x', { items: [{ productId: 'b', quantity: 1, unit: 'pc' }] }, false), context);
  assert.equal(bad.status, 403); assert.equal(h.writes(), 0);
  const good = await route.POST(h.request('/api/x', { items: [{ productId: 'a', quantity: 2, unit: 'kg', price: 0 }], status: 'PAID' }, false), context);
  assert.equal(good.status, 201); assert.doesNotMatch(await good.text(), /costPrice|profit/);
  assert.equal(h.data.get('bills/new')?.status, 'UNPAID');
  assert.equal(h.data.get('bills/new')?.totalAmount, 80);
});
test('SSR and QR pages cannot disclose merchant bill documents', () => {
  const analytics = readFileSync('src/app/analytics/page.tsx', 'utf8');
  assert.doesNotMatch(analytics, /getDocs|firebase/);
  const qr = readFileSync('src/app/qr/[shopId]/page.tsx', 'utf8');
  assert.doesNotMatch(qr, /collection\(db, "bills"\)/);
  assert.match(readFileSync('firestore.rules','utf8'), /allow read, write: if false/);
});

test('owned product update and merchant bill query preserve legitimate operations', async () => {
  const h = harness();
  const update = h.load('src/app/api/products/[id]/price/route.ts');
  assert.equal((await update.PUT(h.request('/api/x', { sellingPrice: 42 }), { params: Promise.resolve({ id: 'a' }) })).status, 200);
  assert.equal(h.data.get('products/a')?.price, 42);
  const bills = h.load('src/app/api/bills/route.ts');
  assert.equal((await bills.GET(h.request('/api/bills?shopId=B'))).status, 403);
  const own = await bills.GET(h.request('/api/bills?shopId=A'));
  assert.deepEqual(await own.json(), []);
});
test('bulk imports and private shop pages reject a foreign target before writes', async () => {
  const h = harness();
  const bulk = h.load('src/app/api/products/bulk/route.ts');
  assert.equal((await bulk.POST(h.request('/api/x', { shopId: 'A', items: [{ shopId: 'B', name: 'other' }], businessTypeId: 'new' }))).status, 403);
  const shop = h.load('src/app/api/shops/[shopId]/route.ts');
  assert.equal((await shop.GET(h.request('/api/x'), { params: Promise.resolve({ shopId: 'B' }) })).status, 403);
  assert.equal(h.writes(), 0);
});
test('onboarding creates one UID-owned shop and never claims an existing shop', async () => {
  const h = harness(null);
  const shops = h.load('src/app/api/shops/route.ts');
  assert.equal((await shops.POST(h.request('/api/shops', { name: 'New', mobile: 'test', shopType: 'kirana' }, false))).status, 401);
  const payload = { name: 'New', mobile: 'test', shopType: 'kirana' };
  assert.equal((await shops.POST(h.request('/api/shops', { ...payload, shopId: 'B' }))).status, 403);
  assert.equal((await shops.POST(h.request('/api/shops', payload))).status, 201);
  assert.equal(h.data.get('shops/user')?.ownerUid, 'user');
  assert.equal((await shops.POST(h.request('/api/shops', payload))).status, 409);
  const list = await shops.GET(h.request('/api/shops'));
  assert.deepEqual((await list.json()).map((s: DocumentData) => s.id), ['user']);
  assert.equal(h.writes(), 1);
});

test('public orders reject incompatible units and invalid quantities before writing', async () => {
  const h = harness();
  const route = h.load('src/app/api/customer/[shopId]/route.ts');
  const context = { params: Promise.resolve({ shopId: 'A' }) };
  for (const [quantity, unit] of [[1, 'l'], [1, 'ml'], [0, 'kg'], [-1, 'kg'], ['2', 'kg'], [null, 'kg']]) {
    const result = await route.POST(h.request('/api/x', { items: [{ productId: 'a', quantity, unit }] }, false), context);
    assert.equal(result.status, 400, String([quantity, unit]));
  }
  assert.equal(h.writes(), 0);
  const good = await route.POST(h.request('/api/x', { status: 'PAID', totalAmount: 1,
    items: [{ productId: 'a', quantity: 500, unit: 'g', price: 0, costPrice: 0 }] }, false), context);
  assert.equal(good.status, 201);
  const receipt = await good.json();
  assert.equal(receipt.status, 'UNPAID');
  assert.equal(receipt.totalAmount, 20);
  assert.deepEqual(receipt.items.map((item: DocumentData) => [item.quantity, item.unit]), [[0.5, 'kg']]);
  assert.doesNotMatch(JSON.stringify(receipt), /costPrice|profit/);
});

test('repeated and concurrent public saves with a request key create one persisted order', async () => {
  const h = harness();
  const route = h.load('src/app/api/customer/[shopId]/route.ts');
  const context = { params: Promise.resolve({ shopId: 'A' }) };
  const request = (quantity = 1) => {
    const value = h.request('/api/x', { items: [{ productId: 'a', quantity, unit: 'kg' }] }, false);
    value.headers.set('Idempotency-Key', 'fixture-order-request-123');
    return value;
  };
  const [a, b] = await Promise.all([route.POST(request(), context), route.POST(request(), context)]);
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  const first = await a.json(), second = await b.json();
  assert.equal(first.id, second.id);
  assert.equal(h.writes(), 1);
  const retry = await route.POST(request(), context);
  assert.equal((await retry.json()).id, first.id);
  assert.equal(h.writes(), 1);
  assert.equal((await route.POST(request(2), context)).status, 409);
  assert.equal(h.writes(), 1);
});
