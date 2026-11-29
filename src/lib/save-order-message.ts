import { generateWhatsAppMessage } from './whatsapp-utils';

type ReceiptItem = { name: string; quantity: number; unit: string; total: number };
type Receipt = { id: string; status: 'PAID' | 'UNPAID'; totalAmount: number; items: ReceiptItem[] };
type Saved = { receipt: Receipt; notificationFailed: boolean };
type Attempt = { key: string; fingerprint: string; receipt?: Receipt; pending?: Promise<Saved> };
const attempts = new WeakMap<object, Attempt>();

export function saveOrderThenMessage(options: {
  draft: object; payload: object; shopName: string; phone: string;
  save: (key: string) => Promise<Response>;
  notify: (phone: string, message: string) => void;
}): Promise<Saved> {
  const fingerprint = JSON.stringify(options.payload);
  let attempt = attempts.get(options.draft);
  if (attempt?.pending) return attempt.pending;
  if (!attempt || attempt.fingerprint !== fingerprint) {
    attempt = { key: crypto.randomUUID(), fingerprint };
    attempts.set(options.draft, attempt);
  }
  const state = attempt;
  state.pending = (async () => {
    if (!state.receipt) {
      const response = await options.save(state.key);
      if (!response.ok) throw new Error('Could not save the order.');
      const receipt = await response.json() as Receipt;
      if (!receipt.id || !['PAID', 'UNPAID'].includes(receipt.status) ||
          !Number.isFinite(receipt.totalAmount) || !Array.isArray(receipt.items))
        throw new Error('Could not confirm the saved order.');
      state.receipt = receipt;
    }
    let notificationFailed = false;
    if (options.phone) {
      try {
        const message = generateWhatsAppMessage(options.shopName,
          state.receipt.items.map(item => ({ ...item, itemTotal: item.total })),
          state.receipt.totalAmount, state.receipt.status);
        options.notify(options.phone, message);
      } catch {
        notificationFailed = true;
      }
    }
    return { receipt: state.receipt, notificationFailed };
  })().finally(() => { state.pending = undefined; });
  return state.pending;
}
