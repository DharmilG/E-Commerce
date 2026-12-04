import PageHeader from "@/components/admin/PageHeader";
import { resolveScreen } from "@/lib/screens/model";
import CatalogView from "./_components/CatalogView";

export default function CatalogPage() {
  const screen = resolveScreen("catalog");
  return (
    <>
      <PageHeader title={screen.label} description={screen.description} />
      <CatalogView />
    </>
  );
}
