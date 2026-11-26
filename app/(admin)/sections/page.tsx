import PageHeader from "@/components/admin/PageHeader";
import { resolveScreen } from "@/lib/screens/model";
import { storefrontOrigin } from "@/lib/storefront/origin";
import SectionsManager from "./_components/SectionsManager";

export default function SectionsPage() {
  const screen = resolveScreen("sections");
  return (
    <>
      <PageHeader title={screen.label} description={screen.description} />
      <SectionsManager previewBaseUrl={storefrontOrigin()} />
    </>
  );
}
