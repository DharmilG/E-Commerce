import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** shadcn utility: merge conditional classes without style collisions. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
