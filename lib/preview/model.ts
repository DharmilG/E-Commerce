/**
 * Pure preview envelope model: URL, token and versioned draft patch.
 *
 * The iframe is a storefront document. This repo only asks the storefront BFF
 * for a scoped token and posts a *contract patch* for the storefront surface
 * to resolve; it never emits merchant paint vars or admin cookies. Rejected:
 * an admin-rendered preview (merchant tokens would enter admin chrome) and a
 * wildcard postMessage target (any frame could receive the draft).
 */

import { z } from "zod";
import {
  DEFAULT_PREVIEW_METADATA,
  jsonRecordSchema,
  previewMetadataSchema,
  previewTokenSchema,
  type PreviewMetadata,
} from "@/lib/storefront/schemas";

export const PREVIEW_TOKEN_PATH = "/api/admin/preview/token";
export const PREVIEW_EXPIRES_IN = 300;
export const PREVIEW_MESSAGE_TYPE = "ecom:storefront-preview-draft@1";
export const PREVIEW_SURFACE_PATH = "/";
/**
 * The navigation BFF reports only a numeric CMS revision, so its patch carries
 * the shape version pinned by this repo's contracts tarball. Theme patches use
 * the `configVersion` read from the versioned envelope instead.
 */
export const PREVIEW_CONFIG_VERSION = "2.2.0";

const configVersionSchema = z
  .string()
  .regex(
    /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/,
    "configVersion must be semver-like",
  );

/** Sparse contract fields the storefront surface resolves into its own vars. */
export const previewDraftConfigSchema = z
  .object({
    theme: jsonRecordSchema.optional(),
    navigation: z.union([z.array(z.unknown()), jsonRecordSchema]).optional(),
    footer: jsonRecordSchema.optional(),
  })
  .strict();

export type PreviewDraftConfig = z.infer<typeof previewDraftConfigSchema>;

export const previewDraftMessageSchema = z
  .object({
    type: z.literal(PREVIEW_MESSAGE_TYPE),
    configVersion: configVersionSchema,
    revision: z.number().int().nonnegative(),
    config: previewDraftConfigSchema,
  })
  .strict();

export type PreviewDraftMessage = z.infer<typeof previewDraftMessageSchema>;

export function isPreviewDraftMessage(value: unknown): value is PreviewDraftMessage {
  return previewDraftMessageSchema.safeParse(value).success;
}

export function resolvePreviewMetadata(value: unknown): PreviewMetadata {
  const parsed = previewMetadataSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_PREVIEW_METADATA;
}

/** Returns null instead of throwing so an island can show an explicit error face. */
export function safePreviewOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username !== "" || url.password !== "") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export interface PreviewUrlInput {
  origin: string;
  queryParam: string;
  token: string;
  path?: string;
}

/**
 * Only the minted preview token is placed in the URL. A path is forced to be
 * same-origin because `new URL("//evil.test", origin)` would silently switch
 * hosts and hand the token to another site.
 */
export function buildPreviewUrl(input: PreviewUrlInput): string {
  const origin = safePreviewOrigin(input.origin);
  if (origin === null) throw new Error("preview origin must be an absolute http(s) URL");
  const path = input.path === undefined ? PREVIEW_SURFACE_PATH : input.path;
  if (!path.startsWith("/") || path.startsWith("//") || /[\\\u0000-\u001f]/.test(path)) {
    throw new Error("preview path must be a same-origin internal path");
  }
  const token = previewTokenSchema.shape.token.parse(input.token);
  const queryParam = previewMetadataSchema.shape.queryParam.parse(input.queryParam);
  const url = new URL(path, origin);
  url.searchParams.set(queryParam, token);
  url.hash = "";
  return url.toString();
}

export interface PreviewMessageInput {
  configVersion: string;
  revision: number;
  config: PreviewDraftConfig;
}

/** Empty `config` is the explicit "show published state" patch. */
export function buildPreviewMessage(input: PreviewMessageInput): PreviewDraftMessage {
  return previewDraftMessageSchema.parse({
    type: PREVIEW_MESSAGE_TYPE,
    configVersion: input.configVersion,
    revision: input.revision,
    config: input.config,
  });
}

export function isEmptyPreviewDraft(config: PreviewDraftConfig): boolean {
  return Object.keys(config).length === 0;
}
