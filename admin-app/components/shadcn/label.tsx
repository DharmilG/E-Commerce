import type { ComponentProps } from "react";
import { cn } from "@/lib/shadcn/utils";

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label data-slot="label" className={cn("text-xs font-medium leading-none text-foreground", className)} {...props} />;
}
