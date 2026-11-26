import { describe, expect, it } from "vitest";
import { DEFAULT_FIELD, resolveField } from "@/lib/ui/field";

describe("field resolver", () => {
  it("owns defaults", () => {
    expect(resolveField({})).toEqual({
      kind: DEFAULT_FIELD.kind,
      required: DEFAULT_FIELD.required,
      options: [],
    });
  });

  it("lets flat props win over options", () => {
    expect(resolveField({ kind: "textarea" }, { kind: "select", required: true }).kind).toBe("textarea");
    expect(resolveField({ required: false }, { required: true }).required).toBe(false);
    expect(resolveField({ options: ["a"] }, { options: ["b"] }).options).toEqual(["a"]);
  });

  it("falls back on an unknown kind", () => {
    expect(resolveField({ kind: "nope" as never }).kind).toBe(DEFAULT_FIELD.kind);
  });
});
