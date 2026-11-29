import { NextResponse, type NextRequest } from 'next/server';
import { isDemoMode } from './lib/demo/mode';
import { demoBillingPath, demoShopId } from './lib/demo/shop';

export function proxy(request: NextRequest) {
  if (!isDemoMode()) return NextResponse.next();
  const path = request.nextUrl.pathname;
  if (path === '/api' || path.startsWith('/api/')) {
    return NextResponse.json({ error: 'Cloud APIs are unavailable in demo mode.' }, { status: 503 });
  }
  if (path.startsWith(`/${demoShopId}/`) || /^\/history\/[^/]+$/.test(path) ||
      /^\/(?:voice|models|images|catalog-images|category-images|products)\//.test(path) ||
      /\.(?:png|ico|svg|webp|jpg|jpeg)$/.test(path)) return NextResponse.next();
  return NextResponse.redirect(new URL(demoBillingPath, request.url));
}

export const config = {
  matcher: ['/((?!_next/|favicon.ico|manifest.json|icon-192.png|icon-512.png).*)'],
};
