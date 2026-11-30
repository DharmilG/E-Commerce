import AuthSkeleton from "@/components/shell/AuthSkeleton";

/** Auth loading face — mirrors the split so global chrome stays in place. */
export default function Loading() {
  return <AuthSkeleton />;
}
