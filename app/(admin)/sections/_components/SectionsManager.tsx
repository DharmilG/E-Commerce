"use client";

import { useState } from "react";
import { Button, Field, Notice, Rows, type RowItem } from "@/components/ui";
import { resolveSectionRows } from "@/lib/sections/model";
import { resolveFields, type FieldSpec } from "@/lib/screens/model";
import { validateDraft } from "@/lib/screens/validation";
import { entitiesResponseSchema, normalizeEntities, type Entity } from "@/lib/storefront/schemas";
import StateNotice from "../../_components/StateNotice";
import { useAdminResource } from "../../_components/useAdminResource";

const FIELDS: readonly FieldSpec[] = resolveFields("section");
function isEmpty(data: unknown): boolean {
  return normalizeEntities(data as Parameters<typeof normalizeEntities>[0]).length === 0;
}
function blank(): Record<string, string> {
  return { key: "", type: "hero", pageKey: "", title: "", content: "{}", settings: "", isActive: "true" };
}

function jsonField(raw: string): unknown {
  if (raw.trim() === "") return undefined;
  return JSON.parse(raw);
}

function payloadFrom(draft: Record<string, string>): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    key: draft.key,
    type: draft.type,
    pageKey: draft.pageKey,
    content: jsonField(draft.content),
    isActive: draft.isActive === "true",
  };
  const title = draft.title.trim();
  if (title.length > 0) payload.title = title;
  const settings = jsonField(draft.settings);
  if (settings !== undefined) payload.settings = settings;
  return payload;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Drafts read the CMS `key`/`type`/`isActive` fields, not the old name/order ones. */
function draftFrom(section: Entity): Record<string, string> {
  const content = section.content !== undefined ? section.content : {};
  const settings = section.settings !== undefined ? section.settings : {};
  return {
    key: text(section.key !== undefined ? section.key : section.id),
    type: text(section.type),
    pageKey: text(section.pageKey),
    title: text(section.title !== undefined ? section.title : section.name),
    content: JSON.stringify(content, null, 2),
    settings: Object.keys(settings as object).length > 0 ? JSON.stringify(settings, null, 2) : "",
    isActive: section.isActive === true || section.published === true ? "true" : "false",
  };
}

function pageKeyOf(sections: readonly Entity[]): string {
  for (const section of sections) {
    const value = text(section.pageKey);
    if (value.length > 0) return value;
  }
  return "homepage";
}

export interface SectionsManagerProps {
  previewBaseUrl: string;
}

export default function SectionsManager({ previewBaseUrl }: SectionsManagerProps) {
  const resource = useAdminResource({ path: "/api/admin/sections", schema: entitiesResponseSchema, isEmpty });
  const [draft, setDraft] = useState<Record<string, string>>(blank());
  const [selectedId, setSelectedId] = useState("");
  const [actionError, setActionError] = useState("");
  const [cloneTarget, setCloneTarget] = useState("");

  const sections: Entity[] = resource.state.data ? normalizeEntities(resource.state.data) : [];
  const rows = resolveSectionRows(sections, previewBaseUrl);
  const blocked = resource.state.phase === "unauthorized" || resource.state.phase === "forbidden";
  const busy = resource.state.phase === "loading" || resource.save.phase === "saving";

  async function after(result: { ok: boolean; kind?: string }) {
    if (result.ok) {
      setActionError("");
      setDraft(blank());
      await resource.reload();
    } else if (result.kind === "not-found") {
      setActionError("This CMS does not support that section operation.");
    }
  }

  async function onSave() {
    const validation = validateDraft(FIELDS, draft);
    if (!validation.ok) {
      resource.setValidationErrors(validation.errors);
      return;
    }
    const target = selectedId.length > 0
      ? `/api/admin/sections/${encodeURIComponent(selectedId)}`
      : "/api/admin/sections";
    const result = await resource.mutate(selectedId.length > 0 ? "PATCH" : "POST", target, payloadFrom(draft));
    await after(result);
  }

  function move(index: number, direction: -1 | 1) {
    const other = index + direction;
    if (other < 0 || other >= sections.length) return;
    const keys = sections.map((section) => text(section.key !== undefined ? section.key : section.id));
    const moved = keys.slice();
    const temp = moved[index];
    moved[index] = moved[other];
    moved[other] = temp;
    void resource.mutate("POST", "/api/admin/sections/reorder", {
      pageKey: pageKeyOf(sections), orderedKeys: moved,
    }).then(after);
  }

  const items: RowItem[] = rows.map((row, index) => ({
    id: row.id,
    cells: [row.title, row.subtitle, row.status, String(row.order), row.previewUrl],
    href: row.previewUrl,
    actions: (
      <>
        <Button data-size="sm" data-variant="secondary" disabled={busy || blocked} onClick={() => {
          setSelectedId(row.id);
          const entity = sections.find((section) =>
            text(section.key !== undefined ? section.key : section.id) === row.id);
          setDraft(entity !== undefined ? draftFrom(entity) : blank());
        }}>Edit</Button>
        <Button data-size="sm" data-variant="secondary" disabled={busy || blocked} onClick={() => {
          if (cloneTarget.trim() === "") {
            setActionError("Enter a target page key before cloning.");
            return;
          }
          void resource.mutate("POST", `/api/admin/sections/${encodeURIComponent(row.id)}/clone`, {
            fromPageKey: pageKeyOf(sections), toPageKey: cloneTarget.trim(),
          }).then(after);
        }}>Clone</Button>
        <Button data-size="sm" data-variant="secondary" disabled={busy || blocked} onClick={() => {
          void resource.mutate("PATCH", `/api/admin/sections/${encodeURIComponent(row.id)}`, {
            isActive: row.status !== "published",
          }).then(after);
        }}>{row.status === "published" ? "Unpublish" : "Publish"}</Button>
        <Button data-size="sm" data-variant="secondary" disabled={busy || blocked || index === 0} onClick={() => move(index, -1)}>Up</Button>
        <Button data-size="sm" data-variant="secondary" disabled={busy || blocked || index === rows.length - 1} onClick={() => move(index, 1)}>Down</Button>
        <Button data-size="sm" data-variant="danger" disabled={busy || blocked} onClick={() => {
          void resource.mutate("DELETE", `/api/admin/sections/${encodeURIComponent(row.id)}`).then(after);
        }}>Delete</Button>
      </>
    ),
  }));

  return (
    <div className="flex flex-col gap-6">
      <StateNotice phase={resource.state.phase} message={resource.state.message} />
      {resource.save.phase === "success" ? <Notice state="success" title="" message={resource.save.message} /> : null}
      {resource.save.phase === "error" ? <Notice state="error" message={resource.save.message} /> : null}
      {actionError.length > 0 ? <Notice state="error" message={actionError} /> : null}
      {Object.keys(resource.save.errors).length > 0 ? (
        <Notice state="error" message="Fix the highlighted fields and try again." />
      ) : null}

      <section className="sf-panel">
        <h2 className="mb-3 text-lg font-semibold">{selectedId.length > 0 ? "Edit section" : "New section"}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {FIELDS.map((field) => (
            <Field
              key={field.key}
              label={field.label}
              name={field.key}
              kind={field.kind}
              options={field.options}
              required={field.required}
              value={draft[field.key]}
              error={resource.save.errors[field.key]}
              disabled={busy || blocked}
              onChange={(value) => setDraft({ ...draft, [field.key]: value })}
            />
          ))}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Field
            label="Clone to page key"
            name="cloneTarget"
            kind="text"
            placeholder="e.g. pdp-default"
            help="Clones this page's sections into the target page key."
            value={cloneTarget}
            disabled={busy || blocked}
            onChange={setCloneTarget}
          />
        </div>
        <div className="mt-4 flex gap-2">
          <Button onClick={onSave} loading={busy} disabled={blocked}>Save section</Button>
          {selectedId.length > 0 ? (
            <Button data-variant="secondary" onClick={() => { setSelectedId(""); setDraft(blank()); }}>Cancel edit</Button>
          ) : null}
        </div>
      </section>

      <section className="sf-panel">
        <h2 className="mb-3 text-lg font-semibold">Sections</h2>
        {resource.state.phase === "empty" ? (
          <Notice state="empty" message="No sections have been created yet." />
        ) : (
          <Rows caption="CMS sections" columns={["Title", "Page / type", "Status", "Order", "Preview"]} items={items} />
        )}
      </section>
    </div>
  );
}
