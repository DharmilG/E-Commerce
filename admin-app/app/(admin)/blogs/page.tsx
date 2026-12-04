import PageHeader from "@/components/admin/PageHeader";
import { resolveScreen } from "@/lib/screens/model";
import BlogsManager from "./_components/BlogsManager";

export default function BlogsPage() {
  const screen = resolveScreen("blogs");
  return (
    <>
      <PageHeader title={screen.label} description={screen.description} />
      <BlogsManager />
    </>
  );
}
