import { Button } from "@/components/ui";

export interface PreviewControlsProps {
  dirty: boolean;
  busy: boolean;
  disabled: boolean;
  /** First validation message, or null when the draft is valid. */
  validationMessage: string | null;
  onSave: () => void;
  onRevert: () => void;
  saveLabel?: string;
}

/**
 * Composed dumb block: the island owns dirty/validation/save state, these
 * buttons only report intent. Revert is local — it never calls the BFF.
 */
export default function PreviewControls({
  dirty,
  busy,
  disabled,
  validationMessage,
  onSave,
  onRevert,
  saveLabel = "Save changes",
}: PreviewControlsProps) {
  return (
    <div className="sf-preview-controls flex flex-col gap-2" data-dirty={String(dirty)} data-invalid={String(validationMessage !== null)}>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || !dirty}
          aria-label="Revert changes"
          onClick={onRevert}
        >
          Revert changes
        </Button>
        <Button onClick={onSave} loading={busy} disabled={disabled}>
          {saveLabel}
        </Button>
      </div>
      {validationMessage !== null ? (
        <p className="sf-preview-controls__error" role="alert">
          {validationMessage}
        </p>
      ) : null}
    </div>
  );
}
