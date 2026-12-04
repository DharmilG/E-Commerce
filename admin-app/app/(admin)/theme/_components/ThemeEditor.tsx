"use client";

import ThemeStudio from "./ThemeStudio";

export interface ThemeEditorProps {
  previewOrigin: string;
}

/** Route island: the theme screen is now the full Theme Studio. */
export default function ThemeEditor({ previewOrigin }: ThemeEditorProps) {
  return <ThemeStudio previewOrigin={previewOrigin} />;
}
