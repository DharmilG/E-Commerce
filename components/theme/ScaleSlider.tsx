"use client";

import { Input, Label, Slider } from "@/components/shadcn";
import type { ThemeFieldSpec } from "@/lib/config/model";

export interface ScaleSliderProps {
  field: ThemeFieldSpec;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

export default function ScaleSlider({ field, value, disabled = false, onChange }: ScaleSliderProps) {
  const min = field.min ?? 0;
  const max = field.max ?? 100;
  const numeric = value === "" ? min : Math.min(max, Math.max(min, Number(value) || min));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`theme-${field.key.replace(/\./g, "-")}`}>{field.label}</Label>
        <Input
          id={`theme-${field.key.replace(/\./g, "-")}`}
          type="number"
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="h-7 w-20 text-right"
        />
      </div>
      <Slider
        min={min}
        max={max}
        step={1}
        value={[numeric]}
        disabled={disabled}
        onValueChange={(values) => onChange(String(values[0]))}
        aria-label={field.label}
      />
      <div className="flex h-8 items-center gap-3" aria-hidden="true">
        <span className="h-6 w-12 rounded-md border border-border bg-muted" style={{ borderRadius: `${Math.min(12, numeric / 2)}px` }} />
        <span className="text-xs text-muted-foreground">{numeric}{field.key.includes("Ms") ? " ms" : " px"}</span>
      </div>
    </div>
  );
}
