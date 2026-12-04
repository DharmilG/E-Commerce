"use client";

import { Badge, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "@/components/shadcn";
import type { ThemeFieldSpec } from "@/lib/config/model";
import { controlFor, swatchValue } from "@/lib/theme/studio";
import ContrastBadge from "./ContrastBadge";
import ScaleSlider from "./ScaleSlider";

export interface TokenRowProps {
  field: ThemeFieldSpec;
  value: string;
  baseValue: string;
  backgroundValue?: string;
  disabled?: boolean;
  error?: string;
  changed: boolean;
  onChange: (value: string) => void;
}

function defaultValue(field: ThemeFieldSpec, baseValue: string): string {
  if (baseValue.length > 0) return baseValue;
  if (field.kind === "toggle") return "false";
  if (field.kind === "number") return String(field.min ?? 0);
  if (field.kind === "select") return field.options?.[0] ?? "";
  if (field.kind === "color" || field.kind === "css-color") return "#000000";
  return "";
}

export default function TokenRow({
  field, value, baseValue, backgroundValue, disabled = false, error, changed, onChange,
}: TokenRowProps) {
  const control = controlFor(field);
  const inherited = value === "";
  const id = `theme-${field.key.replace(/\./g, "-")}`;

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3" data-token={field.key} data-changed={String(changed)} data-inherited={String(inherited)}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{field.label}</Label>
        <div className="flex items-center gap-1.5">
          {changed ? <Badge variant="secondary">Changed</Badge> : null}
          <span className="text-[10px] text-muted-foreground">{field.key}</span>
        </div>
      </div>

      {control === "swatch" ? (
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={`${field.label} colour picker`}
            value={swatchValue(inherited ? baseValue : value)}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
            className="size-9 shrink-0 cursor-pointer rounded-md border border-input bg-card p-1"
          />
          <Input id={id} value={value} placeholder={inherited ? "Inherit" : "#rrggbb"} disabled={disabled} onChange={(event) => onChange(event.target.value)} className="font-mono text-xs" />
        </div>
      ) : null}

      {control === "slider" ? <ScaleSlider field={field} value={value} disabled={disabled} onChange={onChange} /> : null}

      {control === "select" ? (
        <Select value={inherited ? undefined : value} disabled={disabled} onValueChange={onChange}>
          <SelectTrigger id={id}><SelectValue placeholder="Inherit" /></SelectTrigger>
          <SelectContent>
            {(field.options ?? []).map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : null}

      {control === "switch" ? (
        <div className="flex items-center gap-2">
          <Switch id={id} checked={value === "true"} disabled={disabled} onCheckedChange={(checked) => onChange(String(checked))} />
          <span className="text-xs text-muted-foreground">{value === "true" ? "On" : value === "false" ? "Off" : "Inherit"}</span>
        </div>
      ) : null}

      {control === "textarea" ? (
        <textarea
          id={id}
          value={value}
          rows={3}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="flex w-full rounded-md border border-input bg-card px-3 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-muted"
        />
      ) : null}

      {control === "text" ? (
        <Input id={id} value={value} placeholder="Inherit" disabled={disabled} onChange={(event) => onChange(event.target.value)} />
      ) : null}

      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <Switch
            checked={inherited}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(checked ? "" : defaultValue(field, baseValue))}
            aria-label={`Inherit ${field.label}`}
          />
          <span className="text-[11px] text-muted-foreground">Inherit</span>
        </div>
        {backgroundValue !== undefined ? <ContrastBadge foreground={inherited ? baseValue : value} background={backgroundValue} /> : null}
      </div>
      {error !== undefined ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
    </div>
  );
}
