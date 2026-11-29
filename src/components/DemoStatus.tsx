'use client';

import { createContext, useContext, useState } from 'react';
import { catalogCache, persistentCatalogCache, shopCache } from '@/lib/session-cache';
import { resetDemoStore } from '@/lib/demo/local-store';
import { demoBillingPath } from '@/lib/demo/shop';

const DemoModeContext = createContext(false);
export const useDemoMode = () => useContext(DemoModeContext);
export function DemoModeProvider({ children }: { children: React.ReactNode }) {
  return <DemoModeContext value={true}>{children}</DemoModeContext>;
}

export default function DemoStatus() {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);

  function reset() {
    try {
      resetDemoStore(localStorage);
      catalogCache.clear();
      persistentCatalogCache.clear();
      shopCache.clear();
      window.location.replace(demoBillingPath);
    } catch {
      setError(true);
    }
  }

  return (
    <div className="fixed right-3 top-2 z-50 text-xs">
      <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}
        className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-semibold text-amber-900 shadow-sm">
        Demo mode
      </button>
      {open && <div className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
        <p>This browser stores the demo shop. Cloud services are unavailable.</p>
        <button type="button" onClick={() => { if (window.confirm('Reset the demo catalogue, inventory and bills?')) reset(); }}
          className="mt-2 font-semibold text-indigo-700">Reset demo data</button>
        {error && <p role="alert">Browser storage is unavailable.</p>}
      </div>}
    </div>
  );
}
