'use client';

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, ArrowRight, Check, ChevronRight, Info, LoaderCircle, Package, Plus,
  RefreshCw, Search, ShoppingBag, Square, SquareCheck, X,
} from 'lucide-react';
import { authenticatedFetch as merchantFetch } from '@/lib/authenticated-fetch';
import { formatProductPackSize } from '@/lib/bill-utils';
import { CATEGORY_IMAGES, useHindi } from '@/lib/hindi-context';
import { catalogCache, persistentCatalogCache } from '@/lib/session-cache';
import { useShop } from '@/lib/shop-context';
import { getShopType, shopTypeName, type CatalogScope } from '@/lib/shop-types';
import styles from './catalog.module.css';

type CatalogProduct = Parameters<typeof formatProductPackSize>[0] & {
  id: string;
  name: string;
  localName?: string | null;
  localAliases?: string[];
  category?: string | null;
  price?: number;
  imageUrl?: string | null;
  shopType?: CatalogScope;
};

type Scope = 'shop' | 'universal' | 'all';

const PRODUCT_PAGE_SIZE = 24;
const formatCount = new Intl.NumberFormat('en-IN');
const getCategory = (product: CatalogProduct) => product.category || 'Uncategorized';
const getProductKey = (product: Pick<CatalogProduct, 'name'>) => (product.name || '').toLowerCase().trim();

const CatalogImage = memo(function CatalogImage({ src, size }: { src?: string | null; size: number }) {
  const [failedSrc, setFailedSrc] = useState<string>();
  return (
    <>
      <Package size={size} aria-hidden />
      {/* eslint-disable-next-line @next/next/no-img-element -- Catalog thumbnails can use arbitrary merchant image hosts. */}
      {!!src && failedSrc !== src && <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailedSrc(src)} />}
    </>
  );
});

const ProductCard = memo(function ProductCard({ product, name, added, selected, locked, onToggle }: {
  product: CatalogProduct;
  name: string;
  added: boolean;
  selected: boolean;
  locked: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className={styles.product}
      disabled={added || locked}
      aria-pressed={selected}
      aria-label={added ? name + ', already added' : name}
      onClick={() => onToggle(product.id)}
    >
      <div className={styles.productPhoto}>
        <CatalogImage src={product.imageUrl} size={26} />
        <span className={styles.productMark} data-added={added} aria-hidden>
          {added || selected ? <Check size={15} /> : <Plus size={15} />}
        </span>
      </div>
      <div className={styles.productDetails}>
        <span className={styles.productName}>{name}</span>
        <span className={styles.productPack}>{formatProductPackSize(product)}{added ? ' · Added' : ''}</span>
        {product.price != null && product.price > 0 && (
          <span className={styles.productPrice}>₹{formatCount.format(product.price)}</span>
        )}
      </div>
    </button>
  );
});

export default function CatalogSetupPage() {
  const router = useRouter();
  const { pName, catName } = useHindi();
  const { shop, shopId, loading: shopLoading, refreshShop } = useShop();
  const shopType = getShopType(shop || {});

  const [scope, setScope] = useState<Scope>('shop');
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [shopProductNames, setShopProductNames] = useState<Set<string>>(() => new Set());
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PRODUCT_PAGE_SIZE);
  const [finishing, setFinishing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; skipped: number } | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const viewHeadingRef = useRef<HTMLHeadingElement>(null);
  const categoryButtons = useRef(new Map<string, HTMLButtonElement>());
  const returnCategory = useRef<string | null>(null);

  const loadShopProducts = useCallback(async (signal?: AbortSignal) => {
    const res = await merchantFetch('/api/products?shopId=' + encodeURIComponent(shopId), { signal });
    if (!res.ok) throw new Error('Could not load your existing products.');
    const products: Pick<CatalogProduct, 'name'>[] = await res.json();
    return new Set(products.map(getProductKey));
  }, [shopId]);

  const reload = useCallback(async () => {
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setLoadingCatalog(true);
    setLoadError('');
    try {
      const [products, names] = await Promise.all([
        merchantFetch('/api/global-catalog?shopId=' + encodeURIComponent(shopId), { signal: request.signal })
          .then(async res => {
            if (!res.ok) throw new Error('Could not load the product catalog.');
            return res.json() as Promise<CatalogProduct[]>;
          }),
        loadShopProducts(request.signal),
      ]);
      if (request.signal.aborted) return;
      setCatalog(products);
      setShopProductNames(names);
      setHasLoaded(true);
    } catch (error) {
      if (!request.signal.aborted) setLoadError(error instanceof Error ? error.message : 'Could not load products.');
    } finally {
      if (!request.signal.aborted) setLoadingCatalog(false);
    }
  }, [loadShopProducts, shopId]);

  useEffect(() => {
    if (shopLoading) return;
    setSelected(new Set());
    setActiveCategory(null);
    setHasLoaded(false);
    void reload();
    return () => requestRef.current?.abort();
  }, [shopId, shopType, shopLoading, reload]);

  const normalizedSearch = search.toLowerCase().trim();
  const deferredSearch = useDeferredValue(normalizedSearch);
  const query = normalizedSearch ? deferredSearch : '';
  const searchPending = query !== normalizedSearch;
  const browseCategories = !activeCategory && !normalizedSearch;

  const filtered = useMemo(() => catalog.filter(product => {
    if (scope !== 'all' && (scope === 'universal') !== (product.shopType === 'universal')) return false;
    if (activeCategory && getCategory(product) !== activeCategory) return false;
    return !query
      || (product.name || '').toLowerCase().includes(query)
      || product.localName?.toLowerCase().includes(query)
      || product.localAliases?.some(alias => alias.toLowerCase().includes(query));
  }), [activeCategory, catalog, query, scope]);

  const availableIds = useMemo(
    () => new Set(catalog.filter(product => !shopProductNames.has(getProductKey(product))).map(product => product.id)),
    [catalog, shopProductNames],
  );
  const visibleSelection = useMemo(
    () => filtered.filter(product => availableIds.has(product.id)),
    [availableIds, filtered],
  );
  const selectedIds = useMemo(
    () => new Set([...selected].filter(id => availableIds.has(id))),
    [availableIds, selected],
  );

  const groups = useMemo(() => {
    const grouped = new Map<string, CatalogProduct[]>();
    for (const product of filtered) {
      const category = getCategory(product);
      const products = grouped.get(category);
      if (products) products.push(product);
      else grouped.set(category, [product]);
    }
    return [...grouped].sort(([a], [b]) => {
      if (a === 'Uncategorized') return 1;
      if (b === 'Uncategorized') return -1;
      return a.localeCompare(b);
    }).map(([category, products]) => ({
      category,
      products,
      available: products.filter(product => availableIds.has(product.id)),
      image: CATEGORY_IMAGES[category] || products.find(product => product.imageUrl)?.imageUrl,
    }));
  }, [availableIds, filtered]);

  const productGroups = useMemo(() => {
    let remaining = visibleLimit;
    const result = [];
    for (const group of groups) {
      if (remaining <= 0) break;
      const products = group.products.slice(0, remaining);
      result.push({ ...group, products });
      remaining -= products.length;
    }
    return result;
  }, [groups, visibleLimit]);

  useEffect(() => {
    if (activeCategory) {
      viewHeadingRef.current?.focus({ preventScroll: true });
      viewHeadingRef.current?.scrollIntoView({ block: 'start' });
    } else if (returnCategory.current && browseCategories) {
      categoryButtons.current.get(returnCategory.current)?.focus();
      returnCategory.current = null;
    }
  }, [activeCategory, browseCategories]);

  const toggleProduct = useCallback((id: string) => {
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  function toggleGroup(products: CatalogProduct[]) {
    setSelected(previous => {
      const next = new Set(previous);
      const allSelected = products.every(product => previous.has(product.id));
      for (const { id } of products) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  function chooseScope(nextScope: Scope) {
    if (nextScope === scope) return;
    returnCategory.current = null;
    setScope(nextScope);
    setActiveCategory(null);
    setSearch('');
    setVisibleLimit(PRODUCT_PAGE_SIZE);
  }

  function changeSearch(nextSearch: string) {
    returnCategory.current = null;
    setSearch(nextSearch);
    setActiveCategory(null);
    setVisibleLimit(PRODUCT_PAGE_SIZE);
  }

  function openCategory(category: string) {
    returnCategory.current = category;
    setVisibleLimit(PRODUCT_PAGE_SIZE);
    setActiveCategory(category);
  }

  async function finishSetup() {
    if (selectedIds.size || importing || finishing) return;
    setFinishing(true);
    setActionError('');
    try {
      const res = await merchantFetch('/api/shops/' + encodeURIComponent(shopId), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ catalogSetupComplete: true }),
      });
      if (!res.ok) throw new Error('Could not finish setup. Please retry.');
      catalogCache.clear();
      persistentCatalogCache.clear();
      await refreshShop();
      router.push('/' + shopId + '/billing');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not finish setup.');
      setFinishing(false);
    }
  }

  async function handleImport() {
    if (!selectedIds.size || importing || finishing || loadingCatalog || loadError) return;
    setImporting(true);
    setActionError('');
    setImportResult(null);
    try {
      const products = catalog.filter(product => selectedIds.has(product.id));
      const res = await merchantFetch('/api/global-catalog/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shopId, products }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not import the selected products.');
      setImportResult({ imported: data.imported, skipped: data.skipped });
      setSelected(new Set());
      catalogCache.clear();
      persistentCatalogCache.clear();
      try {
        setShopProductNames(await loadShopProducts());
      } catch {
        setLoadError('Products were imported. Refresh to see which products are now in your shop.');
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not import the selected products. Please retry.');
    } finally {
      setImporting(false);
    }
  }

  const isLoading = shopLoading || (loadingCatalog && !hasLoaded);
  const locked = importing || finishing || loadingCatalog || Boolean(loadError);
  const allSelected = Boolean(visibleSelection.length) && visibleSelection.every(product => selectedIds.has(product.id));
  const scopeName = shopTypeName(shopType);
  const setupHref = '/' + shopId + '/shop/setup';
  const scopes: { value: Scope; label: string }[] = [
    { value: 'shop', label: scopeName },
    { value: 'universal', label: 'Universal items' },
    { value: 'all', label: 'All products' },
  ];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.container}>
          <Link href={setupHref} className={styles.backLink}><ArrowLeft size={16} aria-hidden /> Shop setup</Link>
          <div className={styles.heading}>
            <span className={styles.headingIcon}><Package size={23} aria-hidden /></span>
            <div>
              <h1>{scopeName} catalog</h1>
              <p>{shop?.name ? 'Add products to ' + shop.name : 'Add products to your shop'}</p>
            </div>
          </div>
          {hasLoaded && (
            <dl className={styles.stats} aria-label="Catalog totals">
              <div><dt>Total products</dt><dd>{formatCount.format(catalog.length)}</dd></div>
              <div><dt>In your shop</dt><dd>{formatCount.format(catalog.length - availableIds.size)}</dd></div>
              <div><dt>New to import</dt><dd>{formatCount.format(availableIds.size)}</dd></div>
            </dl>
          )}
          <details className={styles.note}>
            <summary><Info size={16} aria-hidden /> Review sample prices before billing <ChevronRight size={13} aria-hidden /></summary>
            <p>Review the sample selling prices and costs before billing.{shopType === 'tent' ? ' Tent rates are per item per event. Adjust quantities and rates for each booking.' : ''}</p>
            <a href="/image-credits" target="_blank" rel="noreferrer">Representative images and photo credits</a>
          </details>
          <div className={styles.scopes} role="group" aria-label="Catalog sections">
            {scopes.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={scope === value} onClick={() => chooseScope(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.container}>
          <div className={styles.toolbarRow}>
            <div className={styles.search}>
              <Search size={18} aria-hidden />
              <input
                ref={searchRef}
                type="search"
                aria-label="Search products by name in English or Hindi"
                placeholder="Search products"
                value={search}
                onChange={event => changeSearch(event.target.value)}
              />
              {search && (
                <button type="button" className={styles.iconButton} aria-label="Clear search" onClick={() => {
                  changeSearch('');
                  searchRef.current?.focus();
                }}>
                  <X size={17} aria-hidden />
                </button>
              )}
            </div>
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Refresh catalog"
              title="Refresh catalog"
              disabled={loadingCatalog || importing || finishing}
              onClick={() => void reload()}
            >
              <RefreshCw size={18} className={loadingCatalog ? styles.spinning : undefined} aria-hidden />
            </button>
          </div>
          {hasLoaded && loadingCatalog && <span className="sr-only" role="status">Refreshing catalog…</span>}
          {loadError && (
            <div role="alert" className={styles.error}>
              <span>{loadError}</span>
              <button type="button" onClick={() => void reload()} disabled={loadingCatalog}>Retry</button>
            </div>
          )}
        </div>
      </div>

      <div className={styles.content}>
        {isLoading ? (
          <div className={styles.empty} role="status"><LoaderCircle size={22} className={styles.spinning} aria-hidden /> Loading catalog…</div>
        ) : !hasLoaded ? null : filtered.length === 0 ? (
          <div className={styles.empty} role="status">
            <Search size={23} aria-hidden />
            <strong>{searchPending ? 'Searching…' : normalizedSearch ? 'No matching products' : 'No products in this section'}</strong>
            {normalizedSearch && !searchPending && <span>Try a different product name.</span>}
            {activeCategory && <button type="button" className={styles.textButton} onClick={() => setActiveCategory(null)}>Back to categories</button>}
          </div>
        ) : (
          <>
            <div className={styles.viewHeader}>
              {activeCategory && (
                <button type="button" className={styles.iconButton} aria-label="Back to categories" onClick={() => setActiveCategory(null)}>
                  <ArrowLeft size={18} aria-hidden />
                </button>
              )}
              <div className={styles.viewTitle}>
                <h2 ref={viewHeadingRef} tabIndex={-1}>{browseCategories ? 'Categories' : activeCategory ? catName(activeCategory) : 'Search results'}</h2>
                <p role="status">
                  {searchPending
                    ? 'Updating results…'
                    : browseCategories
                      ? formatCount.format(groups.length) + ' categories'
                      : formatCount.format(filtered.length) + ' products · ' + formatCount.format(visibleSelection.length) + ' available'}
                </p>
              </div>
              {visibleSelection.length > 0 && (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  aria-label="Select all available products in this view"
                  aria-pressed={allSelected}
                  disabled={locked || searchPending}
                  onClick={() => toggleGroup(visibleSelection)}
                >
                  {allSelected ? <SquareCheck size={16} aria-hidden /> : <Square size={16} aria-hidden />}
                  {allSelected ? 'Deselect all' : 'Select all'}
                </button>
              )}
            </div>

            {browseCategories ? (
              <ul className={styles.categories}>
                {groups.map(({ category, products, available, image }) => {
                  const count = available.filter(product => selectedIds.has(product.id)).length;
                  const allCategorySelected = available.length > 0 && count === available.length;
                  return (
                    <li className={styles.category} data-selected={count > 0} key={category}>
                      <button
                        type="button"
                        className={styles.categoryBrowse}
                        ref={element => {
                          if (element) categoryButtons.current.set(category, element);
                          else categoryButtons.current.delete(category);
                        }}
                        onClick={() => openCategory(category)}
                      >
                        <div className={styles.categoryPhoto}><CatalogImage src={image} size={24} /></div>
                        <div className={styles.categoryDetails}>
                          <span>{catName(category)}</span>
                          <small>{formatCount.format(products.length)} items · {formatCount.format(available.length)} new</small>
                        </div>
                        <ChevronRight size={16} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className={styles.categorySelect}
                        disabled={!available.length || locked}
                        aria-pressed={allCategorySelected}
                        aria-label={'Select products in ' + catName(category)}
                        onClick={() => toggleGroup(available)}
                      >
                        {count ? <Check size={15} aria-hidden /> : available.length > 0 ? <Plus size={15} aria-hidden /> : null}
                        {!available.length ? 'Added' : allCategorySelected ? 'Selected' : count ? formatCount.format(count) + ' selected' : 'Select'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div aria-busy={searchPending}>
                {productGroups.map(({ category, products, available }) => (
                  <section key={category} className={styles.productSection}>
                    {!activeCategory && (
                      <div className={styles.sectionHeading}>
                        <h3>{catName(category)}</h3>
                        {available.length > 0 && (
                          <button
                            type="button"
                            className={styles.textButton}
                            disabled={locked || searchPending}
                            aria-pressed={available.every(product => selectedIds.has(product.id))}
                            onClick={() => toggleGroup(available)}
                          >
                            {available.every(product => selectedIds.has(product.id)) ? 'Deselect category' : 'Select category'}
                          </button>
                        )}
                      </div>
                    )}
                    <div className={styles.products}>
                      {products.map(product => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          name={pName(product.name, product.localName)}
                          added={!availableIds.has(product.id)}
                          selected={selectedIds.has(product.id)}
                          locked={locked || searchPending}
                          onToggle={toggleProduct}
                        />
                      ))}
                    </div>
                  </section>
                ))}
                {visibleLimit < filtered.length && (
                  <button type="button" className={styles.loadMore} onClick={() => setVisibleLimit(limit => limit + PRODUCT_PAGE_SIZE)} disabled={searchPending}>
                    Show more products <span>{formatCount.format(visibleLimit)} of {formatCount.format(filtered.length)}</span>
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {hasLoaded && (
        <footer className={styles.footer}>
          <div className={styles.container}>
            {actionError && <div className={styles.actionError} role="alert">{actionError}</div>}
            {importResult && (
              <div role="status" className={styles.success}>
                <Check size={16} aria-hidden /> Imported {formatCount.format(importResult.imported)} products
                {importResult.skipped > 0 && ' · ' + formatCount.format(importResult.skipped) + ' already existed'}
              </div>
            )}
            <div className={styles.footerActions}>
              <div className={styles.selection}>
                <span role="status">{selectedIds.size ? formatCount.format(selectedIds.size) + ' selected' : 'No products selected'}</span>
                {selectedIds.size > 0 && (
                  <button type="button" className={styles.textButton} disabled={importing} onClick={() => setSelected(new Set())}>Clear</button>
                )}
              </div>
              {selectedIds.size > 0 ? (
                <button type="button" className={styles.primaryButton} onClick={() => void handleImport()} disabled={locked}>
                  {importing ? <LoaderCircle className={styles.spinning} size={17} aria-hidden /> : <ShoppingBag size={17} aria-hidden />}
                  {importing ? 'Importing…' : 'Import ' + formatCount.format(selectedIds.size)}
                </button>
              ) : (
                <button type="button" className={styles.primaryButton} disabled={importing || finishing || loadingCatalog || Boolean(loadError)} onClick={() => void finishSetup()}>
                  {finishing ? 'Saving…' : shopProductNames.size ? 'Start billing' : 'Skip for now'}
                  {finishing ? <LoaderCircle className={styles.spinning} size={17} aria-hidden /> : <ArrowRight size={17} aria-hidden />}
                </button>
              )}
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
