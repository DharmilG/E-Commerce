import type { ReactNode } from "react";
import { resolveRows, type RowsField } from "@/lib/ui/rows";

export interface RowItem {
  id: string;
  cells: readonly ReactNode[];
  href?: string;
  actions?: ReactNode;
}

export interface RowsProps extends RowsField {
  items: readonly RowItem[];
  caption: string;
  options?: RowsField;
}

/** Dumb table: the route supplies labels, cells and links. */
export default function Rows({ items, caption, columns, options }: RowsProps) {
  const resolved = resolveRows({ columns }, options);
  return (
    <table className="sf-rows w-full border-collapse" data-count={items.length}>
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {resolved.columns.map((column) => (
            <th className="sf-rows__head" scope="col" key={column}>{column}</th>
          ))}
          <th className="sf-rows__head" scope="col">Actions</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr className="sf-rows__row" data-row-id={item.id} key={item.id}>
            {item.cells.map((cell, index) => (
              <td className="sf-rows__cell" key={index}>
                {item.href && index === 0 ? <a className="sf-rows__link" href={item.href}>{cell}</a> : cell}
              </td>
            ))}
            <td className="sf-rows__cell sf-rows__actions">{item.actions}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
