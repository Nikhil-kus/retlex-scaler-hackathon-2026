import { calculateOrderLine } from '../order-calculation';
import { parseVoiceItems } from '../voice-parser';
import { createVoiceProductMatcher } from '../voice-product-matcher';
import { demoCatalog, demoProductById } from './catalog';

export type BillQuantities = Record<string, number>;
export type InputMethod = 'voice' | 'text' | 'catalogue';
export type Sale = { id: string; at: string; quantities: BillQuantities; seconds: number; methods: InputMethod[] };
export type DemoState = { sales: Sale[]; draft: BillQuantities; methods: InputMethod[] };

export const demoStorageKey = 'retlex-voice-commerce-demo-v2';
const matchProduct = createVoiceProductMatcher(demoCatalog);
const roundQuantity = (quantity: number) => Math.round(quantity * 1000) / 1000;

export function billLines(quantities: BillQuantities) {
  return Object.entries(quantities).map(([id, quantity]) => {
    const product = demoProductById.get(id);
    if (!product) throw new Error('Choose a product from the demo catalogue.');
    if (roundQuantity(quantity) !== quantity || ((product.baseUnit === 'pc' || product.baseUnit === 'pkt') && !Number.isInteger(quantity))) {
      throw new Error(`Enter a valid ${product.baseUnit} quantity for ${product.name}.`);
    }
    const line = calculateOrderLine(product, quantity, product.baseUnit);
    return { product, quantity: line.quantity, paise: Math.round(line.total * 100) };
  });
}

export function billTotal(quantities: BillQuantities) {
  return billLines(quantities).reduce((sum, line) => sum + line.paise, 0);
}

export function availableStock(sales: Sale[]) {
  const stock = Object.fromEntries(demoCatalog.map(product => [product.id, product.stock]));
  for (const sale of sales) {
    for (const [id, quantity] of Object.entries(sale.quantities)) stock[id] = roundQuantity(stock[id] - quantity);
  }
  return stock;
}

export function updateDraft(state: DemoState, quantities: BillQuantities, method?: InputMethod): DemoState {
  const stock = availableStock(state.sales);
  for (const { product, quantity } of billLines(quantities)) {
    if (quantity > stock[product.id]) {
      throw new Error(`Only ${stock[product.id]} ${product.baseUnit} of ${product.name} is in stock.`);
    }
  }
  return { ...state, draft: quantities, methods: method ? [...new Set([...state.methods, method])] : state.methods };
}

export function interpretCommand(text: string) {
  const quantities: BillQuantities = {};
  const skipped: string[] = [];
  const clauses = text.split(/\s+(?:and|aur|और)\s+|[,;\n]+/iu);
  for (const item of clauses.flatMap(parseVoiceItems)) {
    const match = matchProduct.match(item);
    if (!match.product || match.isApproximateSize) {
      skipped.push(item.name);
      continue;
    }
    try {
      const explicitCount = /(?:^|\s)(?:pieces?|pcs?|packets?|packs?|पीस|पैकेट)(?=\s|$)/iu.test(item.rawText ?? '');
      const implicitBase = item.unit === 'pc' && !explicitCount && match.product.baseUnit !== 'pkt';
      const unit = implicitBase ? match.product.baseUnit : item.unit;
      const line = calculateOrderLine(match.product, match.packetCount ?? item.quantity, unit);
      const id = match.product.id;
      const quantity = roundQuantity((quantities[id] ?? 0) + line.quantity);
      billLines({ [id]: quantity });
      quantities[id] = quantity;
    } catch {
      skipped.push(item.name);
    }
  }
  return { quantities, skipped };
}

export function addQuantities(current: BillQuantities, additions: BillQuantities) {
  const next = { ...current };
  for (const [id, quantity] of Object.entries(additions)) next[id] = roundQuantity((next[id] ?? 0) + quantity);
  return next;
}

export function checkout(state: DemoState, receipt: Pick<Sale, 'id' | 'at' | 'seconds'>) {
  if (!Object.keys(state.draft).length) throw new Error('Add products before generating a bill.');
  if (state.sales.some(sale => sale.id === receipt.id)) throw new Error('This bill is already saved.');
  updateDraft(state, state.draft);
  const { id, at, seconds } = receipt;
  const sale = { id, at, seconds, quantities: state.draft, methods: state.methods };
  return { sale, state: { sales: [...state.sales, sale], draft: {}, methods: [] } };
}

export function initialDemoState(): DemoState {
  const seed = (id: string, daysAgo: number, quantities: BillQuantities): Sale => ({
    id, at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(), quantities, seconds: 0, methods: [],
  });
  return {
    sales: [
      seed('sample-1', 2, { rice: 2, sugar: 1, parle: 4, milk: 1 }),
      seed('sample-2', 1, { atta: 3, milk: 2, matches: 6, salt: 1 }),
      seed('sample-3', 1, { rice: 1, matches: 4, tea: 1, parle: 5 }),
    ],
    draft: {},
    methods: [],
  };
}

function validMethods(methods: unknown): methods is InputMethod[] {
  return Array.isArray(methods) && methods.every(method => method === 'voice' || method === 'text' || method === 'catalogue');
}

function readQuantities(quantities: unknown): BillQuantities {
  if (!quantities || typeof quantities !== 'object' || Array.isArray(quantities)) throw new Error('Invalid demo quantities.');
  billLines(quantities as BillQuantities);
  return quantities as BillQuantities;
}

export function restoreDemoState(raw: string | null): { state: DemoState; recovered: boolean } {
  if (!raw) return { state: initialDemoState(), recovered: false };
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data.sales) || !validMethods(data.methods)) throw new Error('Invalid demo data.');
    let state: DemoState = { sales: [], draft: {}, methods: [] };
    for (const receipt of data.sales) {
      if (typeof receipt.id !== 'string' || !receipt.id || typeof receipt.at !== 'string' ||
          !Number.isFinite(Date.parse(receipt.at)) || !Number.isSafeInteger(receipt.seconds) ||
          receipt.seconds < 0 || !validMethods(receipt.methods)) throw new Error('Invalid demo sale.');
      const draft = readQuantities(receipt.quantities);
      state = checkout({ ...state, draft, methods: receipt.methods }, receipt).state;
    }
    state = updateDraft({ ...state, methods: data.methods }, readQuantities(data.draft));
    return { state, recovered: false };
  } catch {
    return { state: initialDemoState(), recovered: true };
  }
}

export function salesSummary(sales: Sale[]) {
  const byProduct = new Map<string, { quantity: number; paise: number }>();
  let revenue = 0;
  for (const sale of sales) {
    for (const { product, quantity, paise } of billLines(sale.quantities)) {
      const previous = byProduct.get(product.id) ?? { quantity: 0, paise: 0 };
      byProduct.set(product.id, { quantity: roundQuantity(previous.quantity + quantity), paise: previous.paise + paise });
      revenue += paise;
    }
  }
  const sessionSales = sales.filter(sale => !sale.id.startsWith('sample-'));
  return {
    revenue,
    sessionCount: sessionSales.length,
    voiceBills: sessionSales.filter(sale => sale.methods.includes('voice')).length,
    averageSeconds: sessionSales.length
      ? Math.round(sessionSales.reduce((total, sale) => total + sale.seconds, 0) / sessionSales.length)
      : null,
    top: [...byProduct.entries()].sort((a, b) => b[1].paise - a[1].paise).slice(0, 8),
  };
}
