import PageHeader from "@/components/admin/PageHeader";
import { resolveScreen } from "@/lib/screens/model";
import ConfigForm from "../_components/ConfigForm";

export default function ThemePage() {
  const screen = resolveScreen("theme");
  return (
    <>
      <PageHeader title={screen.label} description={screen.description} />
      <ConfigForm path="/api/admin/config/theme" screen="theme" method="PUT" />
    </>
  );
}
