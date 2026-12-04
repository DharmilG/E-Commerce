/** Button model: flat props > options object > resolver defaults. */

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md";

export const BUTTON_VARIANTS: readonly ButtonVariant[] = ["primary", "secondary", "danger", "ghost"];
export const BUTTON_SIZES: readonly ButtonSize[] = ["sm", "md"];
export const DEFAULT_BUTTON = { variant: "primary" as ButtonVariant, size: "md" as ButtonSize };

export interface ButtonStyleField {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export interface ResolvedButton {
  variant: ButtonVariant;
  size: ButtonSize;
  state: "idle" | "loading" | "disabled";
}

export function resolveButton(
  flat: ButtonStyleField,
  options: ButtonStyleField = {},
  flags: { disabled?: boolean; loading?: boolean } = {},
): ResolvedButton {
  const rawVariant = flat.variant !== undefined ? flat.variant : options.variant;
  const rawSize = flat.size !== undefined ? flat.size : options.size;
  const variant = rawVariant !== undefined && BUTTON_VARIANTS.includes(rawVariant) ? rawVariant : DEFAULT_BUTTON.variant;
  const size = rawSize !== undefined && BUTTON_SIZES.includes(rawSize) ? rawSize : DEFAULT_BUTTON.size;
  const state = flags.disabled ? "disabled" : flags.loading ? "loading" : "idle";
  return { variant, size, state };
}
