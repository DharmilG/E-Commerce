import PageHeader from "@/components/admin/PageHeader";
import { resolveScreen } from "@/lib/screens/model";
import ConfigForm from "../_components/ConfigForm";

export default function FooterPage() {
  const screen = resolveScreen("footer");
  return (
    <>
      <PageHeader title={screen.label} description={screen.description} />
      <ConfigForm path="/api/admin/config/footer" screen="footer" method="PUT" />
    </>
  );
}
