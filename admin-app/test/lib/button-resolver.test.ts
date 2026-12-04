import { describe, expect, it } from "vitest";
import { DEFAULT_BUTTON, resolveButton } from "@/lib/ui/button";

describe("button resolver", () => {
  it("owns the defaults in one place", () => {
    expect(resolveButton({})).toEqual({ variant: DEFAULT_BUTTON.variant, size: DEFAULT_BUTTON.size, state: "idle" });
  });

  it("prefers flat props over the options object", () => {
    expect(resolveButton({ variant: "danger" }, { variant: "secondary", size: "sm" }).variant).toBe("danger");
    expect(resolveButton({ size: "sm" }, { size: "md" }).size).toBe("sm");
  });

  it("falls back on unknown values and derives state", () => {
    expect(resolveButton({ variant: "nope" as never }).variant).toBe(DEFAULT_BUTTON.variant);
    expect(resolveButton({}, {}, { disabled: true, loading: true }).state).toBe("disabled");
    expect(resolveButton({}, {}, { loading: true }).state).toBe("loading");
  });
});
