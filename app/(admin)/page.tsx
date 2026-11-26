import Notice from "@/components/ui/Notice";
import PageHeader from "@/components/admin/PageHeader";
import { getStorefrontConfig } from "@/lib/config/client";
import { resolveDashboard } from "@/lib/config/model";
import { describeFailure } from "@/lib/ui/resource";
import DashboardView from "./_components/DashboardView";

export default async function DashboardPage() {
  const config = await getStorefrontConfig();
  if (!config.ok) {
    return (
      <>
        <PageHeader title="Dashboard" description="Configuration version and service status" />
        <Notice state="error" message={describeFailure(config)} />
      </>
    );
  }
  return (
    <>
      <PageHeader title="Dashboard" description="Configuration version and service status" />
      <DashboardView model={resolveDashboard(config.data)} />
    </>
  );
}
