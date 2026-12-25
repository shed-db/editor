import { findRenamedTables } from '../comparison/renames';
import type { Schema } from '../schema/types';
import { arrangeTables, findFreePosition, middleOf, ROW_GAP, sizeOf } from './autoLayout';
import { buildDiagram } from './diagramBuilder';
import { frameAround } from './groupFrame';
import { TABLE_WIDTH, tableHeight } from './tableSize';
import type { Box, Diagram, DiagramGroup, DiagramLayout, DiagramTable, Position, TablePositions } from './types';

/**
 * The layout for a schema that was just read. A table stays where it was, also when the user is typing a new name for it;
 * a new one gets the free place closest to `viewCenter`, the middle of what the user sees, and one that grew moves the tables
 * under it down. A schema with no layout yet is arranged as a whole.
 */
export function keepLayout(layout: DiagramLayout, before: Schema | undefined, schema: Schema, viewCenter?: Position): DiagramLayout {
    const diagram = buildDiagram(schema);
    const gone = (before?.tables ?? []).filter((table) => !schema.tables.some((other) => other.name.key === table.name.key));
    const unplaced = schema.tables.filter((table) => !layout.tables[table.name.key]);
    const newIds = new Map(findRenamedTables(gone, unplaced).map(({ from, to }) => [from.name.key, to.name.key]));

    const isDrawn = (id: string) => diagram.tables.some((table) => table.id === id);
    const groups = layout.groups
        .map((group) => ({ ...group, tableIds: group.tableIds.map((id) => newIds.get(id) ?? id).filter(isDrawn) }))
        .filter(({ tableIds }) => tableIds.length > 0);
    const kept = Object.fromEntries(Object.entries(layout.tables).map(([id, position]) => [newIds.get(id) ?? id, position] as const).filter(([id]) => isDrawn(id)));

    if (Object.keys(kept).length === 0) return { ...layout, groups, tables: arrangeAround(viewCenter, diagram, groups) };
    for (const table of diagram.tables) {
        if (kept[table.id]) continue;
        const placed = placedBoxes(diagram, kept, groups);
        kept[table.id] = findFreePosition(sizeOf(table), placed, viewCenter ?? middleOf(placed));
    }

    const heights = new Map(before && buildDiagram(before).tables.map((table) => [table.id, tableHeight(table)]));
    for (const table of diagram.tables) {
        if (tableHeight(table) > (heights.get(table.id) ?? Infinity)) makeRoomUnder(table, diagram.tables, kept);
    }
    return { ...layout, groups, tables: kept };
}

/** The tables that have a place, and the frames of the groups they are in. */
function placedBoxes({ tables }: Diagram, positions: TablePositions, groups: readonly DiagramGroup[]): Box[] {
    const boxesOf = (some: readonly DiagramTable[]) => some.flatMap((table) => (positions[table.id] ? [{ ...positions[table.id], ...sizeOf(table) }] : []));
    const frames = groups.map(({ tableIds }) => boxesOf(tables.filter(({ id }) => tableIds.includes(id)))).filter((boxes) => boxes.length > 0);
    return [...boxesOf(tables), ...frames.map(frameAround)];
}

function arrangeAround(center: Position | undefined, diagram: Diagram, groups: readonly DiagramGroup[]): TablePositions {
    const positions = arrangeTables(diagram, groups);
    if (!center || diagram.tables.length === 0) return positions;
    const middle = middleOf(placedBoxes(diagram, positions, []));
    const [right, down] = [Math.round(center.x - middle.x), Math.round(center.y - middle.y)];
    return Object.fromEntries(Object.entries(positions).map(([id, { x, y }]) => [id, { x: x + right, y: y + down }]));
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
