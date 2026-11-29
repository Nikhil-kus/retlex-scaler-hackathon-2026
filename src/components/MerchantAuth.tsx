'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { db } from '@/lib/firebase';
import { shopCache, catalogCache, persistentCatalogCache } from '@/lib/session-cache';

export default function MerchantAuth({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const publicPage = /^\/qr\//.test(path) || /^\/[^/]+\/customer(?:\/|$)/.test(path) || path === '/customer' || path === '/discover' || path === '/offline';
  const [uid, setUid] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState('');
  useEffect(() => onAuthStateChanged(getAuth(db.app), user => {
    shopCache.clear(); catalogCache.clear(); persistentCatalogCache.clear();
    setUid(user?.uid ?? null);
  }), []);
  if (publicPage) return children;
  if (uid === undefined) return <p className="p-8">Checking sign-in…</p>;
  if (!uid) return <div className="m-auto p-8"><button onClick={() => void signInWithPopup(getAuth(db.app), new GoogleAuthProvider()).catch(() => setError('Sign-in failed. Please try again.'))}>Sign in to Retlex</button><p role="status">{error}</p></div>;
  return <div className="contents" key={uid}>{children}<button className="fixed right-2 top-2 z-50 rounded bg-white px-2 text-xs shadow" onClick={() => void signOut(getAuth(db.app))}>Sign out</button></div>;
}
