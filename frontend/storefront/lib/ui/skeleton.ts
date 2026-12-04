/** Skeleton model — one place for defaults, clamps and flat-over-options. */

export type SkeletonVariant = "line" | "block" | "circle" | "card";

export const SKELETON_VARIANTS: readonly SkeletonVariant[] = ["line", "block", "circle", "card"];

export const SKELETON_LIMITS = {
  height: { min: 4, max: 240 },
  radius: { min: 0, max: 24 },
  lines: { min: 1, max: 12 },
} as const;

export const DEFAULT_SKELETON = {
  variant: "line" as SkeletonVariant,
  width: "100%",
  height: 12,
  radius: 6,
  lines: 1,
};

export interface SkeletonField {
  variant?: SkeletonVariant;
  width?: string;
  height?: number;
  radius?: number;
  lines?: number;
}

export interface ResolvedSkeleton {
  variant: SkeletonVariant;
  width: string;
  height: number;
  radius: number;
  lines: number;
}

function clamp(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function resolveSkeleton(
  flat: SkeletonField = {},
  options: SkeletonField = {},
): ResolvedSkeleton {
  const variant = flat.variant ?? options.variant ?? DEFAULT_SKELETON.variant;
  const width = flat.width ?? options.width ?? DEFAULT_SKELETON.width;
  return {
    variant: SKELETON_VARIANTS.includes(variant) ? variant : DEFAULT_SKELETON.variant,
    width: width.trim().length > 0 ? width.trim() : DEFAULT_SKELETON.width,
    height: clamp(flat.height ?? options.height, SKELETON_LIMITS.height.min, SKELETON_LIMITS.height.max, DEFAULT_SKELETON.height),
    radius: clamp(flat.radius ?? options.radius, SKELETON_LIMITS.radius.min, SKELETON_LIMITS.radius.max, DEFAULT_SKELETON.radius),
    lines: clamp(flat.lines ?? options.lines, SKELETON_LIMITS.lines.min, SKELETON_LIMITS.lines.max, DEFAULT_SKELETON.lines),
  };
}
