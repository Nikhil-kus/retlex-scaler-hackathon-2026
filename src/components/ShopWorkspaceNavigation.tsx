'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChartColumn, Menu, Package, Receipt, Sparkles, Store, Users, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useHindi } from '@/lib/hindi-context';
import { useShop } from '@/lib/shop-context';
import styles from './ShopWorkspaceNavigation.module.css';

const destinations = [
  { route: '/billing', label: 'Billing', icon: Receipt },
  { route: '/shop/catalog-setup', label: 'Product Catalog', icon: Package, refreshed: true },
  { route: '/shop/ingest', label: 'AI Ingest', icon: Sparkles },
  { route: '/analytics', label: 'Analytics', icon: ChartColumn, refreshed: true },
  { route: '/worker', label: 'Worker View', icon: Users },
  { route: '/shop/setup', label: 'Shop Setup', icon: Store, refreshed: true },
];

export function isRefreshedShopRoute(pathname: string, shopId: string) {
  return destinations.some(({ route, refreshed }) => refreshed && pathname === `/${shopId}${route}`);
}

type Props = { shopId: string; pathname: string };
type Navigate = (href: string, label: string) => void;

function WorkspaceMenu({ shopId, pathname, onNavigate, pendingLabel }: Props & {
  onNavigate: Navigate;
  pendingLabel: string;
}) {
  const { shop } = useShop();
  const { hindiMode, toggleHindi } = useHindi();

  return (
    <>
      <div className={styles.shop}>
        <span className={styles.shopIcon}>
          {shop?.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- Uploaded owner logo can use a data URL.
            <img src={shop.logoUrl} alt="" width={40} height={40} />
          ) : <Store size={20} aria-hidden="true" />}
        </span>
        <span className={styles.shopDetails}>
          <strong title={shop?.name}>{shop?.name || 'Your shop'}</strong>
          <span>Shop workspace</span>
        </span>
      </div>
      <nav className={styles.menu} aria-label="Shop navigation">
        {destinations.map(({ route, label, icon: Icon, refreshed }) => {
          const href = `/${shopId}${route}`;
          const current = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              prefetch={refreshed && !current ? true : undefined}
              aria-current={current ? 'page' : undefined}
              data-pending={pendingLabel === label}
              onNavigate={event => {
                event.preventDefault();
                onNavigate(href, label);
              }}
            >
              <Icon size={19} aria-hidden="true" />
              <span>{label}</span>
              {pendingLabel === label && <span className={styles.pendingDot} aria-hidden="true" />}
            </Link>
          );
        })}
      </nav>
      <div className={styles.menuFooter}>
        <button type="button" className={styles.language} role="switch" aria-checked={hindiMode} onClick={toggleHindi}>
          <span lang="hi" aria-hidden="true">अ</span>
          <span>Hindi labels</span>
          <span className={styles.switch} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}

export function ShopWorkspaceNavigation({ shopId, pathname }: Props) {
  const router = useRouter();
  const { shop } = useShop();
  const [isPending, startTransition] = useTransition();
  const [destination, setDestination] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const pendingLabel = isPending ? destination : '';

  useEffect(() => {
    dialog.current?.close();
  }, [pathname]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)');
    const closeOnDesktop = () => {
      if (desktop.matches) dialog.current?.close();
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  const navigate: Navigate = (href, label) => {
    dialog.current?.close();
    if (href === pathname) return;
    setDestination(label);
    startTransition(() => router.push(href));
  };

  const menuProps = { shopId, pathname, onNavigate: navigate, pendingLabel };

  return (
    <>
      <header className={styles.toolbar}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Open shop menu"
          aria-haspopup="dialog"
          aria-controls={menuId}
          aria-expanded={menuOpen}
          onClick={() => {
            dialog.current?.showModal();
            setMenuOpen(true);
            closeButton.current?.focus();
          }}
        >
          <Menu size={21} aria-hidden="true" />
        </button>
        <span className={styles.toolbarTitle} title={shop?.name}>{shop?.name || 'Retlex AI'}</span>
      </header>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>Retlex<span>AI</span></div>
        <WorkspaceMenu {...menuProps} />
      </aside>
      <dialog
        ref={dialog}
        id={menuId}
        className={styles.drawer}
        aria-label="Shop menu"
        onClose={() => setMenuOpen(false)}
        onClick={event => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className={styles.drawerInterior}>
          <div className={styles.drawerHeader}>
            <div className={styles.brand}>Retlex<span>AI</span></div>
            <button ref={closeButton} type="button" className={styles.iconButton} aria-label="Close shop menu" onClick={() => dialog.current?.close()}>
              <X size={21} aria-hidden="true" />
            </button>
          </div>
          <WorkspaceMenu {...menuProps} />
        </div>
      </dialog>
      <span className={styles.announcement} role="status">{pendingLabel && `Opening ${pendingLabel}…`}</span>
      {pendingLabel && <div className={styles.progress} aria-hidden="true" />}
    </>
  );
}
