import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recipes } from './data';
import { lookupRecipe, scaleIngredients, createIngredientMatcher, purchaseQuantity, stockStatus, mergeRecipeCart, validSaleQuantity, type RecipeProduct } from './engine';
const recipe = (id: string) => recipes.find(r => r.id === id)!;
const ingredient = (id: string) => recipes.flatMap(r => r.ingredients).find(i => i.id === id)!;
const product = (patch: Partial<RecipeProduct> = {}): RecipeProduct => ({
  id: 'paneer', shopId: 'A', name: 'Paneer', localName: null, barcode: null, price: 90, costPrice: 70,
  baseUnit: 'pkt', baseQuantity: 1, packetWeight: 200, packetUnit: 'g', category: 'Dairy', imageUrl: null, ...patch,
});
test('50 unique dishes have complete structured positive ingredients', () => {
  assert.equal(recipes.length, 50);
  assert.equal(new Set(recipes.map(r => r.id)).size, 50);
  for (const r of recipes) {
    assert.ok(r.hindiName && r.aliases.length && r.baseServings === 4);
    assert.equal(new Set(r.ingredients.map(i => i.id)).size, r.ingredients.length);
    for (const i of r.ingredients) assert.ok(i.quantity > 0 && i.aliases.length && ['g', 'ml', 'pc'].includes(i.unit));
  }
});
test('product requests and dish names alone remain billing', () => {
  for (const text of ['Ek kilo poha', 'Do packet chhole masala', 'Poha', 'Rajma', 'एक किलो पोहा', 'दो पैकेट छोले मसाला'])
    assert.equal(lookupRecipe(text).intent, 'BILLING', text);
});
test('English, Hindi, Hinglish and typos identify known dishes', () => {
  for (const [text, id] of [
    ['Poha recipe list', 'poha'], ['Chhole banane ka samaan batao', 'chhole'], ['Rajma banane ke liye kya kya chahiye', 'rajma'],
    ['Paneer butter masala ingredients', 'paneer-butter-masala'], ['पोहा रेसिपी लिस्ट', 'poha'], ['छोले बनाने का सामान', 'chhole'],
    ['राजमा सामग्री', 'rajma'], ['Pav bhajee ingredients', 'pav-bhaji'], ['poha recipie', 'poha'], ['Rajma ke ingredients', 'rajma'],
  ]) {
    const result = lookupRecipe(text);
    assert.equal(result.intent, 'RECIPE_LOOKUP');
    if (result.intent === 'RECIPE_LOOKUP') assert.deepEqual(result.candidates.map(r => r.id), [id], text);
  }
});
test('unknown, ambiguous, malformed and out-of-range serving queries never invent a recipe', () => {
  const unknown = lookupRecipe('dragon stew ingredients');
  assert.ok(unknown.intent === 'RECIPE_LOOKUP' && unknown.candidates.length === 0);
  const ambiguous = lookupRecipe('paneer ingredients');
  assert.ok(ambiguous.intent === 'RECIPE_LOOKUP');
  const dal = lookupRecipe('dal recipe');
  assert.ok(dal.intent === 'RECIPE_LOOKUP' && dal.candidates.length > 1);
  for (const text of ['101 persons poha', '0 persons poha', '2.5 persons poha']) {
    const result = lookupRecipe(text); assert.ok(result.intent === 'RECIPE_LOOKUP' && result.error, text);
  }
});
test('servings scale dry quantities without confusing packages', () => {
  for (const [text, count] of [['10 logon ke liye pav bhaji', 10], ['दो लोगों के लिए पोहा', 2], ['5 persons rajma', 5], ['चार लोगों के लिए पाव भाजी', 4]] as const) {
    const result = lookupRecipe(text); assert.ok(result.intent === 'RECIPE_LOOKUP'); assert.equal(result.servings, count); assert.equal(result.candidates.length, 1);
  }
  assert.equal(scaleIngredients(recipe('pav-bhaji'), 10).find(i => i.id === 'potato')!.quantity, 1000);
  assert.throws(() => scaleIngredients(recipe('poha'), NaN));
  assert.equal(purchaseQuantity({ ...ingredient('paneer'), quantity: 200 }, product()), 1);
  assert.equal(purchaseQuantity({ ...ingredient('paneer'), quantity: 250 }, product()), 2);
  assert.equal(purchaseQuantity({ ...ingredient('paneer'), quantity: 250 }, product({ baseUnit: 'g', baseQuantity: 200 })), 400);
  assert.equal(purchaseQuantity({ ...ingredient('paneer'), quantity: 250 }, product({ name: 'Loose Paneer', baseUnit: 'kg', packetWeight: null, packetUnit: null })), 0.25);
  assert.equal(purchaseQuantity(ingredient('paneer'), product({ packetUnit: 'ml' })), null);
  assert.equal(purchaseQuantity({ ...ingredient('paneer'), quantity: 250 }, product({ name: 'Amul Paneer 200 g', packetWeight: null, packetUnit: null })), 2);
  assert.equal(purchaseQuantity({ ...ingredient('lemon'), quantity: 0.5 }, product({ baseUnit: 'pc' })), 1);
  assert.equal(validSaleQuantity(product({ baseUnit: 'g', baseQuantity: 100, packetWeight: 200 }), 250), false);
  assert.equal(validSaleQuantity(product({ baseUnit: 'g', baseQuantity: 100, packetWeight: 200 }), 400), true);
});
test('safe matching supports Hindi aliases, canonical identity and branded variants; isolates shops', () => {
  const catalog = [product(), product({ id: 'branded', name: 'Amul Fresh Paneer 200 g' }),
    product({ id: 'hindi', name: 'पनीर' }), product({ id: 'canonical', name: 'Curated dairy block', canonicalIngredientId: 'paneer' }),
    product({ id: 'wrong-shop', shopId: 'B' }), product({ id: 'prepared', name: 'Paneer Masala' }),
    product({ id: 'wrong-id', canonicalIngredientId: 'butter' })];
  const result = createIngredientMatcher(catalog, 'A')(ingredient('paneer'));
  assert.deepEqual(new Set(result.map(m => m.product.id)), new Set(['paneer', 'branded', 'hindi', 'canonical']));
  assert.equal(result.find(m => m.product.id === 'branded')!.uncertain, true);
  assert.equal(createIngredientMatcher([], 'A')(ingredient('paneer')).length, 0);
  const cream = createIngredientMatcher(['Face Cream', 'Ice Cream', 'Cream biscuits', 'Amul Fresh Cream 200 ml'].map((name, i) => product({ id: String(i), name })), 'A')(ingredient('cream'));
  assert.deepEqual(cream.map(m => m.product.name), ['Amul Fresh Cream 200 ml']);
});
test('availability uses quantity and explicit compatible stock units, never catalog presence', () => {
  assert.equal(stockStatus(product(), 1), 'Stock unknown');
  assert.equal(stockStatus(product({ stockQuantity: 2, stockUnit: 'pkt' }), 2), 'Available');
  assert.equal(stockStatus(product({ stockQuantity: 0, stockUnit: 'pkt' }), 1), 'Insufficient stock');
  assert.equal(stockStatus(product({ stockQuantity: 2 }), 1), 'Stock unknown');
  assert.equal(stockStatus(product({ stockQuantity: 2, stockUnit: 'kg' }), 1), 'Stock unknown');
});
test('cart merging preserves edits, rejects cross-shop/unconfirmed/invalid/out-of-stock selections and does not mutate inputs', () => {
  const p = product({ stockQuantity: 3, stockUnit: 'pkt' });
  const first = mergeRecipeCart([], [{ product: p, quantity: 1, confirmed: true }], 'A');
  const edited = first.map(i => ({ ...i, price: 80, discount: 5, name: 'Manual name' }));
  const result = mergeRecipeCart(edited, [{ product: p, quantity: 1, confirmed: true }], 'A');
  assert.equal(result.length, 1); assert.equal(result[0].quantity, 2); assert.equal(result[0].price, 80);
  assert.equal(result[0].name, 'Manual name'); assert.equal((result[0] as typeof edited[0]).discount, 5); assert.equal(edited[0].quantity, 1);
  for (const selection of [{ product: p, quantity: 3, confirmed: true }, { product: p, quantity: 1, confirmed: false },
    { product: { ...p, shopId: 'B' }, quantity: 1, confirmed: true }, { product: p, quantity: 0.5, confirmed: true }])
    assert.throws(() => mergeRecipeCart(edited, [selection], 'A'));
});
