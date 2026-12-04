# adm-017 — theme live preview integration

Status: done (2026-11-29). Reused the existing `PreviewSurface` in a sticky desktop pane; preview patches come from the existing `buildThemePayload`, so no new bridge was needed. Live browser check: editing Brand to #e11d48 produced a red swatch, Changed badge, "1 unsaved change", and a ready preview frame. Test change reverted.
