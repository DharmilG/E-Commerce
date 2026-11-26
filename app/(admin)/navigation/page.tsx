import PageHeader from "@/components/admin/PageHeader";
import { resolveScreen } from "@/lib/screens/model";
import ConfigForm from "../_components/ConfigForm";

export default function NavigationPage() {
  const screen = resolveScreen("navigation");
  return (
    <>
      <PageHeader title={screen.label} description={screen.description} />
      <ConfigForm path="/api/admin/config/navigation" screen="navigation" method="PUT" />
    </>
  );
}
