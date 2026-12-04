"use client";

import {
  Activity, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight,
  CreditCard, Package, Server, ShoppingCart,
} from "lucide-react";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Progress, Separator, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsList, TabsTrigger } from "@/components/shadcn";
import type { DashboardModel as ConfigModel } from "@/lib/config/model";
import { DASHBOARD_DEMO, sparkPoints, type Metric } from "@/lib/dashboard/model";

function Sparkline({ series, positive }: { series: readonly number[]; positive: boolean }) {
  return (
    <svg viewBox="0 0 120 32" className="h-8 w-28" role="img" aria-label="Trend">
      <polyline
        points={sparkPoints(series)}
        fill="none"
        stroke={positive ? "var(--chart-2)" : "var(--destructive)"}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Delta({ metric }: { metric: Metric }) {
  const Icon = metric.positive ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${metric.positive ? "text-chart-2" : "text-destructive"}`}>
      <Icon className="size-3.5" aria-hidden="true" /> {metric.delta}
    </span>
  );
}

function MetricCard({ metric }: { metric: Metric }) {
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="flex-row items-center justify-between px-4">
        <CardTitle>{metric.label}</CardTitle>
        <Sparkline series={metric.series} positive={metric.positive} />
      </CardHeader>
      <CardContent className="flex items-end justify-between px-4">
        <span className="numeric text-2xl font-semibold tracking-tight">{metric.value}</span>
        <Delta metric={metric} />
      </CardContent>
    </Card>
  );
}

function SalesChart() {
  const points = DASHBOARD_DEMO.sales;
  const max = Math.max(...points.flatMap((point) => [point.current, point.previous]));
  const width = 640;
  const height = 180;
  const path = (key: "current" | "previous") =>
    points
      .map((point, index) => {
        const x = (index / Math.max(1, points.length - 1)) * width;
        const y = height - (point[key] / max) * (height - 12);
        return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  return (
    <div className="px-5 pb-5">
      <div className="flex items-center gap-4 pb-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-primary" /> This period</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-muted-foreground" /> Previous period</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" role="img" aria-label="Sales over time">
        <path d={path("previous")} fill="none" stroke="var(--muted-foreground)" strokeWidth="1.5" strokeDasharray="4 4" />
        <path d={path("current")} fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinejoin="round" />
        {points.map((point, index) => (
          <text key={point.label} x={(index / Math.max(1, points.length - 1)) * width} y={height + 12} textAnchor="middle" className="fill-muted-foreground text-[10px]">
            {point.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

export default function DashboardView({ model }: { model: ConfigModel }) {
  const demo = DASHBOARD_DEMO;
  return (
    <div className="flex flex-col gap-6" data-demo={demo.source === "demo" ? "true" : "false"}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Store overview</h1>
          <p className="text-sm text-muted-foreground">Performance, priorities and system health at a glance</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant="muted">Demo data</Badge>
          <Tabs defaultValue="7d">
            <TabsList>
              <TabsTrigger value="today">Today</TabsTrigger>
              <TabsTrigger value="7d">7 days</TabsTrigger>
              <TabsTrigger value="30d">30 days</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </header>

      <Card className="gap-3 border-primary/15 bg-card py-6">
        <CardHeader className="flex-row items-end justify-between px-6">
          <div>
            <CardDescription>{demo.hero.label} · {demo.range}</CardDescription>
            <p className="numeric mt-2 text-4xl font-semibold tracking-tight">{demo.hero.value}</p>
            <div className="mt-2 flex items-center gap-2"><Delta metric={demo.hero} /><span className="text-xs text-muted-foreground">vs previous period</span></div>
          </div>
          <Sparkline series={demo.hero.series} positive={demo.hero.positive} />
        </CardHeader>
        <CardContent className="flex flex-wrap gap-4 px-6 text-xs text-muted-foreground">
          <span data-config-version={model.version}>Config {model.version}</span>
          <Separator orientation="vertical" className="h-4" />
          <span data-config-status={model.status}>Storefront {model.status}</span>
        </CardContent>
      </Card>

      <section aria-label="Key metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {demo.metrics.map((metric) => <MetricCard key={metric.key} metric={metric} />)}
      </section>

      <section className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader className="px-5"><CardTitle>Sales performance</CardTitle><CardDescription>Revenue by day, compared with the previous period</CardDescription></CardHeader>
          <SalesChart />
        </Card>
        <Card>
          <CardHeader className="px-5"><CardTitle>Conversion funnel</CardTitle><CardDescription>From session to order</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-3 px-5 pb-5">
            {demo.funnel.map((step) => (
              <div key={step.label}>
                <div className="mb-1 flex justify-between text-xs"><span>{step.label}</span><span className="numeric text-muted-foreground">{step.value.toLocaleString()}</span></div>
                <Progress value={(step.value / demo.funnel[0].value) * 100} />
              </div>
            ))}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader className="px-5"><CardTitle>Needs attention</CardTitle><CardDescription>Actionable items from across the store</CardDescription></CardHeader>
          <CardContent className="px-5 pb-5">
            <ul className="flex flex-col divide-y divide-border">
              {demo.attention.map((item) => (
                <li key={item.key} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="flex items-center gap-2 text-sm">
                    {item.tone === "critical" ? <AlertTriangle className="size-4 text-destructive" aria-hidden="true" /> : <Package className="size-4 text-muted-foreground" aria-hidden="true" />}
                    {item.label}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="numeric text-sm font-semibold">{item.count}</span>
                    <Badge variant={item.tone === "critical" ? "destructive" : item.tone === "warning" ? "secondary" : "muted"}>{item.detail}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="px-5"><CardTitle>Top products</CardTitle><CardDescription>Revenue leaders in this period</CardDescription></CardHeader>
          <CardContent className="px-5 pb-5">
            <Table>
              <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">Revenue</TableHead><TableHead className="text-right">Units</TableHead></TableRow></TableHeader>
              <TableBody>
                {demo.topProducts.map((product) => (
                  <TableRow key={product.name}>
                    <TableCell className="font-medium">{product.name}</TableCell>
                    <TableCell className="numeric text-right">{product.revenue}</TableCell>
                    <TableCell className="numeric text-right">{product.units}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader className="px-5"><CardTitle className="flex items-center gap-2"><Server className="size-4" aria-hidden="true" /> System health</CardTitle><CardDescription>Self-hosted instance and service status</CardDescription></CardHeader>
        <CardContent className="grid gap-5 px-5 pb-5 md:grid-cols-3">
          {([["CPU", demo.ops.cpu], ["Memory", demo.ops.memory], ["Disk", demo.ops.disk]] as const).map(([label, value]) => (
            <div key={label}>
              <div className="mb-1 flex justify-between text-xs"><span>{label}</span><span className="numeric font-medium">{value}%</span></div>
              <Progress value={value} />
            </div>
          ))}
          <div className="md:col-span-3 flex flex-wrap items-center gap-2">
            {demo.ops.services.map((service) => (
              <Badge key={service.name} variant={service.status === "healthy" ? "secondary" : service.status === "degraded" ? "outline" : "destructive"}>
                {service.name}: {service.status}
              </Badge>
            ))}
          </div>
          <div className="md:col-span-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1"><Activity className="size-3.5" aria-hidden="true" /> Consumer lag {demo.ops.consumerLag}</span>
            <span className="flex items-center gap-1"><CreditCard className="size-3.5" aria-hidden="true" /> DLQ {demo.ops.dlqDepth}</span>
            <span>Last backup {demo.ops.lastBackup}</span>
            <span>Commit {demo.ops.deployedCommit}</span>
          </div>
        </CardContent>
      </Card>

      <section className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader className="px-5"><CardTitle>Recent orders</CardTitle><CardDescription>Latest activity across checkout</CardDescription></CardHeader>
          <CardContent className="px-5 pb-5">
            <Table>
              <TableHeader><TableRow><TableHead>Order</TableHead><TableHead>Customer</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Placed</TableHead></TableRow></TableHeader>
              <TableBody>
                {demo.orders.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell className="font-medium">{order.id}</TableCell>
                    <TableCell>{order.customer}</TableCell>
                    <TableCell><Badge variant="outline">{order.status}</Badge></TableCell>
                    <TableCell className="numeric text-right">{order.total}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{order.placed}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="px-5"><CardTitle className="flex items-center gap-2"><ShoppingCart className="size-4" aria-hidden="true" /> Administration</CardTitle><CardDescription>Jump to a configuration screen</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-1 px-5 pb-5">
            {model.links.map((link) => (
              <a key={link.key} href={link.href} data-screen={link.key} className="flex items-center justify-between rounded-md px-2 py-2 text-sm hover:bg-muted">
                <span>{link.label}</span><ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
              </a>
            ))}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
