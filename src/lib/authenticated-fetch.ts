import { getAuth } from 'firebase/auth';
import { db } from './firebase';
export async function authenticatedFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return fetch(input, init);
  if (document.body.dataset.retlexMode === 'demo') {
    const { demoRequest } = await import('./demo/local-store');
    return demoRequest(new Request(input instanceof Request ? input : url, init), localStorage);
  }
  const auth = getAuth(db.app);
  await auth.authStateReady();
  if (!auth.currentUser) return Response.json({ error: 'Sign in to access your shop.' }, { status: 401 });
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  headers.set('Authorization', 'Bearer ' + await auth.currentUser.getIdToken());
  return fetch(input, { ...init, headers, cache: 'no-store' });
}
