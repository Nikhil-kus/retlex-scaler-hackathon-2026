type ProductMeasure = {
  baseUnit?: string; baseQuantity?: number; packetWeight?: number; packetUnit?: string;
  price?: number; costPrice?: number;
};
export class OrderValidationError extends Error {}
const aliases: Record<string, string> = {
  gram: 'g', grams: 'g', kilo: 'kg', kilos: 'kg', liter: 'l', litre: 'l', ltr: 'l',
  piece: 'pc', pieces: 'pc', pcs: 'pc', packet: 'pkt', packets: 'pkt', pack: 'pkt', packs: 'pkt',
};
function normalized(unit: string) {
  const value = unit.trim().toLowerCase();
  return aliases[value] || value;
}
function measure(unit: string) {
  if (unit === 'kg' || unit === 'g') return { dimension: 'mass', factor: unit === 'kg' ? 1000 : 1 };
  if (unit === 'l' || unit === 'ml') return { dimension: 'volume', factor: unit === 'l' ? 1000 : 1 };
  if (unit === 'pc' || unit === 'pkt') return { dimension: 'count', factor: 1 };
  return { dimension: unit, factor: 1 };
}
export function calculateOrderLine(product: ProductMeasure, quantity: number, requestedUnit: string) {
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0)
    throw new OrderValidationError('Quantity must be a positive finite number.');
  if (typeof requestedUnit !== 'string' || !requestedUnit.trim())
    throw new OrderValidationError('Choose a product unit.');
  const baseUnit = normalized(product.baseUnit || 'pc');
  const unit = normalized(requestedUnit);
  const base = measure(baseUnit), requested = measure(unit);
  let units = quantity * requested.factor / base.factor;
  if (base.dimension !== requested.dimension) {
    const pack = measure(normalized(product.packetUnit || ''));
    if (base.dimension !== 'count' || !['mass', 'volume'].includes(requested.dimension) ||
        pack.dimension !== requested.dimension || !Number.isFinite(product.packetWeight) || !(product.packetWeight! > 0))
      throw new OrderValidationError('Requested unit is incompatible with this product.');
    units = quantity * requested.factor / (product.packetWeight! * pack.factor);
  }
  const baseQuantity = base.dimension === 'count' ? 1 : Number(product.baseQuantity ?? 1);
  const price = Number(product.price ?? 0), cost = Number(product.costPrice ?? 0);
  if (!Number.isFinite(baseQuantity) || baseQuantity <= 0 || !Number.isFinite(price) || price < 0 ||
      !Number.isFinite(cost) || cost < 0)
    throw new OrderValidationError('The product has an invalid price or sale quantity. Contact the shop.');
  const amount = units / baseQuantity * price;
  const costAmount = units / baseQuantity * cost;
  if (![units, amount, costAmount].every(value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER / 100))
    throw new OrderValidationError('Order amount is outside the supported range.');
  return {
    quantity: units, unit: baseUnit,
    total: Math.round((amount + Number.EPSILON) * 100) / 100,
    cost: Math.round((costAmount + Number.EPSILON) * 100) / 100,
  };
}
