import PageHeader from "@/components/admin/PageHeader";
import { resolveScreen } from "@/lib/screens/model";
import { storefrontOrigin } from "@/lib/storefront/origin";
import NavigationEditor from "./_components/NavigationEditor";

export default function NavigationPage() {
  const screen = resolveScreen("navigation");
  return (
    <>
      <PageHeader title={screen.label} description="Edit CMS-backed mega-menu groups through the storefront BFF" />
      <NavigationEditor previewOrigin={storefrontOrigin()} />
    </>
  );
}
