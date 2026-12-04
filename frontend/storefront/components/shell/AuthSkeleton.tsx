import Skeleton from "@/components/ui/Skeleton";

/** Dumb auth loading face: mirrors AuthSplit geometry so there is no layout shift. */
export default function AuthSkeleton() {
  return (
    <div className="sf-skeleton-auth" aria-busy="true" role="status">
      <div className="sf-skeleton-auth__hero">
        <Skeleton variant="block" width="70%" height={28} />
        <Skeleton lines={3} height={12} />
      </div>
      <div className="sf-skeleton-auth__form">
        <Skeleton variant="block" width="45%" height={16} />
        <Skeleton height={40} />
        <Skeleton height={40} />
        <Skeleton height={40} />
      </div>
    </div>
  );
}
