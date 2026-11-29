'use client';
import { authenticatedFetch as merchantFetch } from '@/lib/authenticated-fetch';

/**
 * ShopSetupContent
 * ─────────────────────────────────────────────────────────────────────────────
 * Full shop management page with:
 *   1. Shop picker  — switch between existing shops
 *   2. Create shop  — create a brand-new shop
 *   3. Edit profile — update name / mobile / address / logo
 *   4. Worker QR    — printable/downloadable QR that opens /[shopId]/worker
 *   5. Customer QR  — printable/downloadable QR that opens /qr/[qrCodeId]
 *                     (customer orders page, no auth needed)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useState, useEffect, useId, useRef, useTransition, type KeyboardEvent } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Store, Save, Plus, ChevronDown, Check,
  Users, ShoppingBag, Package, Loader2, X, Printer, ExternalLink,
  Camera, Trash2, ShoppingCart, Tent, Lightbulb, ArrowRight,
} from 'lucide-react';
import type { Shop } from '@/types';
import { getShopType, shopEntryPath, SHOP_TYPES, type ShopType } from '@/lib/shop-types';
import styles from './ShopSetupContent.module.css';

const QRCodeDisplay = dynamic(() => import('@/components/QRCodeDisplay'), {
  loading: () => <p className="text-center text-sm text-slate-600" role="status">Preparing QR code…</p>,
});

const shopTypeIcons = { kirana: ShoppingCart, tent: Tent, electronics: Lightbulb };

// Remove Firebase Storage imports — logo is stored as base64 in Firestore
// via POST /api/shops/[shopId]/logo to avoid Storage auth issues.

/** Compress an image File to a JPEG data URL ≤ maxSizeKB. */
async function compressImage(file: File, maxDim = 300, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
          else       { w = Math.round(w * maxDim / h); h = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

interface Props {
  shop: Shop;
  shopId: string;
  onSaved?: () => Promise<void>;
}

// ── tiny tab type ─────────────────────────────────────────────────────────────
type Tab = 'profile' | 'worker-qr' | 'customer-qr';

export default function ShopSetupContent({ shop, shopId, onSaved }: Props) {
  const router = useRouter();
  const panelId = useId();
  const [activeTab, setActiveTab] = useState<Tab>('profile');

  // ── profile form ──────────────────────────────────────────────────────────
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [formData, setFormData] = useState({
    name: shop.name || '',
    mobile: shop.mobile || '',
    address: shop.address || '',
    shopType: getShopType(shop),
  });

  // keep form in sync if parent refreshes shop
  const name = shop.name || '';
  const mobile = shop.mobile || '';
  const address = shop.address || '';
  const shopType = getShopType(shop);
  useEffect(() => {
    setFormData({ name, mobile, address, shopType });
  }, [name, mobile, address, shopType]);

  const editProfile = (values: Partial<typeof formData>) => {
    setFormData(current => ({ ...current, ...values }));
    setSaveFeedback(null);
  };

  // ── logo upload ────────────────────────────────────────────────────────────
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(shop.logoUrl || null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);

  // keep logo preview in sync when shop refreshes
  useEffect(() => {
    setLogoPreview(shop.logoUrl || null);
  }, [shop.logoUrl]);

  const handleLogoSelect = async (file: File | null) => {
    if (!file || uploadingLogo || saving) return;
    if (!file.type.startsWith('image/')) {
      setLogoError('Please select an image file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setLogoError('Image must be under 5 MB.');
      return;
    }

    setLogoError(null);
    setUploadingLogo(true);

    try {
      // Compress to ≤ 300×300 JPEG — keeps the Firestore payload small
      const compressed = await compressImage(file);

      // Show preview immediately (local data URL)
      setLogoPreview(compressed);

      // Send to server — stored as base64 in Firestore, no Storage auth needed
      const res = await merchantFetch(`/api/shops/${shopId}/logo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: compressed }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Server error ${res.status}`);
      }

      await onSaved?.();
    } catch (error) {
      setLogoError(error instanceof Error ? error.message : 'Upload failed');
      setLogoPreview(shop.logoUrl || null);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (uploadingLogo || saving || !confirm('Remove the shop logo?')) return;
    setUploadingLogo(true);
    setLogoError(null);

    try {
      const res = await merchantFetch(`/api/shops/${shopId}/logo`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Server error ${res.status}`);
      }
      setLogoPreview(null);
      await onSaved?.();
    } catch (error) {
      setLogoError(error instanceof Error ? error.message : 'Failed to remove logo');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || uploadingLogo) return;
    setSaving(true);
    setSaveFeedback(null);
    try {
      const res = await merchantFetch(`/api/shops/${shopId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      if (res.ok) {
        setSaveFeedback({ error: false, text: 'Profile saved.' });
        await onSaved?.();
      } else {
        const data = await res.json().catch(() => null);
        setSaveFeedback({ error: true, text: data?.error || 'Could not save the profile. Try again.' });
      }
    } catch {
      setSaveFeedback({ error: true, text: 'Could not save the profile. Try again.' });
    } finally {
      setSaving(false);
    }
  };

  // ── shop picker / create ──────────────────────────────────────────────────
  const [allShops, setAllShops] = useState<Shop[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loadingShops, setLoadingShops] = useState(false);
  const [shopsError, setShopsError] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [switching, startNavigation] = useTransition();
  const [newShop, setNewShop] = useState({ name: '', mobile: '', address: '', shopType: '' as ShopType | '' });
  const pickerRef = useRef<HTMLDivElement>(null);
  const pickerTriggerRef = useRef<HTMLButtonElement>(null);
  const createCategoryRef = useRef<HTMLSelectElement>(null);
  const createTriggerRef = useRef<HTMLButtonElement>(null);
  const fetchedShopsAt = useRef(0);
  const fetchingShops = useRef(false);

  const loadShops = async () => {
    if (fetchingShops.current || Date.now() - fetchedShopsAt.current < 30_000) return;
    fetchingShops.current = true;
    setLoadingShops(true);
    setShopsError(false);
    try {
      const res = await merchantFetch('/api/shops');
      if (!res.ok) throw new Error('Shop list request failed');
      setAllShops(await res.json());
      fetchedShopsAt.current = Date.now();
    } catch {
      setShopsError(true);
    } finally {
      fetchingShops.current = false;
      setLoadingShops(false);
    }
  };

  const togglePicker = () => {
    if (!pickerOpen) void loadShops();
    setPickerOpen(!pickerOpen);
  };

  const closePicker = () => {
    setPickerOpen(false);
    pickerTriggerRef.current?.focus();
  };

  useEffect(() => {
    if (!pickerOpen) return;
    const handler = (e: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') closePicker();
    };
    document.addEventListener('pointerdown', handler);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handler);
      document.removeEventListener('keydown', handleKey);
    };
  }, [pickerOpen]);

  useEffect(() => {
    if (pickerOpen && showCreateForm) createCategoryRef.current?.focus();
  }, [pickerOpen, showCreateForm]);

  const switchShop = (id: string) => {
    closePicker();
    if (id === shopId) return;
    try { localStorage.setItem('lastShopId', id); } catch {}
    startNavigation(() => router.push(`/${encodeURIComponent(id)}/shop/setup`));
  };

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || !newShop.name.trim() || !newShop.mobile.trim() || !newShop.shopType) return;
    setCreating(true);
    setCreateError('');
    try {
      const res = await merchantFetch('/api/shops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newShop),
      });
      if (res.ok) {
        const created: Shop = await res.json();
        try { localStorage.setItem('lastShopId', created.id); } catch {}
        setPickerOpen(false);
        startNavigation(() => router.push(shopEntryPath(created)));
      } else {
        const err = await res.json().catch(() => null);
        setCreateError(err?.error || 'Could not create the shop. Try again.');
      }
    } catch {
      setCreateError('Could not create the shop. Try again.');
    } finally {
      setCreating(false);
    }
  };

  // ── URLs ──────────────────────────────────────────────────────────────────
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const workerTab = activeTab === 'worker-qr';
  const qrUrl = `${origin}/${shopId}/${workerTab ? 'worker' : 'customer'}`;

  // ── tabs config ───────────────────────────────────────────────────────────
  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'profile',     label: 'Profile',     icon: <Store size={16} aria-hidden="true" /> },
    { id: 'worker-qr',  label: 'Worker QR',   icon: <Users size={16} aria-hidden="true" /> },
    { id: 'customer-qr',label: 'Customer QR', icon: <ShoppingBag size={16} aria-hidden="true" /> },
  ];

  const handleTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let target: number;
    switch (event.key) {
      case 'ArrowLeft': target = (index + tabs.length - 1) % tabs.length; break;
      case 'ArrowRight': target = (index + 1) % tabs.length; break;
      case 'Home': target = 0; break;
      case 'End': target = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setActiveTab(tabs[target].id);
    document.getElementById(`${panelId}-tab-${tabs[target].id}`)?.focus();
  };

  const shopOptions = [shop, ...allShops.filter(option => option.id !== shopId)];

  return (
    <div className={styles.page}>
      <div className={styles.content}>

        {/* ── Page header + shop switcher ─────────────────────────────────── */}
        <header className={styles.header}>
          <div>
            <h1>Shop Setup</h1>
            <p>Manage your shop profile and access QR codes.</p>
          </div>

          {/* Shop switcher button */}
          <div className={styles.picker} ref={pickerRef}>
            <button
              type="button"
              ref={pickerTriggerRef}
              aria-expanded={pickerOpen}
              aria-controls={`${panelId}-shops`}
              onClick={togglePicker}
              disabled={switching}
              className={styles.pickerButton}
            >
              <span className={styles.iconTile}><Store size={16} aria-hidden="true" /></span>
              <span className="min-w-0 text-left">
                <small className="block text-xs text-slate-600">{switching ? 'Switching shop…' : 'Current shop'}</small>
                <strong className="block truncate text-sm font-semibold">{shop.name}</strong>
              </span>
              <ChevronDown size={16} className="text-slate-500" aria-hidden="true" />
            </button>

            {/* Dropdown */}
            {pickerOpen && (
              <div id={`${panelId}-shops`} className={styles.dropdown}>
                <div className="p-3 border-b border-slate-100 flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-800">Your shops</span>
                  <button type="button" aria-label="Close shop picker" onClick={closePicker} className={styles.closeButton}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>

                {/* Shop list */}
                <div className="max-h-52 overflow-y-auto" hidden={showCreateForm}>
                  {shopOptions.map(s => (
                      <button
                        key={s.id}
                        type="button"
                        aria-current={s.id === shopId ? 'true' : undefined}
                        disabled={creating}
                        onClick={() => switchShop(s.id)}
                        className={styles.shopOption}
                      >
                        <span className={styles.iconTile}><Store size={15} aria-hidden="true" /></span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-slate-800 truncate">{s.name}</p>
                          <p className="text-xs text-slate-600 truncate">{s.mobile}</p>
                        </div>
                        {s.id === shopId && <Check size={16} className="text-blue-800 shrink-0" aria-hidden="true" />}
                      </button>
                    ))}
                  {loadingShops && <p className="px-4 py-2 text-sm text-slate-600" role="status">Checking for shops…</p>}
                  {shopsError && (
                    <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
                      <p role="status" className="text-slate-700">Could not load your other shops.</p>
                      <button type="button" className="min-h-11 font-semibold text-blue-800 underline" onClick={loadShops}>Try again</button>
                    </div>
                  )}
                </div>

                {/* Create new shop */}
                <div className="border-t border-slate-100 p-3">
                  {!showCreateForm ? (
                    <button
                      ref={createTriggerRef}
                      type="button"
                      onClick={() => setShowCreateForm(true)}
                      className={`${styles.primaryButton} w-full`}
                    >
                      <Plus size={15} />
                      Create New Shop
                    </button>
                  ) : (
                    <form onSubmit={handleCreateShop} className="space-y-3">
                      <p className="text-sm font-semibold text-slate-800">New shop details</p>
                      <label className="block text-xs font-medium text-slate-600">Shop category
                        <select ref={createCategoryRef} required value={newShop.shopType} onChange={e => setNewShop({ ...newShop, shopType: e.target.value as ShopType })} className="mt-1">
                          <option value="" disabled>Choose a category</option>
                          {SHOP_TYPES.map(type => <option key={type.id} value={type.id}>{type.name}</option>)}
                        </select>
                      </label>
                      <input
                        required
                        type="text"
                        aria-label="Shop name"
                        placeholder="Shop name"
                        value={newShop.name}
                        onChange={e => setNewShop({ ...newShop, name: e.target.value })}
                      />
                      <input
                        required
                        type="tel"
                        aria-label="Mobile number"
                        placeholder="Mobile number"
                        value={newShop.mobile}
                        onChange={e => setNewShop({ ...newShop, mobile: e.target.value })}
                      />
                      <input
                        type="text"
                        aria-label="Address (optional)"
                        placeholder="Address (optional)"
                        value={newShop.address}
                        onChange={e => setNewShop({ ...newShop, address: e.target.value })}
                      />
                      {createError && <p role="alert" className="text-sm text-rose-700">{createError}</p>}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={creating}
                          onClick={() => {
                            setShowCreateForm(false);
                            setCreateError('');
                            requestAnimationFrame(() => createTriggerRef.current?.focus());
                          }}
                          className={`${styles.secondaryButton} flex-1`}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={creating}
                          className={`${styles.primaryButton} flex-1`}
                        >
                          {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                          {creating ? 'Creating…' : 'Create'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        {/* ── Tab bar ─────────────────────────────────────────────────────── */}
        <div className={styles.tabs} role="tablist" aria-label="Shop settings">
          {tabs.map((t, index) => (
            <button
              key={t.id}
              id={`${panelId}-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              aria-controls={`${panelId}-${t.id}`}
              tabIndex={activeTab === t.id ? 0 : -1}
              onClick={() => setActiveTab(t.id)}
              onKeyDown={event => handleTabKey(event, index)}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <section id={`${panelId}-${activeTab}`} role="tabpanel" aria-labelledby={`${panelId}-tab-${activeTab}`} tabIndex={0}>

          {/* ── Tab: Profile ────────────────────────────────────────────────── */}
          {activeTab === 'profile' && (
            <div className={styles.surface}>
              <div className={styles.sectionHeading}>
                <h2>Shop profile</h2>
                <p>Update the details your shop uses for billing.</p>
              </div>

              <form onSubmit={handleSave}>
                <fieldset disabled={saving} className={styles.fields}>
                  <label>
                    <span>Shop name <span className="text-blue-800">*</span></span>
                    <input
                      required type="text"
                      autoComplete="organization"
                      value={formData.name}
                      onChange={e => editProfile({ name: e.target.value })}
                      placeholder="e.g. Sharma Kirana Store"
                    />
                  </label>
                  <label>
                    <span>Mobile number <span className="text-blue-800">*</span></span>
                    <input
                      required type="tel"
                      autoComplete="tel"
                      value={formData.mobile}
                      onChange={e => editProfile({ mobile: e.target.value })}
                      placeholder="e.g. 9876543210"
                    />
                  </label>
                  <label className="sm:col-span-2">
                    <span>Address <small className="font-normal text-slate-600">(optional)</small></span>
                    <textarea
                      rows={2}
                      autoComplete="street-address"
                      value={formData.address}
                      onChange={e => editProfile({ address: e.target.value })}
                      placeholder="Full shop address…"
                    />
                  </label>
                </fieldset>

                <div className={styles.section}>
                  <fieldset disabled={saving} aria-describedby={`${panelId}-category-hint`}>
                    <legend className={styles.sectionTitle}>Shop category</legend>
                    <p id={`${panelId}-category-hint`} className={styles.hint}>Your category determines catalog suggestions. Universal items are available to every shop.</p>
                    <div className={styles.categoryOptions}>
                      {SHOP_TYPES.map(type => {
                        const Icon = shopTypeIcons[type.id];
                        return (
                          <label key={type.id} className={styles.category}>
                            <span className={styles.iconTile}><Icon size={18} aria-hidden="true" /></span>
                            <span>
                              <strong>{type.name} <small lang="hi">{type.localName}</small></strong>
                              <span className={styles.hint}>{type.description}</span>
                            </span>
                            <input
                              type="radio"
                              name="shopType"
                              value={type.id}
                              required
                              checked={formData.shopType === type.id}
                              onChange={() => editProfile({ shopType: type.id })}
                            />
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                </div>

                {/* ── Shop Logo ─────────────────────────────────────────────── */}
                <section className={styles.section} aria-labelledby={`${panelId}-logo`}>
                  <div className={styles.sectionHeading}>
                    <h3 id={`${panelId}-logo`}>Shop logo</h3>
                    <p>Shown in your shop menu. Image files up to 5 MB.</p>
                  </div>

                  <div className="flex items-center gap-3.5">
                    <div className={styles.logo}>
                      {logoPreview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={logoPreview} alt="Shop logo" className="w-full h-full object-cover" />
                      ) : (
                        <Store size={24} className="text-slate-500" aria-hidden="true" />
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        disabled={uploadingLogo || saving}
                        className={styles.secondaryButton}
                      >
                        {uploadingLogo ? <Loader2 size={15} className={styles.spinner} aria-hidden="true" /> : <Camera size={15} aria-hidden="true" />}
                        {uploadingLogo ? 'Updating…' : logoPreview ? 'Change logo' : 'Upload logo'}
                      </button>
                      {logoPreview && (
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          disabled={uploadingLogo || saving}
                          className={`${styles.secondaryButton} ${styles.removeButton}`}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          Remove logo
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Hidden file input */}
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => {
                      const file = e.currentTarget.files?.[0] ?? null;
                      e.currentTarget.value = '';
                      void handleLogoSelect(file);
                    }}
                  />

                  <p className={`${styles.feedback} text-rose-700`} role="status">{logoError}</p>
                </section>

                <div className={styles.formFooter}>
                  <p className={`${styles.feedback} ${saveFeedback?.error ? 'text-rose-700' : 'text-blue-800'}`} role="status">{saveFeedback?.text}</p>
                  <button disabled={saving || uploadingLogo} type="submit" className={styles.primaryButton}>
                    {saving ? <Loader2 size={17} className={styles.spinner} aria-hidden="true" /> : <Save size={17} aria-hidden="true" />}
                    {saving ? 'Saving…' : 'Save profile'}
                  </button>
                </div>
              </form>

              {/* Quick links */}
              <Link
                href={`/${shopId}/shop/catalog-setup`}
                className={styles.catalogLink}
              >
                <span className={styles.iconTile}><Package size={18} aria-hidden="true" /></span>
                <span><strong>Product catalog</strong><small>Browse products and universal items</small></span>
                <ArrowRight size={17} className="ml-auto shrink-0 text-slate-500" aria-hidden="true" />
              </Link>
            </div>
          )}

          {activeTab !== 'profile' && (
            <div className={`${styles.surface} space-y-4`} key={activeTab}>
              <header className={styles.sectionHeading}>
                <h2>{workerTab ? 'Worker QR code' : 'Customer QR code'}</h2>
                <p>
                  {workerTab
                    ? 'Share this code with your staff so they can open the order queue.'
                    : 'Display this code at checkout so customers can find bills and place orders.'}
                </p>
              </header>
              <QRCodeDisplay
                url={qrUrl}
                label={workerTab ? 'Worker Order Queue' : 'View Your Bill'}
                sublabel={shop.name}
                headerBg="bg-blue-800"
                headerText="text-white"
                size={220}
              />
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="mb-1 text-sm font-semibold text-slate-700">{workerTab ? 'Order queue link' : 'Customer page link'}</p>
                <a href={qrUrl} target="_blank" rel="noreferrer" className="break-all text-sm text-blue-800 underline">
                  {qrUrl}
                </a>
              </div>
              {!workerTab && (
                <div className="mx-auto flex w-full max-w-xs flex-wrap gap-2">
                  <a href={qrUrl} target="_blank" rel="noreferrer" className={`${styles.secondaryButton} flex-1`}>
                    <ExternalLink size={16} aria-hidden="true" /> Preview
                  </a>
                  <a href={`/${shopId}/customer/print`} target="_blank" rel="noreferrer" className={`${styles.primaryButton} flex-1`}>
                    <Printer size={16} aria-hidden="true" /> Print poster
                  </a>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
