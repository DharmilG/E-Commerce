import { describe, expect, it } from "vitest";
import {
  buildPreviewMessage,
  buildPreviewUrl,
  isEmptyPreviewDraft,
  isPreviewDraftMessage,
  PREVIEW_MESSAGE_TYPE,
  resolvePreviewMetadata,
  safePreviewOrigin,
} from "@/lib/preview/model";
import { previewMetadataSchema, previewTokenSchema } from "@/lib/storefront/schemas";

const token = "v1.1799999999.abc123";
const metadata = { tokenUrl: "/api/admin/preview/token", queryParam: "preview", headerName: "x-preview-token" };

describe("preview token and metadata contract", () => {
  it("accepts only an opaque URL-safe storefront token with a parseable expiry", () => {
    expect(previewTokenSchema.safeParse({ token, expiresAt: "2099-01-01T00:00:00.000Z" }).success).toBe(true);
    expect(previewTokenSchema.safeParse({ token: "a?b&c", expiresAt: "2099-01-01T00:00:00.000Z" }).success).toBe(false);
    expect(previewTokenSchema.safeParse({ token: "", expiresAt: "2099-01-01T00:00:00.000Z" }).success).toBe(false);
    expect(previewTokenSchema.safeParse({ token, expiresAt: "not-a-date" }).success).toBe(false);
    expect(previewTokenSchema.safeParse({ token, expiresAt: "2099-01-01T00:00:00.000Z", scope: "admin" }).success).toBe(false);
  });

  it("reads the param name from the versioned envelope and defaults only when absent", () => {
    expect(previewMetadataSchema.safeParse(metadata).success).toBe(true);
    expect(resolvePreviewMetadata(metadata).queryParam).toBe("preview");
    expect(resolvePreviewMetadata(undefined)).toEqual(metadata);
    expect(previewMetadataSchema.safeParse({ ...metadata, queryParam: "a b" }).success).toBe(false);
  });
});

describe("preview URL contract", () => {
  it("puts only the minted token in the configured query parameter", () => {
    const url = new URL(buildPreviewUrl({ origin: "http://localhost:3000", queryParam: "preview", token }));
    expect(url.origin).toBe("http://localhost:3000");
    expect(url.pathname).toBe("/");
    expect(url.searchParams.get("preview")).toBe(token);
    expect(url.searchParams.size).toBe(1);
    expect(url.hash).toBe("");
    expect(url.search).not.toMatch(/sf_at|sf_rt|Authorization/i);
  });

  it("rejects a host-switching path, a bad origin and an unsafe token", () => {
    expect(() => buildPreviewUrl({ origin: "http://localhost:3000", queryParam: "preview", token, path: "//evil.test" })).toThrow();
    expect(() => buildPreviewUrl({ origin: "javascript:alert(1)", queryParam: "preview", token })).toThrow();
    expect(() => buildPreviewUrl({ origin: "http://localhost:3000", queryParam: "preview", token: "a#b" })).toThrow();
    expect(safePreviewOrigin("http://user:pass@localhost:3000")).toBeNull();
  });
});

describe("versioned draft message contract", () => {
  it("carries a semver-like version, numeric revision and sparse contract fields", () => {
    const message = buildPreviewMessage({
      configVersion: "2.2.0",
      revision: 7,
      config: { theme: { palette: { brand: { brand: "#123456" } } } },
    });
    expect(message).toEqual({
      type: PREVIEW_MESSAGE_TYPE,
      configVersion: "2.2.0",
      revision: 7,
      config: { theme: { palette: { brand: { brand: "#123456" } } } },
    });
    expect(isPreviewDraftMessage(message)).toBe(true);
    expect(isPreviewDraftMessage({ ...message, configVersion: "latest" })).toBe(false);
    expect(isPreviewDraftMessage({ ...message, token })).toBe(false);
  });

  it("uses an empty patch as the explicit published-state revert", () => {
    const message = buildPreviewMessage({ configVersion: "2.2.0", revision: 7, config: {} });
    expect(isEmptyPreviewDraft(message.config)).toBe(true);
    expect(isPreviewDraftMessage(message)).toBe(true);
    expect(() => buildPreviewMessage({ configVersion: "2.2.0", revision: -1, config: {} })).toThrow();
  });
});
