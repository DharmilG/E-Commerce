/** Pure presentation model for CMS sections, including preview links. */

import type { Entity } from "@/lib/storefront/schemas";

export interface SectionRow {
  id: string;
  title: string;
  subtitle: string;
  status: string;
  order: number;
  previewUrl: string;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function resolveSectionRows(sections: readonly Entity[], previewBaseUrl: string): SectionRow[] {
  return sections.map((section, index) => {
    const id = text(section.id !== undefined ? section.id : section.key);
    const title = text(section.name !== undefined ? section.name : section.title !== undefined ? section.title : section.key);
    const active = section.isActive === true || section.published === true;
    const status = active ? "published" : text(section.status);
    const order = typeof section.sortOrder === "number"
      ? section.sortOrder
      : typeof section.order === "number" ? section.order : index;
    const preview = text(section.previewUrl !== undefined ? section.previewUrl : section.href);
    const previewUrl = preview.length > 0
      ? preview
      : `${previewBaseUrl.replace(/\/+$/, "")}/?section=${encodeURIComponent(id)}`;
    return {
      id,
      title: title.length > 0 ? title : id,
      subtitle: text(section.pageKey !== undefined ? section.pageKey : section.type),
      status: status.length > 0 ? status : "draft",
      order,
      previewUrl,
    };
  });
}
