"use client";

import { useState } from "react";
import { Button, Field, Notice, Rows, type RowItem } from "@/components/ui";
import { resolveFields, type FieldSpec } from "@/lib/screens/model";
import { validateDraft } from "@/lib/screens/validation";
import { entitiesResponseSchema, normalizeEntities, type Entity } from "@/lib/storefront/schemas";
import StateNotice from "../../_components/StateNotice";
import { useAdminResource } from "../../_components/useAdminResource";

const FIELDS: readonly FieldSpec[] = resolveFields("blog");
function isEmpty(data: unknown): boolean {
  return normalizeEntities(data as Parameters<typeof normalizeEntities>[0]).length === 0;
}
function blank(): Record<string, string> {
  return { title: "", slug: "", status: "draft", categoryId: "", content: "[]", excerpt: "", seo: "" };
}

function jsonField(raw: string): unknown {
  if (raw.trim() === "") return undefined;
  return JSON.parse(raw);
}

function draftFrom(post: Entity): Record<string, string> {
  const value = (key: string): string => {
    const raw = post[key];
    return typeof raw === "string" ? raw : "";
  };
  const content = post.content !== undefined ? post.content : [];
  const seo = post.seo !== undefined ? post.seo : {};
  return {
    title: value("title"),
    slug: value("slug"),
    status: value("status") === "published" ? "published" : "draft",
    categoryId: value("categoryId"),
    content: JSON.stringify(content, null, 2),
    excerpt: value("excerpt"),
    seo: Object.keys(seo as object).length > 0 ? JSON.stringify(seo, null, 2) : "",
  };
}

export default function BlogsManager() {
  const resource = useAdminResource({ path: "/api/admin/blogs", schema: entitiesResponseSchema, isEmpty });
  const [draft, setDraft] = useState<Record<string, string>>(blank());
  const [selectedId, setSelectedId] = useState("");

  const posts: Entity[] = resource.state.data ? normalizeEntities(resource.state.data) : [];
  const blocked = resource.state.phase === "unauthorized" || resource.state.phase === "forbidden";
  const busy = resource.state.phase === "loading" || resource.save.phase === "saving";

  async function after(result: { ok: boolean }) {
    if (!result.ok) return;
    setDraft(blank());
    setSelectedId("");
    await resource.reload();
  }

  async function onSave() {
    const validation = validateDraft(FIELDS, draft);
    if (!validation.ok) {
      resource.setValidationErrors(validation.errors);
      return;
    }
    const target = selectedId.length > 0 ? `/api/admin/blogs/${encodeURIComponent(selectedId)}` : "/api/admin/blogs";
    const payload: Record<string, unknown> = {
      title: draft.title,
      slug: draft.slug,
      status: draft.status,
      categoryId: draft.categoryId,
      content: jsonField(draft.content),
    };
    if (draft.excerpt.trim().length > 0) payload.excerpt = draft.excerpt;
    const seo = jsonField(draft.seo);
    if (seo !== undefined) payload.seo = seo;
    // A PATCH must not try to change an immutable slug; strip it on edits.
    if (selectedId.length > 0) delete payload.slug;
    const result = await resource.mutate(selectedId.length > 0 ? "PATCH" : "POST", target, payload);
    await after(result);
  }

  const items: RowItem[] = posts.map((post) => {
    const id = typeof post.id === "string" ? post.id : typeof post.slug === "string" ? post.slug : "";
    return {
      id,
      cells: [
        String(post.title !== undefined ? post.title : post.name !== undefined ? post.name : id),
        String(post.slug !== undefined ? post.slug : ""),
        String(post.status !== undefined ? post.status : ""),
      ],
      actions: (
        <>
          <Button data-size="sm" data-variant="secondary" disabled={busy || blocked} onClick={() => {
            setSelectedId(id);
            setDraft(draftFrom(post));
          }}>Edit</Button>
          <Button data-size="sm" data-variant="danger" disabled={busy || blocked} onClick={() => {
            void resource.mutate("DELETE", `/api/admin/blogs/${encodeURIComponent(id)}`).then(after);
          }}>Delete</Button>
        </>
      ),
    };
  });

  return (
    <div className="flex flex-col gap-6">
      <StateNotice phase={resource.state.phase} message={resource.state.message} />
      {resource.save.phase === "success" ? <Notice state="success" title="" message={resource.save.message} /> : null}
      {resource.save.phase === "error" ? <Notice state="error" message={resource.save.message} /> : null}

      <section className="sf-panel">
        <h2 className="mb-3 text-lg font-semibold">{selectedId.length > 0 ? "Edit post" : "New post"}</h2>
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
        <div className="mt-4 flex gap-2">
          <Button onClick={onSave} loading={busy} disabled={blocked}>Save post</Button>
          {selectedId.length > 0 ? (
            <Button data-variant="secondary" onClick={() => { setSelectedId(""); setDraft(blank()); }}>Cancel edit</Button>
          ) : null}
        </div>
      </section>

      <section className="sf-panel">
        <h2 className="mb-3 text-lg font-semibold">Posts</h2>
        {resource.state.phase === "empty" ? (
          <Notice state="empty" message="No blog posts yet." />
        ) : (
          <Rows caption="Blog posts" columns={["Title", "Slug", "Status"]} items={items} />
        )}
      </section>
    </div>
  );
}
