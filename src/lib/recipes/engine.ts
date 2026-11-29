import { recipes, type Ingredient, type Recipe } from './data';
import { productSaleForm } from '../product-packaging';
import { createVoiceProductMatcher } from '../voice-product-matcher';
import type { Product, CartItem } from '../../types';

export function normalizeRecipeText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[०-९]/g, c => String(c.charCodeAt(0) - 2406))
    .replace(/[^\p{L}\p{M}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim();
}
const cue = /\b(?:recip[eiy]|recipie|ingredients?|ingrediants?|banane\s+(?:ka\s+sam+a+n|ke\s+liye)|kya\s+kya\s+chahiye)\b|बनाने\s+(?:का\s+सामान|के\s+लिए)|क्या\s+क्या\s+चाहिए|रेसिपी|रेसीपी|सामग्री/u;
const countWords: Record<string, number> = { ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, che: 6, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10 };
const servingPattern = /([\p{L}\p{M}\d.]+)\s*(?:logon?|logo|persons?|people|servings?|लोगों|लोग|व्यक्तियों|व्यक्ति)(?:\s*(?:ke\s+liye|के\s+लिए))?/u;
const index = recipes.map(recipe => ({ recipe, aliases: [recipe.name, recipe.hindiName, ...recipe.aliases].map(normalizeRecipeText) }));
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(a[i] !== b[j])));
    row = next;
  }
  return row[b.length];
}
export type RecipeLookup = { intent: 'RECIPE_LOOKUP'; candidates: Recipe[]; servings: number; error?: string };
export function lookupRecipe(text: string): RecipeLookup | { intent: 'BILLING' } {
  const normalized = normalizeRecipeText(text).slice(0, 500);
  const serving = normalized.match(servingPattern);
  if (!cue.test(normalized) && !serving) return { intent: 'BILLING' };
  const servings = serving ? Number(serving[1]) || countWords[serving[1]] : 4;
  const query = normalized.replace(servingPattern, ' ').replace(new RegExp(cue.source, 'gu'), ' ')
    .replace(/(?<![\p{L}\p{M}])(?:list|batao|bataiye|please|for|ke|ki|ka|recipe|banane|liye|बताओ|बताइए|की|के|का|लिस्ट)(?![\p{L}\p{M}])/gu, ' ').replace(/\s+/g, ' ').trim();
  const exact = index.filter(entry => entry.aliases.includes(query));
  const fuzzy = exact.length ? exact : index.filter(entry => entry.aliases.some(alias =>
    query.length >= 4 && distance(query, alias) <= Math.min(2, Math.floor(alias.length / 4))));
  const candidates = fuzzy.length ? fuzzy : index.filter(entry => query.length >= 3 && entry.aliases.some(alias => (` ${alias} `).includes(` ${query} `)));
  return { intent: 'RECIPE_LOOKUP', candidates: candidates.map(entry => entry.recipe), servings: servings || 4,
    ...(!Number.isInteger(servings) || servings < 1 || servings > 100 ? { error: 'Choose between 1 and 100 servings.' } : {}) };
}
export function scaleIngredients(recipe: Recipe, servings: number) {
  if (!Number.isInteger(servings) || servings < 1 || servings > 100) throw new Error('Choose between 1 and 100 servings.');
  return recipe.ingredients.map(i => ({ ...i, quantity: Math.ceil(i.quantity * servings / recipe.baseServings * 100) / 100 }));
}
export type RecipeProduct = Product;
function measure(unit: string) {
  const aliases: Record<string, string> = { gm: 'g', grams: 'g', ltr: 'l', litre: 'l', liter: 'l', pieces: 'pc', pcs: 'pc', packet: 'pkt', packets: 'pkt' };
  const normalized = unit.toLowerCase().trim();
  return ({ g: ['mass', 1], kg: ['mass', 1000], ml: ['volume', 1], l: ['volume', 1000], pc: ['piece', 1], pkt: ['packet', 1] } as Record<string, [string, number]>)[aliases[normalized] || normalized];
}
export function saleQuantityStep(product: RecipeProduct): number | null {
  const base = measure(product.baseUnit);
  if (!base) return null;
  if (['piece', 'packet'].includes(base[0])) return 1;
  if (productSaleForm(product) === 'loose') return 0.001;
  const named = product.name.match(/\b(\d+(?:\.\d+)?)\s*(kg|g|gm|ml|l|ltr)\b/i);
  const packet = measure(product.packetUnit || named?.[2] || '');
  const weight = product.packetWeight ?? (named ? Number(named[1]) : 0);
  if (packet && weight > 0) return packet[0] === base[0] ? weight * packet[1] / base[1] : null;
  return product.baseQuantity > 1 ? product.baseQuantity : null;
}
export function validSaleQuantity(product: RecipeProduct, quantity: number) {
  const step = saleQuantityStep(product);
  return Number.isFinite(quantity) && quantity > 0 && (step === null || Math.abs(quantity / step - Math.round(quantity / step)) < 1e-6);
}
export function purchaseQuantity(ingredient: Ingredient, product: RecipeProduct): number | null {
  const required = measure(ingredient.unit), base = measure(product.baseUnit);
  if (!required || !base) return null;
  if (base[0] === required[0]) {
    const quantity = ingredient.quantity * required[1] / base[1];
    if (base[0] === 'piece') return Math.ceil(quantity);
    const step = saleQuantityStep(product);
    if (step === null) return null;
    return Math.round(Math.ceil(quantity / step - 1e-9) * step * 1000) / 1000;
  }
  const named = product.name.match(/\b(\d+(?:\.\d+)?)\s*(kg|g|gm|ml|l|ltr)\b/i);
  const packetUnit = product.packetUnit || named?.[2]?.toLowerCase().replace('gm', 'g').replace('ltr', 'l') || '';
  const packetWeight = product.packetWeight ?? (named ? Number(named[1]) : 0);
  const packet = measure(packetUnit);
  if (['pc', 'pkt'].includes(product.baseUnit) && packet?.[0] === required[0] && packetWeight > 0)
    return Math.ceil(ingredient.quantity * required[1] / (packetWeight * packet[1]));
  return null;
}
export function stockStatus(product: RecipeProduct, quantity: number): 'Available' | 'Insufficient stock' | 'Stock unknown' {
  if (typeof product.stockQuantity !== 'number' || !Number.isFinite(product.stockQuantity) || product.stockQuantity < 0 || !product.stockUnit) return 'Stock unknown';
  const stock = measure(product.stockUnit), base = measure(product.baseUnit);
  if (!stock || !base || stock[0] !== base[0]) return 'Stock unknown';
  return product.stockQuantity * stock[1] >= quantity * base[1] ? 'Available' : 'Insufficient stock';
}
export type IngredientMatch = { product: RecipeProduct; quantity: number | null; uncertain: boolean };
export function createIngredientMatcher(catalog: RecipeProduct[], shopId: string) {
  const products = catalog.filter(p => p.shopId === shopId);
  let matcher: ReturnType<typeof createVoiceProductMatcher<RecipeProduct>> | undefined;
  const cache = new Map<string, { product: RecipeProduct; uncertain: boolean }[]>();
  return (ingredient: Ingredient): IngredientMatch[] => {
    const cached = cache.get(ingredient.id);
    if (cached) return cached.map(m => ({ ...m, quantity: purchaseQuantity(ingredient, m.product) }));
    const aliases = [ingredient.name, ...ingredient.aliases].map(normalizeRecipeText);
    const exact = (p: RecipeProduct) => [p.name, p.localName || '', ...(p.localAliases || [])].some(n => aliases.includes(normalizeRecipeText(n)));
    // Only remove known branding/pack decorations, never an arbitrary extra word
    // (paneer masala, ice cream, face cream, etc. must retain their identity).
    const packaged = (p: RecipeProduct) => [p.name, p.localName || ''].some(name => {
      const identity = normalizeRecipeText(name)
        .replace(/\b\d+(?:\.\d+)?\s*(?:kg|g|gm|ml|l|ltr)\b/gu, ' ')
        .replace(/\b(?:amul|mother dairy|sanchi|fortune|aashirvaad|tata|organic|pack|packet|pkt)\b/gu, ' ')
        .replace(ingredient.id === 'cream' ? /$^/ : /\bfresh\b/gu, ' ')
        .replace(/\s+/g, ' ').trim();
      return aliases.includes(identity);
    });
    // Existing identity matcher rejects incomplete identities; never use a shared word alone.
    let found = products.filter(p => p.canonicalIngredientId === ingredient.id || exact(p) || packaged(p));
    if (!found.length) {
      matcher ??= createVoiceProductMatcher(products);
      const eligible = new Set(aliases.flatMap(name => matcher!.match({ name }).candidates.filter(c => c.eligible && c.identityComplete).map(c => c.product.id)));
      found = products.filter(p => eligible.has(p.id));
    }
    const matches = found.filter(p => !p.canonicalIngredientId || p.canonicalIngredientId === ingredient.id)
      .map(product => ({ product, uncertain: product.canonicalIngredientId !== ingredient.id && !exact(product) }));
    cache.set(ingredient.id, matches);
    return matches.map(m => ({ ...m, quantity: purchaseQuantity(ingredient, m.product) }));
  };
}
export type RecipeSelection = { product: RecipeProduct; quantity: number; confirmed: boolean };
/** Same merge semantics as manual add: preserve existing price, discounts and edits. */
export function mergeRecipeCart<T extends CartItem>(cart: T[], selections: RecipeSelection[], shopId: string): (T | CartItem)[] {
  const next: (T | CartItem)[] = cart.map(item => ({ ...item }));
  for (const { product, quantity, confirmed } of selections) {
    if (!confirmed || product.shopId !== shopId || !validSaleQuantity(product, quantity)) throw new Error('Confirm valid products and sale quantities.');
    const existing = next.find(item => item.productId === product.id && item.unit === product.baseUnit);
    const total = quantity + next.filter(i => i.productId === product.id && i.unit === product.baseUnit).reduce((sum, i) => sum + i.quantity, 0);
    if (stockStatus(product, total) === 'Insufficient stock') throw new Error(`Insufficient stock: ${product.name}`);
    if (existing) existing.quantity += quantity;
    else next.push({ productId: product.id, name: product.name, localName: product.localName, imageUrl: product.imageUrl,
      quantity, unit: product.baseUnit, baseUnit: product.baseUnit, baseQuantity: product.baseQuantity,
      price: product.price, costPrice: product.costPrice, packetWeight: product.packetWeight, packetUnit: product.packetUnit });
  }
  return next;
}
