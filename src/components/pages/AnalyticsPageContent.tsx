'use client';

import { useEffect, useState } from 'react';
import { ChartColumn, CircleAlert, IndianRupee, RotateCw, TrendingUp } from 'lucide-react';
import { authenticatedFetch as merchantFetch } from '@/lib/authenticated-fetch';
import type { Bill, Shop } from '@/types';
import styles from './AnalyticsPageContent.module.css';

interface Props {
  shop: Shop;
  shopId: string;
}

const periods = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
] as const;

type Period = typeof periods[number]['id'];
type Totals = { sales: number; profit: number; count: number };
type ProductSales = { name: string; quantity: number; revenue: number };

const formatMoney = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format;

const formatCount = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 20 }).format;

function addBill(totals: Totals, bill: Bill) {
  totals.sales += bill.totalAmount;
  totals.profit += bill.profit;
  totals.count += 1;
}

function summarizeBills(bills: Bill[]) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startOfWeek = new Date(today);
  startOfWeek.setDate(today.getDate() - today.getDay());
  const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);

  const byPeriod: Record<Period, Totals> = {
    today: { sales: 0, profit: 0, count: 0 },
    week: { sales: 0, profit: 0, count: 0 },
    month: { sales: 0, profit: 0, count: 0 },
  };
  const lifetime = { sales: 0, profit: 0, count: 0 };
  const productSales = new Map<string, ProductSales>();
  let unpaid = 0;

  for (const bill of bills) {
    const date = new Date(bill.createdAt || 0);
    if (date >= today) addBill(byPeriod.today, bill);
    if (date >= startOfWeek) addBill(byPeriod.week, bill);
    if (date >= startOfMonth) addBill(byPeriod.month, bill);
    addBill(lifetime, bill);
    if (bill.status === 'UNPAID') unpaid += bill.totalAmount;

    for (const item of bill.items) {
      const product = productSales.get(item.name);
      if (product) {
        product.quantity += item.quantity;
        product.revenue += item.total;
      } else {
        productSales.set(item.name, { name: item.name, quantity: item.quantity, revenue: item.total });
      }
    }
  }

  const topProducts = [...productSales.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  return { byPeriod, lifetime, unpaid, topProducts };
}

type Report = ReturnType<typeof summarizeBills>;
type LoadResult = { shopId: string; attempt: number; report: Report | null };

export default function AnalyticsPageContent({ shop, shopId }: Props) {
  const [period, setPeriod] = useState<Period>('today');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<LoadResult | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadAnalytics() {
      try {
        const params = new URLSearchParams({ shopId });
        const response = await merchantFetch('/api/bills?' + params, { signal: controller.signal });
        if (!response.ok) throw new Error('Bills request failed');
        const bills: unknown = await response.json();
        if (!Array.isArray(bills)) throw new Error('Invalid bills response');
        if (controller.signal.aborted) return;
        setResult({ shopId, attempt, report: summarizeBills(bills) });
      } catch {
        if (!controller.signal.aborted) setResult({ shopId, attempt, report: null });
      }
    }

    void loadAnalytics();
    return () => controller.abort();
  }, [shopId, attempt]);

  const current = result?.shopId === shopId && result.attempt === attempt ? result : null;
  const report = current?.report;
  const stats = report?.byPeriod[period];

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.pageIcon}><ChartColumn aria-hidden="true" size={23} /></div>
          <div>
            <h1>Analytics</h1>
            <p>{shop.name}</p>
          </div>
        </header>

        {!current ? (
          <div className={styles.loading} role="status">
            <span>Loading analytics…</span>
            <div className={styles.placeholder} aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </div>
        ) : !report || !stats ? (
          <div className={styles.error}>
            <p role="alert"><CircleAlert size={19} aria-hidden="true" /> Couldn’t load analytics.</p>
            <button type="button" className={styles.retry} onClick={() => setAttempt(value => value + 1)}>
              <RotateCw size={16} aria-hidden="true" /> Try again
            </button>
          </div>
        ) : (
          <>
            <section className={styles.overview} aria-labelledby="sales-heading">
              <div className={styles.overviewHeader}>
                <h2 id="sales-heading">Sales overview</h2>
                <div className={styles.periods} role="group" aria-label="Sales period">
                  {periods.map(option => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={period === option.id}
                      onClick={() => setPeriod(option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <dl className={styles.metrics} aria-live="polite" aria-atomic="true">
                <div>
                  <dt>Sales</dt>
                  <dd>{formatMoney(stats.sales)}</dd>
                </div>
                <div>
                  <dt>Profit</dt>
                  <dd data-tone={stats.profit < 0 ? 'negative' : 'positive'}>{formatMoney(stats.profit)}</dd>
                </div>
                <div>
                  <dt>Bills generated</dt>
                  <dd>{formatCount(stats.count)}</dd>
                </div>
              </dl>
            </section>

            <div className={styles.details}>
              <section className={styles.panel} aria-labelledby="products-heading">
                <div className={styles.panelHeader}>
                  <TrendingUp size={20} aria-hidden="true" />
                  <h2 id="products-heading">Top selling products</h2>
                </div>
                {report.topProducts.length === 0 ? (
                  <p className={styles.empty}>Products will appear here after you record a sale.</p>
                ) : (
                  <ol className={styles.products} role="list">
                    {report.topProducts.map((product, index) => (
                      <li key={product.name} className={styles.product}>
                        <span className={styles.rank} aria-hidden="true">{index + 1}</span>
                        <div className={styles.productInfo}>
                          <p>{product.name}</p>
                          <span>{formatCount(product.quantity)} {product.quantity === 1 ? 'item' : 'items'} sold</span>
                        </div>
                        <span className={styles.revenue}>{formatMoney(product.revenue)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section className={styles.panel} aria-labelledby="finance-heading">
                <div className={styles.panelHeader}>
                  <IndianRupee size={20} aria-hidden="true" />
                  <h2 id="finance-heading">Financial summary</h2>
                </div>
                <p className={styles.panelSubtitle}>Across all generated bills</p>
                <dl className={styles.finances}>
                  <div>
                    <dt>Total revenue</dt>
                    <dd>{formatMoney(report.lifetime.sales)}</dd>
                  </div>
                  <div>
                    <dt>Total profit</dt>
                    <dd data-tone={report.lifetime.profit < 0 ? 'negative' : 'positive'}>
                      {formatMoney(report.lifetime.profit)}
                    </dd>
                  </div>
                  <div>
                    <dt>Unpaid balance</dt>
                    <dd data-tone={report.unpaid > 0 ? 'outstanding' : undefined}>
                      {formatMoney(report.unpaid)}
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
