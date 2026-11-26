import PageHeader from "@/components/admin/PageHeader";
import OrderDetail from "./_components/OrderDetail";

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <PageHeader title={`Order ${id}`} description="Order detail from the storefront BFF." />
      <OrderDetail id={id} />
    </>
  );
}
