import { authorize } from '@/lib/shop-authorization';
import * as shop from '../shops/[shopId]/route';
async function legacy(request: Request, method: 'GET' | 'PUT') {
  const identity = await authorize(request);
  if (identity instanceof Response) return identity;
  return shop[method](request, { params: Promise.resolve({ shopId: identity.shopId }) });
}
export const GET = (request: Request) => legacy(request, 'GET');
export const POST = (request: Request) => legacy(request, 'PUT');
