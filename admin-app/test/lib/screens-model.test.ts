import { describe, expect, it } from "vitest";
import { resolveFields, resolveScreen } from "@/lib/screens/model";
import { validateDraft } from "@/lib/screens/validation";
import { describeFailure, IDLE_SAVE, phaseForResult } from "@/lib/ui/resource";

describe("screen model and validation", () => {
  it("resolves screen descriptors and config-supplied labels", () => {
    expect(resolveScreen("theme").href).toBe("/theme");
    const fields = resolveFields("footer", { tagline: "Footer tagline" });
    expect(fields.find((field) => field.key === "tagline")?.label).toBe("Footer tagline");
  });

  it("reports required, numeric, select and JSON failures", () => {
    const fields = resolveFields("blog");
    const result = validateDraft(fields, {
      title: "", slug: "post", status: "nope", excerpt: "", categoryId: "c1", content: "[]",
    });
    expect(result.ok).toBe(false);
    expect(Object.keys(result.errors).sort()).toEqual(["status", "title"]);
    expect(validateDraft(fields, {
      title: "Post", slug: "post", status: "draft", categoryId: "c1", content: "[]",
    }).ok).toBe(true);
    const badJson = validateDraft(resolveFields("navigation"), { brandLabel: "A", items: "{" });
    expect(badJson.errors.items).toMatch(/valid JSON/);
  });

  it("maps read results into explicit phases", () => {
    expect(phaseForResult({ ok: true, data: [] }, (data: unknown[]) => data.length === 0).phase).toBe("empty");
    expect(phaseForResult({ ok: false, kind: "unauthorized", status: 401, code: null, message: null }, () => false).phase).toBe("unauthorized");
    expect(describeFailure({ kind: "forbidden", code: null, message: null })).toMatch(/admin role/);
    expect(IDLE_SAVE.phase).toBe("idle");
  });
});
