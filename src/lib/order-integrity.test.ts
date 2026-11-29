import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateOrderLine } from './order-calculation';
import { generateWhatsAppMessage } from './whatsapp-utils';
import { saveOrderThenMessage } from './save-order-message';

test('billing converts compatible mass and volume units and known pack sizes consistently', () => {
  assert.equal(calculateOrderLine({ baseUnit: 'kg', price: 100 }, 500, 'g').total, 50);
  assert.equal(calculateOrderLine({ baseUnit: 'g', baseQuantity: 100, price: 20 }, 0.5, 'kg').total, 100);
  assert.equal(calculateOrderLine({ baseUnit: 'l', price: 100 }, 250, 'ml').total, 25);
  assert.equal(calculateOrderLine({ baseUnit: 'ltr', price: 100 }, 1, 'l').total, 100);
  assert.equal(calculateOrderLine({ baseUnit: 'pc', price: 20 }, 2, 'packet').total, 40);
  assert.equal(calculateOrderLine({ baseUnit: 'pkt', price: 20, packetWeight: 250, packetUnit: 'g' }, 0.5, 'kg').total, 40);
  assert.throws(() => calculateOrderLine({ baseUnit: 'pkt', price: 20 }, 1, 'kg'), /incompatible/);
  assert.throws(() => calculateOrderLine({ baseUnit: 'kg', price: 100 }, 1, 'l'), /incompatible/);
});
test('billing rejects invalid quantities, prices and non-finite or unsafe totals', () => {
  for (const quantity of [0, -1, NaN, Infinity])
    assert.throws(() => calculateOrderLine({ baseUnit: 'kg', price: 100 }, quantity, 'kg'), /Quantity/);
  for (const price of [-1, NaN, Infinity])
    assert.throws(() => calculateOrderLine({ baseUnit: 'kg', price }, 1, 'kg'), /invalid/);
  assert.throws(() => calculateOrderLine({ baseUnit: 'kg', price: Number.MAX_VALUE }, 2, 'kg'), /range/);
  assert.equal(calculateOrderLine({ baseUnit: 'kg', price: 0.1 }, 3, 'kg').total, 0.3);
});
test('WhatsApp uses the persisted status and defaults safely for unspecified status', () => {
  assert.match(generateWhatsAppMessage('Shop', [], 20, 'UNPAID'), /Status: Unpaid/);
  assert.match(generateWhatsAppMessage('Shop', [], 20, 'PAID'), /Status: Paid/);
  assert.doesNotMatch(generateWhatsAppMessage('Shop', [], 20), /Status: Paid/);
});
const receipt = { id: 'fixture', status: 'UNPAID', totalAmount: 40,
  items: [{ name: 'Server product', quantity: 2, unit: 'pc', total: 40 }] };
test('messaging waits for persistence and uses server receipt totals', async () => {
  const pending = Promise.withResolvers<Response>();
  let message = '';
  const result = saveOrderThenMessage({
    draft: [], payload: { items: [] }, phone: 'fixture', shopName: 'Shop',
    save: () => pending.promise, notify: (_phone, text) => { message = text; },
  });
  assert.equal(message, '');
  pending.resolve(Response.json(receipt));
  await result;
  assert.match(message, /40.00/);
  assert.match(message, /Server product/);
  assert.match(message, /Status: Unpaid/);
});
test('messaging failure preserves successful persistence and never resubmits on retry', async () => {
  let saves = 0;
  const options = { draft: [], payload: {}, phone: 'fixture', shopName: 'Shop',
    save: async () => { saves++; return Response.json(receipt); },
    notify: () => { throw new Error('Popup blocked'); } };
  const first = await saveOrderThenMessage(options);
  assert.equal(first.receipt.id, 'fixture');
  assert.equal(first.notificationFailed, true);
  await saveOrderThenMessage(options);
  assert.equal(saves, 1);
});
test('ambiguous network failure retains the same request key and concurrent retries share one save', async () => {
  const keys: string[] = [];
  let first = true, notifications = 0;
  const options = { draft: [], payload: {}, phone: 'fixture', shopName: 'Shop',
    save: async (key: string) => {
      keys.push(key);
      if (first) { first = false; throw new Error('Connection lost after save'); }
      return Response.json(receipt);
    }, notify: () => { notifications++; } };
  await assert.rejects(saveOrderThenMessage(options), /Connection lost/);
  assert.equal(notifications, 0);
  await Promise.all([saveOrderThenMessage(options), saveOrderThenMessage(options)]);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.equal(notifications, 1);
});
