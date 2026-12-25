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

export interface PlacedTable {
    table: DiagramTable;
    position: Position;
}

/** The free place for one more table that is closest to having its middle at `center`. */
export function findFreePosition(table: DiagramTable, placed: readonly PlacedTable[], center: Position): Position {
    const height = tableHeight(table);
    const wanted = { x: Math.round(center.x - TABLE_WIDTH / 2), y: Math.round(center.y - height / 2) };
    // For every table that is there: where this one cannot start, because it would be on it or too close to it.
    const blocked = placed.map(({ table: other, position: { x, y } }) => ({
        left: x - TABLE_WIDTH - COLUMN_GAP,
        right: x + TABLE_WIDTH + COLUMN_GAP,
        top: y - height - ROW_GAP,
        bottom: y + tableHeight(other) + ROW_GAP,
    }));
    const isFree = (x: number, y: number) => !blocked.some((area) => x > area.left && x < area.right && y > area.top && y < area.bottom);

    // When the wanted place is taken, the closest free one is on the edge of a blocked area.
    const xs = closestFirst([wanted.x, ...blocked.flatMap(({ left, right }) => [left, right])], wanted.x);
    const ys = closestFirst([wanted.y, ...blocked.flatMap(({ top, bottom }) => [top, bottom])], wanted.y);
    let closest: Position = wanted;
    let shortest = Infinity;
    for (const x of xs) {
        if (Math.abs(x - wanted.x) >= shortest) break;
        for (const y of ys) {
            const distance = Math.hypot(x - wanted.x, y - wanted.y);
            if (distance >= shortest) break;
            if (isFree(x, y)) [closest, shortest] = [{ x, y }, distance];
        }
    }
    return closest;
}

const closestFirst = (values: number[], target: number): number[] => [...new Set(values)].sort((a, b) => Math.abs(a - target) - Math.abs(b - target));

/** The middle of the area that the tables take up together. */
export function middleOf(placed: readonly PlacedTable[]): Position {
    const lefts = placed.map(({ position }) => position.x);
    const tops = placed.map(({ position }) => position.y);
    const bottoms = placed.map(({ table, position }) => position.y + tableHeight(table));
    return { x: (Math.min(...lefts) + Math.max(...lefts) + TABLE_WIDTH) / 2, y: (Math.min(...tops) + Math.max(...bottoms)) / 2 };
}
