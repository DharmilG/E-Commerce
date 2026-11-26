"use client";

import { Notice, Rows, type RowItem } from "@/components/ui";
import { normalizeOrders, ordersResponseSchema } from "@/lib/storefront/schemas";
import StateNotice from "../../_components/StateNotice";
import { useAdminResource } from "../../_components/useAdminResource";

function isEmpty(data: unknown): boolean {
  return normalizeOrders(data as Parameters<typeof normalizeOrders>[0]).length === 0;
}

export default function OrdersTable() {
  const resource = useAdminResource({ path: "/api/admin/orders", schema: ordersResponseSchema, isEmpty });
  const orders = resource.state.data ? normalizeOrders(resource.state.data) : [];
  const items: RowItem[] = orders.map((order) => ({
    id: order.id,
    cells: [
      order.id,
      order.email !== undefined ? order.email : "",
      order.status !== undefined ? order.status : "",
      order.total !== undefined ? `${order.currency !== undefined ? order.currency : ""}${order.total}` : "",
      order.createdAt !== undefined ? order.createdAt : "",
    ],
    href: `/orders/${encodeURIComponent(order.id)}`,
  }));

  return (
    <section className="sf-panel">
      <StateNotice phase={resource.state.phase} message={resource.state.message} />
      {resource.state.phase === "empty" ? (
        <Notice state="empty" message="No orders have been placed yet." />
      ) : (
        <Rows caption="Orders" columns={["Order", "Customer", "Status", "Total", "Placed"]} items={items} />
      )}
    </section>
  );
}
