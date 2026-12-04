import { Badge } from "@/components/shadcn";
import { contrastLabel, contrastRatio } from "@/lib/theme/studio";

export interface ContrastBadgeProps {
  foreground: string | undefined;
  background: string | undefined;
}

export default function ContrastBadge({ foreground, background }: ContrastBadgeProps) {
  const ratio = contrastRatio(foreground, background);
  const label = contrastLabel(ratio);
  if (label === null) return null;
  return (
    <Badge variant={label.pass ? "secondary" : "destructive"} title={label.pass ? "Meets WCAG AA (4.5:1)" : "Below WCAG AA (4.5:1)"}>
      Contrast {label.text}
    </Badge>
  );
}
