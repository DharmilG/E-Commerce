"use client";

import { useState } from "react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/shadcn";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/shadcn";
import TokenRow from "@/components/theme/TokenRow";
import PreviewControls from "@/components/admin/PreviewControls";
import PreviewSurface from "@/app/(admin)/_components/PreviewSurface";
import Notice from "@/components/ui/Notice";
import {
  buildThemePayload, isEmptyThemeConfig, readThemeDraft, THEME_FIELDS,
  validateThemeDraft, type StorefrontConfig,
} from "@/lib/config/model";
import { storefrontConfigSchema } from "@/lib/storefront/schemas";
import type { PreviewDraftConfig } from "@/lib/preview/model";
import { changedKeys, FIELD_PAIRINGS, groupsForTab, STUDIO_TABS } from "@/lib/theme/studio";
import StateNotice from "../../_components/StateNotice";
import { useAdminResource } from "../../_components/useAdminResource";

const THEME_PATH = "/api/admin/config/theme";
const EMPTY_DRAFT: PreviewDraftConfig = {};

export interface ThemeStudioProps {
  previewOrigin: string;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.values(value).every((item) => typeof item === "string");
}

export default function ThemeStudio({ previewOrigin }: ThemeStudioProps) {
  const resource = useAdminResource<StorefrontConfig>({
    path: THEME_PATH, schema: storefrontConfigSchema, isEmpty: isEmptyThemeConfig,
  });
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [onlyChanged, setOnlyChanged] = useState(false);

  const config = resource.state.data;
  const baseDraft = config !== null ? readThemeDraft(config) : {};
  const draft = { ...baseDraft, ...overrides };
  const errors = validateThemeDraft(draft);
  const validationMessage = Object.keys(errors)[0] !== undefined ? errors[Object.keys(errors)[0]] : null;
  const themePatch = buildThemePayload(draft, baseDraft);
  const changed = changedKeys(draft, baseDraft);
  const dirty = config !== null && changed.length > 0;
  const busy = resource.state.phase === "loading" || resource.save.phase === "saving";
  const blocked = resource.state.phase === "unauthorized" || resource.state.phase === "forbidden";
  const previewDraft: PreviewDraftConfig = dirty && validationMessage === null ? { theme: themePatch } : EMPTY_DRAFT;

  function setValue(key: string, value: string) {
    setOverrides((current) => ({ ...current, [key]: value }));
  }

  function revert() {
    setOverrides({});
    resource.clearSave();
  }

  function resetAll() {
    setOverrides(Object.fromEntries(THEME_FIELDS.map((field) => [field.key, ""])));
    resource.clearSave();
  }

  async function save() {
    if (config === null) return;
    if (Object.keys(errors).length > 0) {
      resource.setValidationErrors(errors);
      return;
    }
    const result = await resource.mutate("PUT", THEME_PATH, {
      configVersion: config.configVersion, theme: themePatch,
    });
    if (result.ok) {
      setOverrides({});
      await resource.reload();
    }
  }

  function matches(key: string, label: string): boolean {
    if (onlyChanged && !changed.includes(key)) return false;
    if (query.trim() === "") return true;
    const needle = query.trim().toLowerCase();
    return key.toLowerCase().includes(needle) || label.toLowerCase().includes(needle);
  }

  function importJson(raw: string) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isStringRecord(parsed)) {
        resource.setValidationErrors({ advanced: "Expected a JSON object of string values." });
        return;
      }
      const allowed = new Set(THEME_FIELDS.map((field) => field.key));
      for (const key of Object.keys(parsed)) {
        if (!allowed.has(key)) {
          resource.setValidationErrors({ advanced: `Unknown theme key: ${key}` });
          return;
        }
      }
      setOverrides(parsed);
      resource.clearSave();
    } catch {
      resource.setValidationErrors({ advanced: "Invalid JSON." });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <StateNotice phase={resource.state.phase} message={resource.state.message} />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Theme Studio</h1>
          <p className="text-sm text-muted-foreground">Shape the storefront palette, typography and component details</p>
          <div className="mt-2 flex items-center gap-2">
            {config !== null ? (
              <Badge variant="muted" data-config-version={config.configVersion} data-revision={config.revision}>
                Contract {config.configVersion} · revision {config.revision}
              </Badge>
            ) : null}
            <Badge variant={dirty ? "secondary" : "muted"}>{dirty ? `${changed.length} unsaved change${changed.length === 1 ? "" : "s"}` : "No changes"}</Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a token…"
            aria-label="Find a theme token"
            className="h-9 w-48"
          />
          <Button variant={onlyChanged ? "secondary" : "outline"} size="sm" onClick={() => setOnlyChanged(!onlyChanged)} aria-pressed={onlyChanged}>
            Changed only
          </Button>
          <Button variant="outline" size="sm" disabled={busy || blocked} onClick={resetAll}>Reset all</Button>
          <Button variant="outline" size="sm" disabled={busy || blocked || !dirty} onClick={revert}>Revert</Button>
          <Button size="sm" disabled={busy || blocked || !dirty} onClick={() => void save()}>Save theme</Button>
        </div>
      </header>

      {resource.state.phase === "empty" ? <Notice state="empty" message="No theme has been stored yet. Blank values inherit the storefront defaults." /> : null}
      {resource.save.phase === "success" ? <Notice state="success" title="" message={resource.save.message} /> : null}
      {resource.save.phase === "error" ? <Notice state="error" message={resource.save.message} /> : null}
      {Object.keys(resource.save.errors).length > 0 ? (
        <Notice state="error" message="Fix the highlighted fields and try again." action={
          <ul className="list-disc pl-5 text-sm">{Object.entries(resource.save.errors).map(([key, message]) => <li key={key}>{message}</li>)}</ul>
        } />
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Tabs defaultValue="palette">
          <TabsList>
            {STUDIO_TABS.map((tab) => <TabsTrigger key={tab.id} value={tab.id}>{tab.label}</TabsTrigger>)}
          </TabsList>

          {STUDIO_TABS.map((tab) => (
            <TabsContent key={tab.id} value={tab.id} className="flex flex-col gap-4">
              {tab.id === "advanced" ? (
                <Card>
                  <CardHeader className="px-5"><CardTitle>Raw draft</CardTitle></CardHeader>
                  <CardContent className="flex flex-col gap-3 px-5 pb-5">
                    <p className="text-xs text-muted-foreground">Only changed keys are written. Blank values keep the inherit sentinel.</p>
                    <textarea
                      aria-label="Raw theme draft JSON"
                      rows={14}
                      value={JSON.stringify(draft, null, 2)}
                      readOnly
                      className="w-full rounded-md border border-input bg-muted px-3 py-2 font-mono text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(JSON.stringify(draft, null, 2))}>Copy JSON</Button>
                      <Button variant="outline" size="sm" onClick={() => importJson(prompt("Paste theme draft JSON") ?? "")}>Import JSON</Button>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <Accordion type="multiple" defaultValue={groupsForTab(tab.id).map((group) => group.id)}>
                  {groupsForTab(tab.id).map((group) => {
                    const fields = group.fields.filter((field) => matches(field.key, field.label));
                    if (fields.length === 0) return null;
                    return (
                      <AccordionItem key={group.id} value={group.id}>
                        <Card className="gap-0 rounded-none border-0 border-b border-border py-0 shadow-none last:border-b-0">
                          <AccordionTrigger className="px-1">
                            <span className="flex flex-col items-start gap-0.5">
                              <span>{group.title}</span>
                              <span className="text-[11px] font-normal text-muted-foreground">{fields.length} tokens</span>
                            </span>
                          </AccordionTrigger>
                          <AccordionContent>
                            <div className="grid gap-3 md:grid-cols-2">
                              {fields.map((field) => {
                                const backgroundKey = FIELD_PAIRINGS[field.key];
                                return (
                                  <TokenRow
                                    key={field.key}
                                    field={field}
                                    value={draft[field.key] ?? ""}
                                    baseValue={baseDraft[field.key] ?? ""}
                                    backgroundValue={backgroundKey !== undefined ? draft[backgroundKey] ?? baseDraft[backgroundKey] : undefined}
                                    disabled={busy || blocked}
                                    error={resource.save.errors[field.key]}
                                    changed={changed.includes(field.key)}
                                    onChange={(value) => setValue(field.key, value)}
                                  />
                                );
                              })}
                            </div>
                          </AccordionContent>
                        </Card>
                      </AccordionItem>
                    );
                  })}
                </Accordion>
              )}
            </TabsContent>
          ))}
        </Tabs>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          <PreviewSurface
            origin={previewOrigin}
            configVersion={config !== null ? config.configVersion : null}
            revision={config !== null ? config.revision : null}
            metadata={config !== null ? config.preview : undefined}
            draft={previewDraft}
            invalid={validationMessage !== null}
          />
        </aside>
      </div>

      <PreviewControls dirty={dirty} busy={busy} disabled={blocked} validationMessage={validationMessage} onSave={() => void save()} onRevert={revert} />
    </div>
  );
}
