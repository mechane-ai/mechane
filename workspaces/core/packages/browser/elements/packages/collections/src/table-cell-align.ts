import { createContext, useContext } from 'react';

export type TableCellAlign = 'start' | 'end';

export const TableCellAlignContext = createContext<TableCellAlign>('start');

export function useTableCellAlign(): TableCellAlign {
  return useContext(TableCellAlignContext);
}

const END_ALIGNED_ROLES: ReadonlySet<string> = new Set(['number', 'timestamp']);

export function tableCellAlign(role: string): TableCellAlign {
  return END_ALIGNED_ROLES.has(role) ? 'end' : 'start';
}
