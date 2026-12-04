/** Field model: controlled-only data, with one place for defaults. */

export type FieldKind = "text" | "password" | "textarea" | "number" | "select" | "toggle";

export const FIELD_KINDS: readonly FieldKind[] = ["text", "password", "textarea", "number", "select", "toggle"];
export const DEFAULT_FIELD = { kind: "text" as FieldKind, required: false, options: [] as string[] };

export interface FieldStyleField {
  kind?: FieldKind;
  required?: boolean;
  options?: readonly string[];
}

export interface ResolvedField {
  kind: FieldKind;
  required: boolean;
  options: string[];
}

export function resolveField(flat: FieldStyleField, options: FieldStyleField = {}): ResolvedField {
  const rawKind = flat.kind !== undefined ? flat.kind : options.kind;
  const rawRequired = flat.required !== undefined ? flat.required : options.required;
  const rawOptions = flat.options !== undefined ? flat.options : options.options;
  const kind = rawKind !== undefined && FIELD_KINDS.includes(rawKind) ? rawKind : DEFAULT_FIELD.kind;
  return {
    kind,
    required: rawRequired !== undefined ? rawRequired : DEFAULT_FIELD.required,
    options: rawOptions ? rawOptions.slice() : DEFAULT_FIELD.options.slice(),
  };
}
