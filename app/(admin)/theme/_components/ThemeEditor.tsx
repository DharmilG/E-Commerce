"use client";

import { useState } from "react";
import PreviewControls from "@/components/admin/PreviewControls";
import PreviewSurface from "@/app/(admin)/_components/PreviewSurface";
import { Field, Notice } from "@/components/ui";
import {
  buildThemePayload,
  isEmptyThemeConfig,
  readThemeDraft,
  THEME_FIELD_GROUPS,
  validateThemeDraft,
  type StorefrontConfig,
} from "@/lib/config/model";
import type { PreviewDraftConfig } from "@/lib/preview/model";
import type { FieldKind } from "@/lib/ui/field";
import { storefrontConfigSchema } from "@/lib/storefront/schemas";
import StateNotice from "../../_components/StateNotice";
import { useAdminResource } from "../../_components/useAdminResource";

const THEME_PATH = "/api/admin/config/theme";
const EMPTY_DRAFT: PreviewDraftConfig = {};

export interface ThemeEditorProps {
  previewOrigin: string;
}

function controlKind(kind: string): FieldKind {
  if (kind === "color" || kind === "css-color" || kind === "number" || kind === "text") {
    return kind === "color" || kind === "css-color" ? "text" : kind;
  }
  return kind === "select" || kind === "toggle" ? kind : "text";
}

/**
 * Theme screen island. It edits the sparse authored groups from contracts
 * 2.2.0 — never flat CSS keys — and sends the versioned envelope through the
 * guarded BFF. Blank fields keep the "" inherit sentinel.
 */
export default function ThemeEditor({ previewOrigin }: ThemeEditorProps) {
  const resource = useAdminResource<StorefrontConfig>({
    path: THEME_PATH,
    schema: storefrontConfigSchema,
    isEmpty: isEmptyThemeConfig,
  });
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  const config = resource.state.data;
  const baseDraft = config !== null ? readThemeDraft(config) : {};
  const draft = { ...baseDraft, ...overrides };
  const busy = resource.state.phase === "loading" || resource.save.phase === "saving";
  const blocked = resource.state.phase === "unauthorized" || resource.state.phase === "forbidden";
  const errors = validateThemeDraft(draft);
  const firstError = Object.keys(errors)[0];
  const validationMessage = firstError === undefined ? null : errors[firstError];
  const themePatch = buildThemePayload(draft, baseDraft);
  const dirty = config !== null && Object.keys(themePatch).length > 0;
  // An invalid draft is never posted: the surface shows the published config
  // instead of a patch the contract would reject.
  const previewDraft: PreviewDraftConfig = dirty && validationMessage === null ? { theme: themePatch } : EMPTY_DRAFT;

  function onRevert() {
    setOverrides({});
    resource.clearSave();
  }

  async function onSave() {
    if (config === null) return;
    if (Object.keys(errors).length > 0) {
      resource.setValidationErrors(errors);
      return;
    }
    const result = await resource.mutate("PUT", THEME_PATH, {
      configVersion: config.configVersion,
      theme: themePatch,
    });
    if (result.ok) {
      setOverrides({});
      await resource.reload();
    }
  }

  return (
    <div className="sf-panel flex flex-col gap-4">
      <StateNotice phase={resource.state.phase} message={resource.state.message} />
      {config !== null ? (
        <p className="text-sm text-[var(--muted-foreground)]" data-config-version={config.configVersion} data-revision={config.revision}>
          Contract {config.configVersion} · CMS revision {config.revision}
        </p>
      ) : null}
      {resource.state.phase === "empty" ? (
        <Notice state="empty" message="No theme has been stored yet. Blank values inherit the storefront defaults." />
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
      <p className="text-sm text-[var(--muted-foreground)]">Leave a value blank to inherit it (written as an empty-string sentinel).</p>
      {THEME_FIELD_GROUPS.map((group) => (
        <fieldset key={group.id} className="flex flex-col gap-4" data-theme-group={group.id}>
          <legend className="text-base font-semibold">{group.title}</legend>
          <div className="grid gap-4 md:grid-cols-2">
            {group.fields.map((field) => (
              <Field
                key={field.key}
                id={`theme-${field.key.replace(/\./g, "-")}`}
                label={field.label}
                name={field.key}
                kind={controlKind(field.kind)}
                options={field.options}
                value={draft[field.key] !== undefined ? draft[field.key] : ""}
                error={resource.save.errors[field.key]}
                disabled={busy || blocked}
                onChange={(value) => setOverrides({ ...overrides, [field.key]: value })}
              />
            ))}
          </div>
        </fieldset>
      ))}
      <PreviewSurface
        origin={previewOrigin}
        configVersion={config !== null ? config.configVersion : null}
        revision={config !== null ? config.revision : null}
        metadata={config !== null ? config.preview : undefined}
        draft={previewDraft}
        invalid={validationMessage !== null}
      />
      <PreviewControls
        dirty={dirty}
        busy={busy}
        disabled={blocked}
        validationMessage={validationMessage}
        onSave={() => void onSave()}
        onRevert={onRevert}
      />
    </div>
  );
}
