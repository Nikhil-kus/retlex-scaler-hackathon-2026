import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { proxy } from '../../proxy';
import { demoCatalog, demoCommands } from './catalog';
import { addQuantities, availableStock, billLines, billTotal, checkout, initialDemoState, interpretCommand, restoreDemoState, salesSummary, updateDraft } from './commerce';
import { isDemoMode } from './mode';

test('key-free defaults and production isolation', () => {
  assert.equal(isDemoMode({}), true);
  assert.equal(isDemoMode({ FIREBASE_ADMIN_PROJECT_ID: 'demo-emulator' }), true);
  assert.equal(isDemoMode({ FIREBASE_ADMIN_PROJECT_ID: 'configured-example' }), false);
  assert.equal(isDemoMode({ VERCEL_ENV: 'production' }), false);
  assert.equal(isDemoMode({ RETLEX_MODE: 'production' }), false);
  assert.equal(isDemoMode({ RETLEX_MODE: 'demo', FIREBASE_ADMIN_PROJECT_ID: 'configured-example' }), true);
});

test('demo opens the original billing route and rejects direct cloud API traffic', () => {
  const previousMode = process.env.RETLEX_MODE;
  try {
    process.env.RETLEX_MODE = 'demo';
    const local = 'http://localhost:3000';
    const root = proxy(new NextRequest(local));
    assert.equal(root.headers.get('location'), `${local}/retlex-demo/billing`);
    for (const path of ['/retlex-demo/billing', '/retlex-demo/analytics', '/models/vosk-hi/model.tar.gz']) {
      assert.equal(proxy(new NextRequest(local + path)).headers.get('x-middleware-next'), '1');
    }
    for (const path of ['/api/products', '/api/voice/correction', '/api/customer/sample']) {
      const response = proxy(new NextRequest(local + path, { method: 'POST' }));
      assert.equal(response.status, 503);
    }
    const legacy = proxy(new NextRequest(local + '/some-shop/billing'));
    assert.equal(legacy.headers.get('location'), `${local}/retlex-demo/billing`);
    process.env.RETLEX_MODE = 'production';
    const merchant = proxy(new NextRequest(local + '/api/products'));
    assert.equal(merchant.headers.get('x-middleware-next'), '1');
  } finally {
    if (previousMode === undefined) delete process.env.RETLEX_MODE;
    else process.env.RETLEX_MODE = previousMode;
  }
});

test('all guided commands match their stated products and quantities', () => {
  assert.ok(demoCatalog.length >= 30);
  const expected = [{ rice: 2, sugar: 0.5 }, { atta: 1, parle: 2 }, { milk: 1, matches: 3 }];
  for (const [index, example] of demoCommands.entries()) {
    assert.deepEqual(interpretCommand(example.text), { quantities: expected[index], skipped: [] }, example.label);
  }
});

test('unknown items, incompatible units and fractional packet counts stay out of the bill', () => {
  assert.deepEqual(interpretCommand('500 gram cheeni aur 1 litre rice'), { quantities: { sugar: 0.5 }, skipped: ['rice'] });
  assert.deepEqual(interpretCommand('2 pieces rice and 1 dragonfruit'), { quantities: {}, skipped: ['rice', 'dragonfruit'] });
  assert.throws(() => billLines({ parle: 1.5 }), /valid pc quantity/);
});

test('checkout prices normalized quantities, updates stock once and updates the dashboard', () => {
  const state = initialDemoState();
  const draft = updateDraft(state, addQuantities({ rice: 0.5 }, { rice: 1, matches: 3 }), 'voice');
  const stockBefore = availableStock(state.sales);
  assert.equal(billTotal(draft.draft), 12_750);
  const receipt = { id: 'test-bill', at: '2026-11-28T11:00:00Z', seconds: 12 };
  const result = checkout(draft, receipt);
  const stockAfter = availableStock(result.state.sales);
  assert.equal(stockAfter.rice, stockBefore.rice - 1.5);
  assert.equal(stockAfter.matches, stockBefore.matches - 3);
  assert.equal(salesSummary(result.state.sales).voiceBills, 1);
  assert.equal(salesSummary(result.state.sales).averageSeconds, 12);
  assert.equal(salesSummary(result.state.sales).revenue - salesSummary(state.sales).revenue, 12_750);
  assert.deepEqual(result.state.draft, {});
  assert.throws(() => checkout({ ...result.state, draft: { rice: 1 } }, receipt), /already saved/);
  assert.throws(() => updateDraft(result.state, { rice: 1000 }), /in stock/);
});

test('saved sales and open drafts survive reload and reset recovers valid demo data', () => {
  const draft = updateDraft(initialDemoState(), { sugar: 0.5 }, 'text');
  const result = checkout(draft, { id: 'local-bill', at: '2026-11-28T11:00:00Z', seconds: 8 });
  const withDraft = updateDraft(result.state, { matches: 2 }, 'catalogue');
  assert.deepEqual(restoreDemoState(JSON.stringify(withDraft)), { state: withDraft, recovered: false });
  assert.equal(restoreDemoState('{').recovered, true);
  assert.equal(restoreDemoState(JSON.stringify({ ...withDraft, draft: { matches: -1 } })).recovered, true);
  assert.equal(restoreDemoState(null).state.sales.length, 3);
  assert.deepEqual(restoreDemoState(null).state.draft, {});
});
