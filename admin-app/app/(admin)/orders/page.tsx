import PageHeader from "@/components/admin/PageHeader";
import { resolveScreen } from "@/lib/screens/model";
import OrdersTable from "./_components/OrdersTable";

export default function OrdersPage() {
  const screen = resolveScreen("orders");
  return (
    <>
      <PageHeader title={screen.label} description={screen.description} />
      <OrdersTable />
    </>
  );
}
