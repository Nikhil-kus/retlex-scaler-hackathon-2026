import assert from 'node:assert/strict';
process.env.FIREBASE_ADMIN_PROJECT_ID = 'demo-retlex-phase3';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9198';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8188';
process.env.GNANI_API_KEY = 'emulator-fixture-unused';
const originalFetch = globalThis.fetch;
let externalRequests = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== '127.0.0.1') { externalRequests++; throw new Error('External requests disabled in integration test'); }
  return originalFetch(input, init);
};
async function signup(label: string) {
  const response = await fetch('http://127.0.0.1:9198/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulator-only', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: label + Date.now() + '@example.test', password: 'emulator-only-fixture-password', returnSecureToken: true }),
  });
  assert.equal(response.status, 200);
  return response.json();
}
const a = await signup('a'), b = await signup('b');
const { serverDb, serverAuth } = await import('../src/lib/server-db');
const db = await serverDb();
const shops = await import('../src/app/api/shops/route');
const products = await import('../src/app/api/products/route');
const price = await import('../src/app/api/products/[id]/price/route');
const bill = await import('../src/app/api/bills/[id]/route');
const bulk = await import('../src/app/api/products/bulk-delete/route');
const customer = await import('../src/app/api/customer/[shopId]/route');
const voice = await import('../src/app/api/voice/correction/route');
const req = (path: string, token?: string, body?: unknown) => new Request('http://127.0.0.1' + path, {
  method: body ? 'POST' : 'GET', headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' },
  ...(body ? { body: JSON.stringify(body) } : {}),
});
for (const user of [a, b]) {
  assert.equal((await shops.POST(req('/api/shops', user.idToken, { name: 'Fixture', mobile: 'fixture', shopType: 'kirana' }))).status, 201);
}
assert.equal((await products.GET(req('/api/products?shopId=' + a.localId))).status, 401);
assert.equal((await products.GET(req('/api/products?shopId=' + b.localId, a.idToken))).status, 403);
assert.equal((await products.GET(req('/api/products?shopId=' + a.localId, 'malformed'))).status, 401);
const prefix = 'fixture-' + Date.now();
const pa = prefix + '-a', pb = prefix + '-b', bb = prefix + '-bill';
await db.collection('products').doc(pa).set({ shopId: a.localId, name: 'Jeera', price: 40, costPrice: 10, baseUnit: 'kg' });
await db.collection('products').doc(pb).set({ shopId: b.localId, name: 'Private', price: 50, baseUnit: 'pc' });
await db.collection('bills').doc(bb).set({ shopId: b.localId, customerPhone: 'private-fixture' });
assert.equal((await price.PUT(req('/api/x', a.idToken, { sellingPrice: 1 }), { params: Promise.resolve({ id: pb }) })).status, 403);
assert.equal((await bill.GET(req('/api/x', a.idToken), { params: Promise.resolve({ id: bb }) })).status, 403);
assert.equal((await bulk.POST(req('/api/x', a.idToken, { shopId: a.localId, productIds: [pa, pb] }))).status, 403);
assert((await db.collection('products').doc(pa).get()).exists);
assert.equal((await price.PUT(req('/api/x', a.idToken, { sellingPrice: 42 }), { params: Promise.resolve({ id: pa }) })).status, 200);
const context = { params: Promise.resolve({ shopId: a.localId }) };
const publicCatalog = await customer.GET(req('/api/customer?catalog=1'), context);
assert.doesNotMatch(await publicCatalog.text(), /costPrice|private-fixture|Private/);
assert.equal((await customer.POST(req('/api/customer', undefined, { items: [{ productId: pb, quantity: 1, unit: 'pc' }] }), context)).status, 403);
const order = await customer.POST(req('/api/customer', undefined, { items: [{ productId: pa, quantity: 2, unit: 'kg', price: 0 }], status: 'PAID' }), context);
assert.equal(order.status, 201);
const receipt = await order.json();
assert.equal(receipt.totalAmount, 84);
assert.equal((await db.collection('bills').doc(receipt.id).get()).data()?.status, 'UNPAID');
const wav = Buffer.alloc(44 + 6400);
wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
wav.writeUInt32LE(16000,24); wav.writeUInt32LE(32000,28); wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34);
wav.write('data',36); wav.writeUInt32LE(wav.length-44,40);
for (const token of [undefined, a.idToken]) {
  const request = new Request('http://127.0.0.1/api/voice/correction', { method: 'POST', headers: {
    'Content-Type': 'audio/wav', 'Sec-Fetch-Site': 'same-origin', 'X-Retlex-Shop': b.localId,
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
  }, body: Uint8Array.from(wav).buffer });
  assert.equal((await voice.POST(request)).status, token ? 403 : 401);
}
const direct = await fetch('http://127.0.0.1:8188/v1/projects/demo-retlex-phase3/databases/(default)/documents/products/' + pa, { headers: { Authorization: 'Bearer ' + a.idToken } });
assert.equal(direct.status, 403);
await serverAuth().setCustomUserClaims(a.localId, { shopId: b.localId });
const refreshed = await fetch('http://127.0.0.1:9198/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator-only', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: a.email, password: 'emulator-only-fixture-password', returnSecureToken: true }),
});
const claimed = await refreshed.json();
assert.equal((await products.GET(req('/api/products?shopId=' + b.localId, claimed.idToken))).status, 403);
await serverAuth().updateUser(b.localId, { disabled: true });
assert.equal((await products.GET(req('/api/products?shopId=' + b.localId, b.idToken))).status, 401);
assert.doesNotMatch(JSON.stringify(receipt), /costPrice|profit/);
assert.equal(externalRequests, 0);
await db.terminate();
console.log('Auth + Firestore integration passed: real emulator-issued tokens, ownership, onboarding, public orders, private IDs, bulk, rules and zero paid requests.');
