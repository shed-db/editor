import { TABLE_WIDTH, tableHeight } from './tableSize';
import type { Diagram, DiagramLayout, DiagramTable, Position } from './types';

const COLUMN_GAP = 110;
export const ROW_GAP = 40;
/** A column of tables taller than this goes on in a next one. */
const MAX_COLUMN_HEIGHT = 1100;

/**
 * Lays the tables out from left to right: a table stands to the right of the ones it refers to, close to their height.
 * Tables without relations come last.
 */
export function arrangeTables(diagram: Diagram): DiagramLayout {
    const layout: Record<string, Position> = {};
    let x = 0;

    for (const layer of layersOf(diagram)) {
        const ordered = layer
            .map((table) => ({ table, y: averageParentY(table, diagram, layout) }))
            .sort((a, b) => a.y - b.y)
            .map(({ table }) => table);
        let y = 0;
        for (const table of ordered) {
            const height = tableHeight(table);
            if (y > 0 && y + height > MAX_COLUMN_HEIGHT) {
                x += TABLE_WIDTH + COLUMN_GAP;
                y = 0;
            }
            layout[table.id] = { x, y };
            y += height + ROW_GAP;
        }
        x += TABLE_WIDTH + COLUMN_GAP;
    }
    return layout;
}

/** The tables by how many steps of references they are away from one that refers to nothing. */
function layersOf({ tables, relations }: Diagram): DiagramTable[][] {
    const parents = new Map<string, string[]>(tables.map((table) => [table.id, []]));
    for (const { from, to } of relations) if (from.tableId !== to.tableId) parents.get(from.tableId)!.push(to.tableId);

    const depths = new Map<string, number>();
    const depthOf = (id: string, path: ReadonlySet<string>): number => {
        const known = depths.get(id);
        if (known !== undefined) return known;
        // A circle of references has no first table; it is cut where it closes.
        const above = parents.get(id)!.filter((parent) => !path.has(parent));
        const depth = Math.max(-1, ...above.map((parent) => depthOf(parent, new Set([...path, id])))) + 1;
        depths.set(id, depth);
        return depth;
    };

    const related = new Set(relations.flatMap(({ from, to }) => [from.tableId, to.tableId]));
    const layers: DiagramTable[][] = [];
    for (const table of tables.filter((candidate) => related.has(candidate.id))) (layers[depthOf(table.id, new Set())] ??= []).push(table);
    const alone = tables.filter((table) => !related.has(table.id));
    return [...layers.filter((layer) => layer !== undefined), ...(alone.length > 0 ? [alone] : [])];
}

function averageParentY(table: DiagramTable, diagram: Diagram, layout: DiagramLayout): number {
    const heights = diagram.relations.filter((relation) => relation.from.tableId === table.id).flatMap(({ to }) => layout[to.tableId]?.y ?? []);
    return heights.length === 0 ? 0 : heights.reduce((sum, y) => sum + y, 0) / heights.length;
}

/** A free place for one more table, under or next to the ones that are there. */
export function findFreePosition(table: DiagramTable, placed: readonly { table: DiagramTable; position: Position }[]): Position {
    if (placed.length === 0) return { x: 0, y: 0 };
    const left = Math.min(...placed.map(({ position }) => position.x));
    const top = Math.min(...placed.map(({ position }) => position.y));
    const height = tableHeight(table);

    for (let x = left; ; x += TABLE_WIDTH + COLUMN_GAP) {
        const inTheWay = placed.filter(({ position }) => position.x < x + TABLE_WIDTH + ROW_GAP && position.x + TABLE_WIDTH + ROW_GAP > x);
        const y = Math.max(top, ...inTheWay.map((other) => other.position.y + tableHeight(other.table) + ROW_GAP));
        if (inTheWay.length === 0 || y + height <= top + MAX_COLUMN_HEIGHT) return { x, y };
    }
}
