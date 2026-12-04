import Skeleton from "@/components/ui/Skeleton";

/** Dumb shop loading face: header row plus a product grid of placeholders. */
export interface ShopSkeletonProps {
  withRail?: boolean;
}

export default function ShopSkeleton({ withRail = false }: ShopSkeletonProps) {
  return (
    <div className="sf-skeleton-page" data-rail={String(withRail)} aria-busy="true" role="status">
      {withRail ? <div className="sf-skeleton-page__rail"><Skeleton lines={8} height={12} /></div> : null}
      <div className="sf-skeleton-page__body">
        <Skeleton variant="block" width="40%" height={24} />
        <div className="sf-skeleton-page__grid">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="sf-skeleton-page__card">
              <Skeleton variant="block" height={180} />
              <Skeleton height={12} />
              <Skeleton variant="block" width="45%" height={12} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
