import type { RefObject } from "react";

export type PreviewFrameState = "loading" | "ready" | "unavailable";

export interface PreviewFrameProps {
  /** Built by the pure preview model from the BFF-minted token. */
  src: string | null;
  title: string;
  frameRef: RefObject<HTMLIFrameElement | null>;
  onLoad: () => void;
  state: PreviewFrameState;
  configVersion?: string;
}

/**
 * Composed dumb block: props → JSX. The document inside the frame is rendered
 * by the storefront, so no merchant var or token ever enters this document.
 */
export default function PreviewFrame({
  src,
  title,
  frameRef,
  onLoad,
  state,
  configVersion,
}: PreviewFrameProps) {
  return (
    <div className="sf-preview__wrap" data-preview-state={state}>
      {src === null ? (
        <p className="sf-preview__placeholder" role="status">
          Preview is unavailable until a storefront token is issued.
        </p>
      ) : (
        <iframe
          ref={frameRef}
          className="sf-preview__frame"
          src={src}
          title={title}
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="no-referrer"
          onLoad={onLoad}
          data-config-version={configVersion === undefined ? "" : configVersion}
        />
      )}
    </div>
  );
}
