"use client";

import { useState } from "react";
import PreviewControls from "@/components/admin/PreviewControls";
import PreviewSurface from "@/app/(admin)/_components/PreviewSurface";
import { Button, Field, Notice } from "@/components/ui";
import {
  MAX_COLUMNS,
  MAX_GROUPS,
  MAX_ITEMS,
  MIN_COLUMNS,
  NAVIGATION_PATH,
  addGroup,
  addItem,
  applyGroupsToDocument,
  buildGroupsPayload,
  duplicateGroup,
  internalHrefOptions,
  linkOptions,
  moveGroup,
  readGroups,
  removeGroup,
  removeItem,
  updateGroup,
  updateItem,
  validateGroups,
  type NavGroupDraft,
} from "@/lib/navigation/model";
import {
  PREVIEW_CONFIG_VERSION,
  type PreviewDraftConfig,
} from "@/lib/preview/model";
import { navigationResponseSchema, type NavSettingsDocument } from "@/lib/storefront/schemas";
import StateNotice from "../../_components/StateNotice";
import { useAdminResource } from "../../_components/useAdminResource";

// Stable identity matters: useAdminResource keys its load effect on `isEmpty`.
function isEmptyNav(data: { configured?: boolean; navbar: NavSettingsDocument }): boolean {
  return data.configured !== true && linkOptions(data.navbar).length === 0;
}

const EMPTY_DRAFT: PreviewDraftConfig = {};

export interface NavigationEditorProps {
  previewOrigin: string;
}

/**
 * Mega-menu island. Groups are attached to one nav link, so the merchant
 * selects that link first; every control below is controlled by this island
 * and all writes go through the guarded admin BFF, never to a service.
 */
export default function NavigationEditor({ previewOrigin }: NavigationEditorProps) {
  const resource = useAdminResource({
    path: NAVIGATION_PATH,
    schema: navigationResponseSchema,
    isEmpty: isEmptyNav,
  });
  const [linkIndex, setLinkIndex] = useState(0);
  const [draft, setDraft] = useState<NavGroupDraft[] | null>(null);

  const document = resource.state.data !== null ? resource.state.data.navbar : null;
  const links = document !== null ? linkOptions(document) : [];
  const activeIndex = links.length === 0 ? -1 : Math.min(linkIndex, links.length - 1);
  const choices = links.map((link) =>
    link.href === "" ? link.label : `${link.label} (${link.href})`,
  );
  const activeChoice = activeIndex < 0 ? "" : choices[activeIndex];
  // Derived state: the fetched document is the base, edits are an explicit
  // overlay. No effect can clobber a merchant edit after a background reload.
  const baseGroups = document !== null && activeIndex >= 0 ? readGroups(document, activeIndex) : [];
  const groups = draft !== null ? draft : baseGroups;
  const hrefChoices = document !== null ? internalHrefOptions(document) : [];
  const errors = resource.save.errors;
  const busy = resource.state.phase === "loading" || resource.save.phase === "saving";
  const blocked = resource.state.phase === "unauthorized" || resource.state.phase === "forbidden";
  const disabled = busy || blocked;
  const validation = validateGroups(groups);
  const firstError = Object.keys(validation)[0];
  const dirty = document !== null && activeIndex >= 0 && JSON.stringify(groups) !== JSON.stringify(baseGroups);
  const validationMessage = dirty && firstError !== undefined ? validation[firstError] : null;
  // The patch uses the same nested document shape as the PUT; an invalid draft
  // falls back to "published" rather than sending a patch the CMS would reject.
  const previewDraft: PreviewDraftConfig =
    dirty && validationMessage === null && document !== null
      ? { navigation: applyGroupsToDocument(document, activeIndex, buildGroupsPayload(groups)) }
      : EMPTY_DRAFT;

  function onRevert() {
    setDraft(null);
    resource.clearSave();
  }

  function changeGroups(next: NavGroupDraft[]) {
    setDraft(next);
    if (resource.save.phase !== "idle") resource.clearSave();
  }

  function changeLink(value: string) {
    const next = choices.indexOf(value);
    if (next < 0 || document === null) return;
    setLinkIndex(next);
    setDraft(readGroups(document, next));
    if (resource.save.phase !== "idle") resource.clearSave();
  }

  async function onSave() {
    if (document === null || activeIndex < 0) return;
    if (Object.keys(validation).length > 0) {
      resource.setValidationErrors(validation);
      return;
    }
    const payload = applyGroupsToDocument(document, activeIndex, buildGroupsPayload(groups));
    const result = await resource.mutate("PUT", NAVIGATION_PATH, payload);
    if (result.ok) {
      setDraft(null);
      await resource.reload();
    }
  }

  return (
    <div className="sf-nav-editor sf-panel flex flex-col gap-4" data-link-index={activeIndex} data-group-count={groups.length}>
      <StateNotice phase={resource.state.phase} message={resource.state.message} />
      {resource.state.data !== null ? (
        <p
          className="text-sm text-[var(--muted-foreground)]"
          data-nav-version={resource.state.data.version}
          data-configured={String(resource.state.data.configured === true)}
        >
          CMS revision {resource.state.data.version} · {resource.state.data.configured === true ? "Configured" : "Not configured"}
        </p>
      ) : null}
      {resource.state.phase === "empty" ? (
        <Notice state="empty" message="No navigation has been authored yet. Add a nav link in the CMS before editing its mega-menu groups." />
      ) : null}
      {resource.save.phase === "success" ? <Notice state="success" title="" message={resource.save.message} /> : null}
      {resource.save.phase === "error" ? (
        <Notice
          state="error"
          message={resource.save.message}
          action={
            Object.keys(errors).length > 0 ? (
              <ul className="list-disc pl-5 text-sm">
                {Object.entries(errors).map(([key, message]) => (
                  <li key={key}>{message}</li>
                ))}
              </ul>
            ) : undefined
          }
        />
      ) : null}

      {links.length === 0 ? null : (
        <>
          <Field
            id="nav-link-picker"
            label="Nav link"
            name="nav-link"
            kind="select"
            options={choices}
            value={activeChoice}
            disabled={disabled}
            help="Groups are attached to the selected link."
            onChange={changeLink}
          />

          {groups.map((group, groupIndex) => {
            const prefix = `groups.${groupIndex}`;
            const itemInvalid = group.items.some((_item, itemIndex) =>
              Object.keys(errors).some((key) => key.startsWith(`${prefix}.items.${itemIndex}.`)),
            );
            return (
              <fieldset
                key={group.id}
                className="sf-nav-group sf-panel flex flex-col gap-3"
                data-group-index={groupIndex}
                data-promo={String(group.promoEnabled)}
                data-invalid={String(errors[`${prefix}.title`] !== undefined || itemInvalid)}
              >
                <legend className="text-base font-semibold">Group {groupIndex + 1}</legend>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Move group ${groupIndex + 1} up`}
                    disabled={disabled || groupIndex === 0}
                    onClick={() => changeGroups(moveGroup(groups, groupIndex, -1))}
                  >
                    Move up
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Move group ${groupIndex + 1} down`}
                    disabled={disabled || groupIndex === groups.length - 1}
                    onClick={() => changeGroups(moveGroup(groups, groupIndex, 1))}
                  >
                    Move down
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Duplicate group ${groupIndex + 1}`}
                    disabled={disabled || groups.length >= MAX_GROUPS}
                    onClick={() => changeGroups(duplicateGroup(groups, groupIndex))}
                  >
                    Duplicate
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    aria-label={`Remove group ${groupIndex + 1}`}
                    disabled={disabled}
                    onClick={() => changeGroups(removeGroup(groups, groupIndex))}
                  >
                    Remove group
                  </Button>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <Field
                    label="Group title"
                    name={`group-${groupIndex}-title`}
                    value={group.title}
                    required
                    error={errors[`${prefix}.title`]}
                    disabled={disabled}
                    onChange={(value) => changeGroups(updateGroup(groups, groupIndex, { title: value }))}
                  />
                  <Field
                    label="Columns"
                    name={`group-${groupIndex}-columns`}
                    kind="number"
                    value={group.columns}
                    error={errors[`${prefix}.columns`]}
                    disabled={disabled}
                    help={`Optional layout hint, ${MIN_COLUMNS} to ${MAX_COLUMNS} columns.`}
                    onChange={(value) => changeGroups(updateGroup(groups, groupIndex, { columns: value }))}
                  />
                </div>

                <Field
                  label="Promo tile"
                  name={`group-${groupIndex}-promo-enabled`}
                  kind="toggle"
                  value={String(group.promoEnabled)}
                  disabled={disabled}
                  onChange={(value) => changeGroups(updateGroup(groups, groupIndex, { promoEnabled: value === "true" }))}
                />
                {group.promoEnabled ? (
                  <div className="grid gap-3 md:grid-cols-2" data-promo-fields={groupIndex}>
                    <Field
                      label="Promo title"
                      name={`group-${groupIndex}-promo-title`}
                      value={group.promoTitle}
                      required
                      error={errors[`${prefix}.promo.title`]}
                      disabled={disabled}
                      onChange={(value) => changeGroups(updateGroup(groups, groupIndex, { promoTitle: value }))}
                    />
                    <Field
                      label="Promo href"
                      name={`group-${groupIndex}-promo-href`}
                      value={group.promoHref}
                      required
                      error={errors[`${prefix}.promo.href`]}
                      disabled={disabled}
                      onChange={(value) => changeGroups(updateGroup(groups, groupIndex, { promoHref: value }))}
                    />
                    <Field
                      label="Promo description"
                      name={`group-${groupIndex}-promo-description`}
                      value={group.promoDescription}
                      error={errors[`${prefix}.promo.description`]}
                      disabled={disabled}
                      onChange={(value) => changeGroups(updateGroup(groups, groupIndex, { promoDescription: value }))}
                    />
                    <Field
                      label="Promo image"
                      name={`group-${groupIndex}-promo-image`}
                      value={group.promoImageUrl}
                      error={errors[`${prefix}.promo.imageUrl`]}
                      disabled={disabled}
                      onChange={(value) => changeGroups(updateGroup(groups, groupIndex, { promoImageUrl: value }))}
                    />
                    <Field
                      label="Promo badge"
                      name={`group-${groupIndex}-promo-badge`}
                      value={group.promoBadge}
                      error={errors[`${prefix}.promo.badge`]}
                      disabled={disabled}
                      onChange={(value) => changeGroups(updateGroup(groups, groupIndex, { promoBadge: value }))}
                    />
                  </div>
                ) : null}

                <div className="flex flex-col gap-3">
                  {group.items.map((item, itemIndex) => {
                    const itemPrefix = `${prefix}.items.${itemIndex}`;
                    const pickerId = `href-picker-${groupIndex}-${itemIndex}`;
                    return (
                      <div
                        key={item.id}
                        className="sf-nav-item grid gap-3 md:grid-cols-2"
                        data-item-index={itemIndex}
                        data-invalid={String(
                          Object.keys(errors).some((key) => key.startsWith(`${itemPrefix}.`)),
                        )}
                      >
                        <Field
                          label="Label"
                          name={`group-${groupIndex}-item-${itemIndex}-label`}
                          value={item.label}
                          required
                          error={errors[`${itemPrefix}.label`]}
                          disabled={disabled}
                          onChange={(value) => changeGroups(updateItem(groups, groupIndex, itemIndex, { label: value }))}
                        />
                        <Field
                          label="Href"
                          name={`group-${groupIndex}-item-${itemIndex}-href`}
                          value={item.href}
                          required
                          error={errors[`${itemPrefix}.href`]}
                          disabled={disabled}
                          help="Internal path or http(s) URL."
                          onChange={(value) => changeGroups(updateItem(groups, groupIndex, itemIndex, { href: value }))}
                        />
                        <div className="sf-field flex flex-col gap-1">
                          <label className="sf-field__label" htmlFor={pickerId}>Internal link</label>
                          {/* A one-shot picker: the text href above stays the source of truth. */}
                          <select
                            id={pickerId}
                            className="sf-field__input"
                            data-href-picker={itemIndex}
                            value=""
                            disabled={disabled || hrefChoices.length === 0}
                            onChange={(event) => {
                              const href = event.target.value;
                              if (href !== "") {
                                changeGroups(updateItem(groups, groupIndex, itemIndex, { href }));
                              }
                            }}
                          >
                            <option value="">Choose an internal link</option>
                            {hrefChoices.map((href) => (
                              <option key={href} value={href}>{href}</option>
                            ))}
                          </select>
                        </div>
                        <Field
                          label="Description"
                          name={`group-${groupIndex}-item-${itemIndex}-description`}
                          value={item.description}
                          error={errors[`${itemPrefix}.description`]}
                          disabled={disabled}
                          onChange={(value) => changeGroups(updateItem(groups, groupIndex, itemIndex, { description: value }))}
                        />
                        <Field
                          label="Badge"
                          name={`group-${groupIndex}-item-${itemIndex}-badge`}
                          value={item.badge}
                          error={errors[`${itemPrefix}.badge`]}
                          disabled={disabled}
                          onChange={(value) => changeGroups(updateItem(groups, groupIndex, itemIndex, { badge: value }))}
                        />
                        <div className="flex items-end">
                          <Button
                            size="sm"
                            variant="danger"
                            aria-label={`Remove item ${itemIndex + 1} in group ${groupIndex + 1}`}
                            disabled={disabled}
                            onClick={() => changeGroups(removeItem(groups, groupIndex, itemIndex))}
                          >
                            Remove item
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <Button
                  size="sm"
                  variant="secondary"
                  disabled={disabled || group.items.length >= MAX_ITEMS}
                  onClick={() => changeGroups(addItem(groups, groupIndex))}
                >
                  Add item
                </Button>
              </fieldset>
            );
          })}

          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={disabled || groups.length >= MAX_GROUPS}
              onClick={() => changeGroups(addGroup(groups))}
            >
              Add group
            </Button>
          </div>
        </>
      )}
      <PreviewSurface
        origin={previewOrigin}
        configVersion={PREVIEW_CONFIG_VERSION}
        revision={resource.state.data !== null ? resource.state.data.version : null}
        draft={previewDraft}
        invalid={validationMessage !== null}
      />
      {blocked ? null : (
        <PreviewControls
          dirty={dirty}
          busy={busy}
          disabled={blocked}
          validationMessage={validationMessage}
          onSave={() => void onSave()}
          onRevert={onRevert}
        />
      )}
    </div>
  );
}
