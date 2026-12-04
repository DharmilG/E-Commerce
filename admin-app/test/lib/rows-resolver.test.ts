import { describe, expect, it } from "vitest";
import { DEFAULT_ROWS, resolveRows } from "@/lib/ui/rows";

describe("rows resolver", () => {
  it("owns the empty default and copies arrays", () => {
    expect(resolveRows({}).columns).toEqual(DEFAULT_ROWS.columns);
    const source = ["A"];
    const resolved = resolveRows({ columns: source });
    resolved.columns.push("B");
    expect(source).toEqual(["A"]);
  });

  it("prefers flat columns over options", () => {
    expect(resolveRows({ columns: ["Flat"] }, { columns: ["Option"] }).columns).toEqual(["Flat"]);
  });
});
