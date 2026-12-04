"use client";

import { useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { resolveFields, type FieldScreen, type FieldSpec } from "@/lib/screens/model";
import { validateDraft } from "@/lib/screens/validation";
import { jsonRecordSchema } from "@/lib/storefront/schemas";
import StateNotice from "./StateNotice";
import { useAdminResource } from "./useAdminResource";

function isEmptyRecord(data: Record<string, unknown>): boolean {
  return Object.keys(data).length === 0;
}

function displayValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  return JSON.stringify(value);
}

function toDraft(data: Record<string, unknown>, fields: readonly FieldSpec[]): Record<string, string> {
  const draft: Record<string, string> = {};
  for (const field of fields) draft[field.key] = displayValue(data[field.key]);
  return draft;
}

function blankDraft(fields: readonly FieldSpec[]): Record<string, string> {
  const draft: Record<string, string> = {};
  for (const field of fields) draft[field.key] = "";
  return draft;
}

function buildPayload(draft: Record<string, string>, fields: readonly FieldSpec[]): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = draft[field.key];
    // Absent optional values are deleted from the payload, not written as
    // blanks — an empty string would overwrite a CMS value we never loaded.
    if (raw === "" && field.required !== true) continue;
    if (field.kind === "toggle") payload[field.key] = raw === "true";
    else if (field.kind === "number") payload[field.key] = Number(raw);
    else if (field.label.includes("JSON")) payload[field.key] = JSON.parse(raw);
    else payload[field.key] = raw;
  }
  return payload;
}

export interface ConfigFormProps {
  path: string;
  screen: FieldScreen;
  method: "PUT" | "PATCH";
  labels?: Record<string, unknown>;
}

/** Shared group island: loading, empty, error, 401/403, validation and success. */
export default function ConfigForm({ path, screen, method, labels }: ConfigFormProps) {
  const fields = resolveFields(screen, labels);
  const resource = useAdminResource<Record<string, unknown>>({
    path,
    schema: jsonRecordSchema,
    isEmpty: isEmptyRecord,
  });
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  // Derived state: the fetched document is the base, user edits are overlays.
  // No effect is needed to synchronise the two.
  const baseDraft = resource.state.data !== null ? toDraft(resource.state.data, fields) : blankDraft(fields);
  const activeDraft = { ...baseDraft, ...overrides };
  const busy = resource.state.phase === "loading" || resource.save.phase === "saving";
  const blocked = resource.state.phase === "unauthorized" || resource.state.phase === "forbidden";

  async function onSave() {
    const validation = validateDraft(fields, activeDraft);
    if (!validation.ok) {
      resource.setValidationErrors(validation.errors);
      return;
    }
    const payload = buildPayload(activeDraft, fields);
    const result = await resource.mutate(method, path, payload);
    if (result.ok) {
      setOverrides({});
      await resource.reload();
    }
  }

  return (
    <div className="sf-panel flex flex-col gap-4">
      <StateNotice phase={resource.state.phase} message={resource.state.message} />
      {resource.state.phase === "empty" ? (
        <Notice state="empty" message="No configuration has been stored yet. Save this form to create it." />
      ) : null}
      {resource.save.phase === "success" ? <Notice state="success" title="" message={resource.save.message} /> : null}
      {resource.save.phase === "error" ? (
        <Notice
          state="error"
          message={resource.save.message}
          action={
            Object.keys(resource.save.errors).length > 0 ? (
              <ul className="list-disc pl-5 text-sm">
                {Object.entries(resource.save.errors).map(([key, message]) => (
                  <li key={key}>{message}</li>
                ))}
              </ul>
            ) : undefined
          }
        />
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        {fields.map((field) => (
          <Field
            key={field.key}
            label={field.label}
            name={field.key}
            kind={field.kind}
            options={field.options}
            required={field.required}
            help={field.help}
            placeholder={field.placeholder}
            value={activeDraft[field.key]}
            error={resource.save.errors[field.key]}
            disabled={busy || blocked}
            onChange={(value) => setOverrides({ ...overrides, [field.key]: value })}
          />
        ))}
      </div>
      <div>
        <Button onClick={onSave} loading={busy} disabled={blocked}>Save changes</Button>
      </div>
    </div>
  );
}
