import { findRenamedTables } from '../comparison/renames';
import type { Schema } from '../schema/types';
import { arrangeTables, findFreePosition, ROW_GAP } from './autoLayout';
import { buildDiagram } from './diagramBuilder';
import { TABLE_WIDTH, tableHeight } from './tableSize';
import type { DiagramLayout, DiagramTable, Position } from './types';

/**
 * The layout for a schema that was just read. A table stays where it was, also when the user is typing a new name for it;
 * a new one gets a free place, and one that grew moves the tables under it down. A schema with no layout yet is arranged as a whole.
 */
export function keepLayout(layout: DiagramLayout, before: Schema | undefined, schema: Schema): DiagramLayout {
    const diagram = buildDiagram(schema);
    const kept: Record<string, Position> = {};
    for (const { id } of diagram.tables) if (layout[id]) kept[id] = layout[id];

    const gone = (before?.tables ?? []).filter((table) => !schema.tables.some((other) => other.name.key === table.name.key));
    const unplaced = schema.tables.filter((table) => !kept[table.name.key]);
    for (const { from, to } of findRenamedTables(gone, unplaced)) {
        if (layout[from.name.key]) kept[to.name.key] = layout[from.name.key];
    }

    if (Object.keys(kept).length === 0) return arrangeTables(diagram);
    for (const table of diagram.tables) {
        if (kept[table.id]) continue;
        const placed = diagram.tables.flatMap((other) => (kept[other.id] ? [{ table: other, position: kept[other.id] }] : []));
        kept[table.id] = findFreePosition(table, placed);
    }

    const heights = new Map(before && buildDiagram(before).tables.map((table) => [table.id, tableHeight(table)]));
    for (const table of diagram.tables) {
        if (tableHeight(table) > (heights.get(table.id) ?? Infinity)) makeRoomUnder(table, diagram.tables, kept);
    }
    return kept;
}

/** Moves the tables that a table now covers down, and the ones those would cover in turn. */
function makeRoomUnder(table: DiagramTable, tables: readonly DiagramTable[], positions: Record<string, Position>): void {
    const { x, y } = positions[table.id];
    const bottom = y + tableHeight(table);
    for (const other of tables) {
        const place = positions[other.id];
        const isCovered = other !== table && Math.abs(place.x - x) < TABLE_WIDTH && place.y > y && place.y < bottom;
        if (!isCovered) continue;
        positions[other.id] = { x: place.x, y: bottom + ROW_GAP };
        makeRoomUnder(other, tables, positions);
    }
}
