"use client";

/**
 * Admin island for the storefront-rendered preview. It asks this origin only
 * for a storefront-minted token, loads the storefront document with
 * `?preview=<token>`, and posts a versioned config patch to that document.
 * Admin chrome tokens and auth cookies are never part of either channel.
 */

import { useEffect, useRef, useState } from "react";
import PreviewFrame, { type PreviewFrameState } from "@/components/admin/PreviewFrame";
import { Button, Notice } from "@/components/ui";
import {
  buildPreviewMessage,
  buildPreviewUrl,
  PREVIEW_EXPIRES_IN,
  PREVIEW_TOKEN_PATH,
  resolvePreviewMetadata,
  safePreviewOrigin,
  type PreviewDraftConfig,
} from "@/lib/preview/model";
import { previewTokenSchema, type PreviewMetadata } from "@/lib/storefront/schemas";
import { useAdminResource } from "./useAdminResource";

const TOKEN_PATH = `${PREVIEW_TOKEN_PATH}?expiresIn=${PREVIEW_EXPIRES_IN}`;
const EMPTY_DRAFT: PreviewDraftConfig = {};
// Stable identity matters: useAdminResource keys its load effect on `isEmpty`.
const neverEmpty = () => false;

export interface PreviewSurfaceProps {
  /** Server-provided storefront origin; never an arbitrary browser value. */
  origin: string;
  configVersion: string | null;
  revision: number | null;
  /** Sparse contract patch; `{}` means "show the published state". */
  draft: PreviewDraftConfig;
  metadata?: PreviewMetadata;
  invalid?: boolean;
}

function resolveState(src: string | null, loaded: boolean): PreviewFrameState {
  if (src === null) return "unavailable";
  return loaded ? "ready" : "loading";
}

export default function PreviewSurface({
  origin,
  configVersion,
  revision,
  draft,
  metadata,
  invalid = false,
}: PreviewSurfaceProps) {
  const tokenResource = useAdminResource({
    path: TOKEN_PATH,
    schema: previewTokenSchema,
    isEmpty: neverEmpty,
  });
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  const tokenData = tokenResource.state.data;
  const targetOrigin = safePreviewOrigin(origin);
  const token = tokenData !== null ? tokenData.token : null;
  const metadataResolved = resolvePreviewMetadata(metadata);
  const src =
    token !== null && targetOrigin !== null && configVersion !== null
      ? buildPreviewUrl({
          origin: targetOrigin,
          queryParam: metadataResolved.queryParam,
          token,
        })
      : null;
  const patch: PreviewDraftConfig = invalid ? EMPTY_DRAFT : draft;
  // Readiness is derived from the URL that fired `load`, so a refreshed token
  // cannot leave the old frame marked ready.
  const loaded = src !== null && loadedSrc === src;
  const state = resolveState(src, loaded);

  useEffect(() => {
    if (!loaded || src === null || targetOrigin === null || configVersion === null || revision === null) return;
    const frame = frameRef.current;
    if (frame === null || frame.contentWindow === null) return;
    const message = buildPreviewMessage({ configVersion, revision, config: patch });
    frame.contentWindow.postMessage(message, targetOrigin);
  }, [loaded, src, targetOrigin, configVersion, revision, patch]);

  return (
    <section className="sf-preview sf-panel flex flex-col gap-3" data-preview-state={state} data-preview-valid={String(!invalid)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong>Storefront preview</strong>
          <p className="text-sm text-[var(--muted-foreground)]">
            Draft changes appear here. Published visitors see no change until you save.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={tokenResource.state.phase === "loading"}
          aria-label="Refresh preview"
          onClick={() => void tokenResource.reload()}
        >
          Refresh preview
        </Button>
      </div>
      {src === null && tokenResource.state.phase !== "loading" ? (
        <Notice state="error" title="Preview unavailable" message="The storefront preview could not be loaded. Check your session and retry." />
      ) : null}
      <PreviewFrame
        src={src}
        title="Storefront preview"
        frameRef={frameRef}
        onLoad={() => setLoadedSrc(src)}
        state={state}
        configVersion={configVersion === null ? undefined : configVersion}
      />
    </section>
  );
}
