import { describe, expect, it } from "vitest";
import { DEFAULT_NOTICE_COPY, resolveNotice } from "@/lib/ui/notice";

describe("notice resolver", () => {
  it("owns default copy", () => {
    expect(resolveNotice("loading").title).toBe(DEFAULT_NOTICE_COPY.loading);
    expect(resolveNotice("empty").tone).toBe("info");
  });

  it("uses flat copy ahead of options", () => {
    expect(resolveNotice("error", { title: "Flat" }, { title: "Option", message: "Opt" }).title).toBe("Flat");
    expect(resolveNotice("error", {}, { message: "Opt" }).message).toBe("Opt");
  });

  it("fails unknown state closed to error", () => {
    expect(resolveNotice("nope" as never).state).toBe("error");
  });
});
