/**
 * Dashboard presentation model. Pure data only — no fetch, no framework.
 * The demo fixture is explicitly labelled so it can never be mistaken for
 * live store data; live values replace it when the analytics read APIs land.
 */

export type DashboardSource = "demo" | "live";

export interface Metric {
  key: string;
  label: string;
  value: string;
  delta: string;
  positive: boolean;
  series: readonly number[];
}

export interface SalesPoint {
  label: string;
  current: number;
  previous: number;
}

export interface FunnelStep {
  label: string;
  value: number;
}

export interface TopProduct {
  name: string;
  revenue: string;
  units: number;
}

export interface AttentionItem {
  key: string;
  label: string;
  count: number;
  detail: string;
  tone: "neutral" | "warning" | "critical";
}

export interface ServiceHealth {
  name: string;
  status: "healthy" | "degraded" | "down";
}

export interface OpsHealth {
  cpu: number;
  memory: number;
  disk: number;
  services: readonly ServiceHealth[];
  consumerLag: number;
  dlqDepth: number;
  lastBackup: string;
  deployedCommit: string;
}

export interface RecentOrder {
  id: string;
  customer: string;
  total: string;
  status: string;
  placed: string;
}

export interface DashboardModel {
  source: DashboardSource;
  range: string;
  configVersion: string;
  storefrontStatus: string;
  hero: Metric;
  metrics: readonly Metric[];
  sales: readonly SalesPoint[];
  funnel: readonly FunnelStep[];
  topProducts: readonly TopProduct[];
  attention: readonly AttentionItem[];
  ops: OpsHealth;
  orders: readonly RecentOrder[];
}

export const DASHBOARD_DEMO: DashboardModel = {
  source: "demo",
  range: "Last 7 days",
  configVersion: "2.2.0",
  storefrontStatus: "connected",
  hero: {
    key: "net-sales",
    label: "Net sales",
    value: "$18,492.60",
    delta: "+12.4%",
    positive: true,
    series: [8, 11, 9, 14, 12, 18, 21],
  },
  metrics: [
    { key: "orders", label: "Orders", value: "184", delta: "+8.2%", positive: true, series: [12, 15, 13, 18, 16, 22, 24] },
    { key: "aov", label: "Avg order value", value: "$100.50", delta: "+3.9%", positive: true, series: [9, 10, 11, 10, 12, 13, 14] },
    { key: "conversion", label: "Conversion", value: "2.84%", delta: "-0.3%", positive: false, series: [14, 13, 15, 12, 13, 11, 10] },
    { key: "sessions", label: "Sessions", value: "6,481", delta: "+15.1%", positive: true, series: [10, 12, 14, 13, 17, 19, 23] },
    { key: "refunds", label: "Refunds", value: "$412.00", delta: "-18.6%", positive: true, series: [18, 16, 14, 12, 11, 9, 7] },
    { key: "gst", label: "GST collected", value: "$2,214.20", delta: "+11.8%", positive: true, series: [7, 9, 8, 12, 11, 15, 18] },
  ],
  sales: [
    { label: "Mon", current: 2100, previous: 1800 },
    { label: "Tue", current: 2600, previous: 2200 },
    { label: "Wed", current: 2400, previous: 2500 },
    { label: "Thu", current: 3100, previous: 2600 },
    { label: "Fri", current: 2900, previous: 2700 },
    { label: "Sat", current: 3600, previous: 3000 },
    { label: "Sun", current: 3300, previous: 3100 },
  ],
  funnel: [
    { label: "Sessions", value: 6481 },
    { label: "Product views", value: 3120 },
    { label: "Added to cart", value: 1210 },
    { label: "Checkouts", value: 642 },
    { label: "Orders", value: 184 },
  ],
  topProducts: [
    { name: "Linen Overshirt", revenue: "$4,210", units: 42 },
    { name: "Everyday Tee", revenue: "$3,180", units: 106 },
    { name: "Winter Knit", revenue: "$2,940", units: 31 },
    { name: "Canvas Tote", revenue: "$1,620", units: 81 },
  ],
  attention: [
    { key: "unfulfilled", label: "Unfulfilled orders", count: 12, detail: "Need shipment", tone: "warning" },
    { key: "abandoned", label: "Abandoned carts", count: 37, detail: "$1,940 recoverable", tone: "neutral" },
    { key: "low-stock", label: "Low stock products", count: 8, detail: "Below reorder point", tone: "warning" },
    { key: "failed-payments", label: "Failed payments", count: 3, detail: "Retry or contact buyer", tone: "critical" },
    { key: "webhooks", label: "Failed webhooks", count: 1, detail: "Retry pending", tone: "critical" },
  ],
  ops: {
    cpu: 38,
    memory: 61,
    disk: 44,
    services: [
      { name: "auth", status: "healthy" },
      { name: "catalog", status: "healthy" },
      { name: "cart", status: "healthy" },
      { name: "order", status: "healthy" },
      { name: "cms", status: "healthy" },
      { name: "analytics", status: "degraded" },
      { name: "notify", status: "healthy" },
    ],
    consumerLag: 4,
    dlqDepth: 1,
    lastBackup: "02:15 UTC",
    deployedCommit: "4d70d47",
  },
  orders: [
    { id: "#1042", customer: "A. Mehta", total: "$128.00", status: "paid", placed: "2 min ago" },
    { id: "#1041", customer: "S. Kumar", total: "$64.50", status: "pending", placed: "18 min ago" },
    { id: "#1040", customer: "R. Singh", total: "$210.00", status: "fulfilled", placed: "1 hr ago" },
    { id: "#1039", customer: "P. Sharma", total: "$89.90", status: "refunded", placed: "3 hrs ago" },
  ],
};

/** Format a small series into an SVG polyline point string. */
export function sparkPoints(series: readonly number[], width = 120, height = 32): string {
  if (series.length === 0) return "";
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  return series
    .map((value, index) => {
      const x = (index / Math.max(1, series.length - 1)) * width;
      const y = height - ((value - min) / span) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}
