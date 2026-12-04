import PageHeader from "@/components/admin/PageHeader";
import Notice from "@/components/ui/Notice";
import { getStorefrontConfig } from "@/lib/config/client";
import { resolvePageKeys } from "@/lib/config/model";
import { resolveScreen } from "@/lib/screens/model";
import { describeFailure } from "@/lib/ui/resource";

export default async function PagesPage() {
  const screen = resolveScreen("pages");
  const config = await getStorefrontConfig();
  if (!config.ok) {
    return (
      <>
        <PageHeader title={screen.label} description={screen.description} />
        <Notice state="error" message={describeFailure(config)} />
      </>
    );
  }
  const keys = resolvePageKeys(config.data);
  return (
    <>
      <PageHeader title={screen.label} description={screen.description} />
      <section className="sf-panel flex flex-col gap-3">
        {keys.length === 0 ? (
          <Notice state="empty" message="No page keys are present in the storefront navigation yet." />
        ) : (
          keys.map((key) => (
            <a key={key} href={`/pages/${encodeURIComponent(key)}`} className="sf-rows__link" data-page-key={key}>
              {key}
            </a>
          ))
        )}
      </section>
    </>
  );
}
