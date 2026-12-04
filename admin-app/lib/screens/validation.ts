/** Pure form validation shared by every config island. */

import type { FieldSpec } from "./model";

export interface ValidationResult {
  ok: boolean;
  errors: Record<string, string>;
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && value.trim().length === 0);
}

export function validateDraft(fields: readonly FieldSpec[], draft: Record<string, unknown>): ValidationResult {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const value = draft[field.key];
    if (field.required && isEmpty(value)) {
      errors[field.key] = `${field.label} is required`;
      continue;
    }
    if (isEmpty(value)) continue;
    if (field.kind === "number" && !Number.isFinite(Number(value))) {
      errors[field.key] = `${field.label} must be a number`;
      continue;
    }
    if (field.kind === "select" && field.options && !field.options.some((option) => option === value)) {
      errors[field.key] = `${field.label} must be one of ${field.options.join(", ")}`;
      continue;
    }
    if (field.key.endsWith("Json") || field.label.includes("JSON")) {
      try {
        JSON.parse(String(value));
      } catch {
        errors[field.key] = `${field.label} must be valid JSON`;
      }
    }
  }
  return { ok: Object.keys(errors).length === 0, errors };
}
