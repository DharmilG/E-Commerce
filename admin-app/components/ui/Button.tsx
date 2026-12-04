import type { ButtonHTMLAttributes, ReactNode } from "react";
import { resolveButton, type ButtonSize, type ButtonStyleField, type ButtonVariant } from "@/lib/ui/button";

export type { ButtonVariant, ButtonSize };

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Lowest-precedence group, used by shared form islands. */
  options?: ButtonStyleField;
  [dataAttr: `data-${string}`]: string | undefined;
}

/** Dumb button: props → JSX. Parent owns click behaviour and all state. */
export default function Button({
  children,
  variant,
  size,
  loading = false,
  disabled = false,
  options,
  className = "",
  type = "button",
  ...rest
}: ButtonProps) {
  const resolved = resolveButton({ variant, size }, options, { disabled, loading });
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading}
      data-state={resolved.state}
      data-variant={resolved.variant}
      data-size={resolved.size}
      className={`sf-btn ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
