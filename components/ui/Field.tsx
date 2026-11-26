import type { CSSProperties } from "react";
import { resolveField, type FieldKind } from "@/lib/ui/field";

export interface FieldProps {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  kind?: FieldKind;
  options?: readonly string[];
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  help?: string;
  error?: string;
  id?: string;
  rows?: number;
  style?: CSSProperties;
}

/** Dumb controlled field. No fetch, no store; validation text comes via props. */
export default function Field({
  label,
  name,
  value,
  onChange,
  kind,
  options,
  required,
  disabled = false,
  placeholder,
  help,
  error,
  id,
  rows = 4,
  style,
}: FieldProps) {
  const resolved = resolveField({ kind, required, options });
  const fieldId = id ? id : `sf-field-${name}`;
  const describedBy = error ? `${fieldId}-error` : help ? `${fieldId}-help` : undefined;
  const common = {
    id: fieldId,
    name,
    disabled,
    required: resolved.required,
    placeholder,
    "aria-describedby": describedBy,
    "aria-invalid": error ? true : undefined,
    className: "sf-field__input",
    style,
  };

  let control;
  if (resolved.kind === "textarea") {
    control = (
      <textarea
        {...common}
        rows={rows}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  } else if (resolved.kind === "select") {
    control = (
      <select {...common} value={value} onChange={(event) => onChange(event.target.value)}>
        {resolved.options.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    );
  } else if (resolved.kind === "toggle") {
    control = (
      <input
        {...common}
        type="checkbox"
        checked={value === "true"}
        onChange={(event) => onChange(String(event.target.checked))}
      />
    );
  } else {
    control = (
      <input
        {...common}
        type={resolved.kind === "number" ? "number" : resolved.kind === "password" ? "password" : "text"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <div className="sf-field flex flex-col gap-1" data-invalid={error ? "true" : "false"}>
      <label className="sf-field__label" htmlFor={fieldId}>
        {label}
        {resolved.required ? <span aria-hidden="true"> *</span> : null}
      </label>
      {control}
      {help ? <p className="sf-field__help" id={`${fieldId}-help`}>{help}</p> : null}
      {error ? <p className="sf-field__error" id={`${fieldId}-error`} role="alert">{error}</p> : null}
    </div>
  );
}
