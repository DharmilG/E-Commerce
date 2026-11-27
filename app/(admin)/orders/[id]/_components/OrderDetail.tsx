"use client";

import Notice from "@/components/ui/Notice";
import { normalizeOrder, orderResponseSchema } from "@/lib/storefront/schemas";
import StateNotice from "../../../_components/StateNotice";
import { useAdminResource } from "../../../_components/useAdminResource";

function isEmpty(): boolean {
  return false;
}

export default function OrderDetail({ id }: { id: string }) {
  const resource = useAdminResource({
    path: `/api/admin/orders/${encodeURIComponent(id)}`,
    schema: orderResponseSchema,
    isEmpty,
  });
  const order = resource.state.data ? normalizeOrder(resource.state.data) : null;

  return (
    <section className="sf-panel flex flex-col gap-4">
      <StateNotice phase={resource.state.phase} message={resource.state.message} />
      {resource.state.phase === "error" ? (
        <Notice state="error" message="The order could not be loaded. Check the id or try again." />
      ) : null}
      {order !== null ? (
        <>
          <dl className="grid gap-4 md:grid-cols-2">
            <div><dt className="text-sm text-[var(--adm-color-muted)]">Order</dt><dd className="font-semibold">{order.id}</dd></div>
            <div><dt className="text-sm text-[var(--adm-color-muted)]">Status</dt><dd>{String(order.status !== undefined ? order.status : "unknown")}</dd></div>
            <div><dt className="text-sm text-[var(--adm-color-muted)]">Customer</dt><dd>{String(order.email !== undefined ? order.email : "unknown")}</dd></div>
            <div><dt className="text-sm text-[var(--adm-color-muted)]">Total</dt><dd>{String(order.total !== undefined ? order.total : "unknown")}</dd></div>
            <div><dt className="text-sm text-[var(--adm-color-muted)]">Placed</dt><dd>{String(order.createdAt !== undefined ? order.createdAt : "unknown")}</dd></div>
          </dl>
          <div>
            <h2 className="mb-2 text-lg font-semibold">Items</h2>
            {order.items !== undefined && order.items.length > 0 ? (
              <pre className="overflow-auto rounded-lg border border-[var(--adm-color-border)] p-3 text-xs">
                {JSON.stringify(order.items, null, 2)}
              </pre>
            ) : (
              <Notice state="empty" message="This order has no line items." />
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
