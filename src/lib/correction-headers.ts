import { getAuth, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { db } from './firebase';

type Product = { id: string; name?: string; localName?: string; brand?: string; shopId?: string; localAliases?: string[] };

export function catalogKeyterms(shopId: string, catalog: Product[], candidates: Product[] = []) {
  catalog = catalog.filter(product => product.shopId === shopId);
  const preferred = new Set(candidates.map(product => product.id));
  const ordered = [...catalog.filter(p => preferred.has(p.id)), ...catalog.filter(p => !preferred.has(p.id))];
  const terms = new Set<string>();
  let size = 0;
  for (const product of ordered) {
    for (const value of [product.name, product.localName, product.brand, ...(Array.isArray(product.localAliases) ? product.localAliases : [])]) {
      const term = typeof value === 'string' ? value.trim() : '';
      if (!term || term.length > 80 || terms.has(term)) continue;
      const cost = encodeURIComponent(JSON.stringify(term)).length + 3;
      if (terms.size < 200 && size + cost < 4500) { terms.add(term); size += cost; }
    }
  }
  return [...terms];
}

export async function correctionHeaders(shopId: string, catalog: Product[], candidates: Product[] = []) {
  const auth = getAuth(db.app);
  await auth.authStateReady();
  if (!auth.currentUser) throw new Error('Sign in to your shop to use voice correction.');
  const identity = await auth.currentUser.getIdTokenResult();
  if ((identity.claims.shopId ?? auth.currentUser.uid) !== shopId) throw new Error('Sign in with an account authorized for this shop.');
  return {
    'Content-Type': 'audio/wav',
    Authorization: 'Bearer ' + identity.token,
    'X-Retlex-Shop': shopId,
    'X-Retlex-Terms': encodeURIComponent(JSON.stringify(catalogKeyterms(shopId, catalog, candidates))),
  };
}

export async function signInForCorrection(shopId: string) {
  const { user } = await signInWithPopup(getAuth(db.app), new GoogleAuthProvider());
  const { claims } = await user.getIdTokenResult(true);
  if ((claims.shopId ?? user.uid) !== shopId) throw new Error('This account has no voice access for this shop.');
}
