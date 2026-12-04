import PageHeader from "@/components/admin/PageHeader";
import { resolveScreen } from "@/lib/screens/model";
import { storefrontOrigin } from "@/lib/storefront/origin";
import ThemeEditor from "./_components/ThemeEditor";

export default function ThemePage() {
  const screen = resolveScreen("theme");
  return (
    <>
      <PageHeader title={screen.label} description={screen.description} />
      <ThemeEditor previewOrigin={storefrontOrigin()} />
    </>
  );
}
