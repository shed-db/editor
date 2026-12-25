import type { DiagramTable } from './types';

/** The size a table is drawn at. The table component uses the same numbers, so a layout can be made before anything is drawn. */
export const TABLE_WIDTH = 260;
export const TABLE_HEADER_HEIGHT = 38;
export const TABLE_ROW_HEIGHT = 28;
/** The row under the columns where one is added. */
export const TABLE_FOOTER_HEIGHT = 28;

export const tableHeight = (table: DiagramTable): number => TABLE_HEADER_HEIGHT + table.columns.length * TABLE_ROW_HEIGHT + TABLE_FOOTER_HEIGHT;
