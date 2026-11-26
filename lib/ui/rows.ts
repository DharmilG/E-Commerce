/** Rows model: column labels are supplied by the route, not invented here. */

export const DEFAULT_ROWS = { columns: [] as string[] };

export interface RowsField {
  columns?: readonly string[];
}

export interface ResolvedRows {
  columns: string[];
}

export function resolveRows(flat: RowsField, options: RowsField = {}): ResolvedRows {
  const source = flat.columns !== undefined ? flat.columns : options.columns;
  return { columns: source ? source.slice() : DEFAULT_ROWS.columns.slice() };
}
