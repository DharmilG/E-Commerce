import type { CSSProperties } from "react";
import {
  resolveSkeleton,
  type SkeletonField,
} from "@/lib/ui/skeleton";

/**
 * Dumb Skeleton — one loading shape. Paint and shimmer live in `.sf-skeleton`
 * CSS; state is exposed through `data-skeleton`. No fetch, no store, no state.
 */
export interface SkeletonProps extends SkeletonField {
  className?: string;
  style?: CSSProperties;
  label?: string;
}

export default function Skeleton({
  variant,
  width,
  height,
  radius,
  lines,
  className = "",
  style,
  label,
}: SkeletonProps) {
  const face = resolveSkeleton({ variant, width, height, radius, lines });
  const shape = (key: number) => (
    <span
      key={key}
      className="sf-skeleton"
      data-skeleton={face.variant}
      style={{
        width: face.width,
        height: `${face.height}px`,
        borderRadius: face.variant === "circle" ? "999px" : `${face.radius}px`,
        ...style,
      }}
    />
  );

  if (face.lines > 1) {
    return (
      <span className={`sf-skeleton__group ${className}`} data-lines={face.lines} aria-hidden="true">
        {Array.from({ length: face.lines }, (_, index) => shape(index))}
      </span>
    );
  }

  return (
    <span className={className} aria-label={label} role={label === undefined ? undefined : "img"}>
      {shape(0)}
    </span>
  );
}
