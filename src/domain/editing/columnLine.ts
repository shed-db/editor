import type { Schema, TextRange } from '../schema/types';
import type { SchemaEdit } from './schemaEdit';
import { insertTableItem } from './textInsertion';

/** A comma, and then an empty line before the next comma or the end of the table. */
const WAITING_LINE = /^\s*,[^\S\n]*(--.*)?\n[^\S\n]*(?=,|\n\s*$)/;

/**
 * Makes room for a new column under the one that ends on this line, or in a table that has nothing in it yet. The commas are
 * put right, and what the column is called is left to the user. A line that is waiting there already is used. Undefined for any
 * other line.
 */
export function addColumnLine(sql: string, schema: Schema, line: TextRange): SchemaEdit | undefined {
    const isOnLine = (position: number) => position >= line.start && position <= line.end;
    for (const table of schema.tables) {
        if (table.range.start > line.end) return undefined;
        const { columns, constraints, indexes, unreadParts, bodyRange } = table;
        const isEmpty = columns.length + constraints.length + indexes.length + unreadParts.length === 0;
        if (isEmpty && isOnLine(bodyRange.start)) return insertTableItem(sql, table, '', 'atEnd');

        const column = columns.findLast(({ range }) => isOnLine(range.end) && range.start >= bodyRange.start && range.end <= bodyRange.end);
        if (!column) continue;
        const waiting = WAITING_LINE.exec(sql.slice(column.range.end, bodyRange.end));
        if (!waiting) return insertTableItem(sql, table, '', column.range);
        const position = column.range.end + waiting[0].length;
        return { edits: [], select: { start: position, end: position } };
    }
    return undefined;
}
