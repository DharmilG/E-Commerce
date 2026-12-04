import PageHeader from "@/components/admin/PageHeader";
import ConfigForm from "../../_components/ConfigForm";

export default async function PageSettings({ params }: { params: Promise<{ pageKey: string }> }) {
  const { pageKey } = await params;
  return (
    <>
      <PageHeader title={`Page: ${pageKey}`} description="Edit the CMS page settings for this key." />
      <ConfigForm
        path={`/api/admin/pages/${encodeURIComponent(pageKey)}`}
        screen="page"
        method="PATCH"
      />
    </>
  );
}
