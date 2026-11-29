import type { Bill, BillItem, Product, Shop } from '@/types';
import { calculateOrderLine, OrderValidationError } from '../order-calculation';
import { demoCatalog } from './catalog';
import { availableStock, billLines, demoStorageKey, restoreDemoState } from './commerce';
import { demoCartKey, demoShopId } from './shop';

const storageKey = 'retlex-demo-shop-workspace-v2';
const units = new Set(['kg', 'g', 'l', 'ml', 'pc', 'pkt']);
const shop: Shop = {
  id: demoShopId,
  name: 'Sharma Kirana Store',
  mobile: '',
  address: '',
  qrCodeId: demoShopId,
  shopType: 'kirana',
  catalogSetupComplete: true,
  businessType: { name: 'Kirana' },
};

type Snapshot = {
  version: 1;
  products: Product[];
  bills: Bill[];
  requests: Record<string, { billId: string; fingerprint: string }>;
  shop: Shop;
};
type DemoStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Fields = Record<string, unknown>;

const string = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const round = (value: number) => Math.round(value * 1000) / 1000;
const money = (value: number) => Math.round(value * 100) / 100;
const record = (value: unknown): Fields => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new OrderValidationError('Invalid demo data.');
  return value as Fields;
};
function nonnegative(value: unknown, field: string) {
  const number = typeof value === 'number' || string(value) ? Number(value) : NaN;
  if (!Number.isFinite(number) || number < 0) throw new OrderValidationError(`Enter a valid ${field}.`);
  return number;
}

function seedStore(storage: DemoStorage): Snapshot {
  const legacy = restoreDemoState(storage.getItem(demoStorageKey)).state;
  const stock = availableStock(legacy.sales);
  return {
    version: 1,
    shop,
    requests: {},
    products: demoCatalog.map(product => ({
      id: product.id, shopId: shop.id, name: product.name,
      localName: product.localName ?? null,
      localAliases: product.localAliases, barcode: null, price: product.price,
      costPrice: money(product.price * 0.8), baseUnit: product.baseUnit, baseQuantity: product.baseQuantity ?? 1,
      packetWeight: product.packetWeight ?? null, packetUnit: product.packetUnit ?? null, category: product.category, imageUrl: product.imageUrl ?? null,
      stockQuantity: stock[product.id], stockUnit: product.baseUnit,
    })),
    bills: legacy.sales.map((sale, index): Bill => {
      const items = billLines(sale.quantities).map(({ product, quantity, paise }): BillItem => ({
        productId: product.id, name: product.name, localName: product.localName ?? null, imageUrl: product.imageUrl ?? null, quantity,
        unit: product.baseUnit, sellingPrice: product.price, costPrice: money(product.price * 0.8),
        total: paise / 100, packetWeight: product.packetWeight ?? null, packetUnit: product.packetUnit ?? null,
      }));
      const totalAmount = money(items.reduce((sum, item) => sum + item.total, 0));
      return {
        id: sale.id, shopId: shop.id, billNumber: index + 1, createdAt: sale.at, items, totalAmount,
        profit: money(totalAmount * 0.2), status: 'PAID', paymentMethod: 'CASH', orderStatus: 'COMPLETED',
        customerName: null, customerPhone: null, notes: sale.id.startsWith('sample-') ? 'Sample sale' : null,
      };
    }).reverse(),
  };
}

function readStore(storage: DemoStorage): Snapshot {
  const raw = storage.getItem(storageKey);
  if (raw) {
    try {
      const state = JSON.parse(raw) as Snapshot;
      if (state.version === 1 && state.shop?.id === demoShopId && Array.isArray(state.products) &&
          Array.isArray(state.bills) && state.requests && typeof state.requests === 'object') return state;
    } catch { /* Recover this browser's demo from the sample data. */ }
  }
  const state = seedStore(storage);
  storage.setItem(storageKey, JSON.stringify(state));
  return state;
}

export function resetDemoStore(storage: DemoStorage) {
  storage.removeItem(demoCartKey);
  storage.removeItem(demoStorageKey);
  storage.removeItem(storageKey);
}


function updateProduct(data: Fields, previous?: Product): Product {
  const name = string(data.name ?? previous?.name);
  const selectedUnit = string(data.unit ?? data.baseUnit ?? previous?.baseUnit ?? 'pc');
  const baseUnit = selectedUnit === 'ltr' ? 'l' : selectedUnit;
  if (!name || !units.has(baseUnit)) throw new OrderValidationError('Enter a product name and a supported unit.');
  const baseQuantity = baseUnit === 'g' || baseUnit === 'ml' ? 100 : 1;
  const packetWeight = data.packetWeight ? nonnegative(data.packetWeight, 'packet weight') : previous?.packetWeight ?? null;
  const stockQuantity = nonnegative(data.stockQuantity ?? previous?.stockQuantity ?? 0, 'stock quantity');
  if (['pc', 'pkt'].includes(baseUnit) && !Number.isInteger(stockQuantity)) {
    throw new OrderValidationError('Stock must be a whole number for pieces and packets.');
  }
  const aliases = Array.isArray(data.localAliases) ? data.localAliases.map(string).filter(Boolean) : previous?.localAliases ?? [];
  const image = string(data.imageUrl ?? previous?.imageUrl);
  return {
    id: previous?.id ?? crypto.randomUUID(), shopId: demoShopId, name, baseUnit, baseQuantity,
    barcode: string(data.barcode ?? previous?.barcode) || null,
    localName: string(data.localName ?? previous?.localName) || null, localAliases: aliases,
    category: string(data.category ?? previous?.category) || null,
    price: nonnegative(data.sellingPrice ?? data.price ?? previous?.price ?? 0, 'selling price'),
    costPrice: nonnegative(data.costPrice === '' ? 0 : data.costPrice ?? previous?.costPrice ?? 0, 'cost price'),
    stockQuantity: round(stockQuantity), stockUnit: baseUnit,
    packetWeight: baseUnit === 'pkt' ? packetWeight : null,
    packetUnit: baseUnit === 'pkt' ? string(data.packetUnit ?? previous?.packetUnit) || null : null,
    imageUrl: /^data:image\/(?:png|jpeg|webp);base64,/.test(image) || /^\/(?!\/)/.test(image) ? image : null,
  };
}

function saveBill(state: Snapshot, data: Fields, key: string | null) {
  if (!Array.isArray(data.items) || data.items.length === 0) throw new OrderValidationError('Choose at least one product.');
  if (data.status !== 'PAID' && data.status !== 'UNPAID') throw new OrderValidationError('Choose a valid payment status.');
  const fingerprint = JSON.stringify(data);
  if (key && Object.hasOwn(state.requests, key)) {
    const previous = state.requests[key];
    if (previous.fingerprint !== fingerprint) return Response.json({ error: 'This request key belongs to another bill.' }, { status: 409 });
    const priorBill = state.bills.find(bill => bill.id === previous.billId);
    if (priorBill) return Response.json(priorBill);
  }
  const remaining = new Map(state.products.map(product => [product.id, product.stockQuantity ?? 0]));
  let profit = 0;
  const items: BillItem[] = data.items.map(value => {
    const item = record(value);
    const product = state.products.find(candidate => candidate.id === item.productId);
    if (!product) throw new OrderValidationError('Choose a product from the demo catalogue.');
    const price = nonnegative(item.price ?? product.price, 'selling price');
    const line = calculateOrderLine({
      ...product, price, packetWeight: product.packetWeight ?? undefined, packetUnit: product.packetUnit ?? undefined,
    }, nonnegative(item.quantity, 'quantity'), string(item.unit) || product.baseUnit);
    if (['pc', 'pkt'].includes(line.unit) && !Number.isInteger(line.quantity)) {
      throw new OrderValidationError(`Choose a whole quantity of ${product.name}.`);
    }
    const quantityBefore = remaining.get(product.id) ?? 0;
    if (line.quantity > quantityBefore) throw new OrderValidationError(`Only ${quantityBefore} ${line.unit} of ${product.name} is in stock.`);
    remaining.set(product.id, round(quantityBefore - line.quantity));
    profit += line.total - line.cost;
    return {
      productId: product.id, name: product.name, localName: product.localName, imageUrl: product.imageUrl,
      quantity: line.quantity, unit: line.unit, sellingPrice: price, costPrice: product.costPrice, total: line.total,
      packetWeight: product.packetWeight, packetUnit: product.packetUnit,
    };
  });
  const bill: Bill = {
    id: crypto.randomUUID(), shopId: demoShopId, billNumber: Math.max(0, ...state.bills.map(bill => bill.billNumber)) + 1,
    createdAt: new Date().toISOString(), customerName: string(data.customerName) || null,
    customerPhone: string(data.customerPhone) || null, totalAmount: money(items.reduce((sum, item) => sum + item.total, 0)),
    profit: money(profit), status: data.status, paymentMethod: string(data.paymentMethod) || null,
    orderStatus: 'PENDING', notes: string(data.notes) || null, items,
  };
  state.products = state.products.map(product => ({ ...product, stockQuantity: remaining.get(product.id) }));
  state.bills.unshift(bill);
  if (key && /^[\w-]{16,100}$/.test(key)) state.requests[key] = { billId: bill.id, fingerprint };
  return Response.json(bill, { status: 201 });
}

/** Mirror the merchant API contracts in the browser, without network calls. */
export async function demoRequest(request: Request, storage: DemoStorage): Promise<Response> {
  try {
    const url = new URL(request.url);
    const [, api, resource, id] = url.pathname.split('/');
    if (api !== 'api') return Response.json({ error: 'Unknown demo endpoint.' }, { status: 404 });
    const data = request.body && ['POST', 'PUT', 'PATCH'].includes(request.method) && request.headers.get('content-type')?.includes('application/json')
      ? record(await request.json()) : {};
    const target = url.searchParams.get('shopId') ?? data.shopId;
    if (target !== null && target !== undefined && target !== demoShopId) {
      return Response.json({ error: 'Only the local demo shop is available.' }, { status: 403 });
    }
    const state = readStore(storage);
    function persist(value: unknown, status = 200) {
      storage.setItem(storageKey, JSON.stringify(state));
      return Response.json(value, { status });
    }
    const missing = () => Response.json({ error: 'This demo record was not found.' }, { status: 404 });

    if (resource === 'shop' || resource === 'shops') {
      if (id && id !== demoShopId) return missing();
      if (request.method === 'GET') return Response.json(resource === 'shops' && !id ? [state.shop] : state.shop);
      if (request.method === 'PUT' && id === demoShopId) {
        const name = string(data.name ?? state.shop.name);
        if (!name) throw new OrderValidationError('Enter the shop name.');
        state.shop = { ...state.shop, name, address: string(data.address ?? state.shop.address), mobile: string(data.mobile ?? state.shop.mobile) };
        return persist(state.shop);
      }
    }
    if (resource === 'products') {
      const previous = state.products.find(product => product.id === id);
      if (request.method === 'GET') return id ? (previous ? Response.json(previous) : missing()) : Response.json(state.products);
      if (request.method === 'POST' && id === 'bulk-delete' && Array.isArray(data.productIds)) {
        const removed = new Set(data.productIds);
        state.products = state.products.filter(product => !removed.has(product.id));
        return persist({ success: true });
      }
      if (request.method === 'POST' && !id) {
        const product = updateProduct(data);
        state.products.push(product);
        return persist(product, 201);
      }
      if (id && ['PUT', 'PATCH', 'DELETE'].includes(request.method)) {
        if (!previous) return missing();
        if (request.method === 'DELETE') {
          state.products = state.products.filter(product => product.id !== id);
          return persist({ success: true });
        }
        const product = updateProduct(data, previous);
        state.products = state.products.map(current => current.id === id ? product : current);
        return persist(product);
      }
    }
    if (resource === 'bills') {
      const bill = state.bills.find(candidate => candidate.id === id);
      if (request.method === 'GET') return id ? (bill ? Response.json(bill) : missing()) : Response.json(state.bills);
      if (request.method === 'POST' && !id) {
        const response = saveBill(state, data, request.headers.get('Idempotency-Key'));
        if (response.status === 201) storage.setItem(storageKey, JSON.stringify(state));
        return response;
      }
      if (request.method === 'PUT' && id) {
        if (!bill) return missing();
        if (data.status === 'PAID' || data.status === 'UNPAID') bill.status = data.status;
        if (data.orderStatus === 'PENDING' || data.orderStatus === 'COMPLETED') bill.orderStatus = data.orderStatus;
        return persist(bill);
      }
    }
    if (['global-catalog', 'business-types'].includes(resource) && request.method === 'GET') {
      return Response.json([]);
    }
    return Response.json({ error: 'This feature needs a cloud service and is unavailable in demo mode.' }, { status: 503 });
  } catch (error) {
    if (error instanceof OrderValidationError || error instanceof SyntaxError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    return Response.json({ error: 'Local demo data could not be saved. Check browser storage and retry.' }, { status: 503 });
  }
}
