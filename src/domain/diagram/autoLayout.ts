import { frameAround, FRAME_PADDING, FRAME_TITLE_HEIGHT } from './groupFrame';
import { TABLE_WIDTH, tableHeight } from './tableSize';
import type { Box, Diagram, DiagramGroup, DiagramTable, Position, Size, TablePositions } from './types';

const COLUMN_GAP = 110;
export const ROW_GAP = 40;
/** A column of boxes taller than this goes on in a next one. */
const MAX_COLUMN_HEIGHT = 1100;

interface Item extends Size {
    id: string;
}

/** From the one that refers to the one that is referred to. */
interface Link {
    from: string;
    to: string;
}

export const sizeOf = (table: DiagramTable): Size => ({ width: TABLE_WIDTH, height: tableHeight(table) });

/**
 * Lays the tables out from left to right: a table stands to the right of the ones it refers to, close to their height. Tables
 * without relations come last. The tables of a group are laid out among themselves, and the group takes its place as a whole.
 */
export function arrangeTables({ tables, relations }: Diagram, groups: readonly DiagramGroup[]): TablePositions {
    const links = relations.map(({ from, to }): Link => ({ from: from.tableId, to: to.tableId }));
    const itemOf = (table: DiagramTable): Item => ({ id: table.id, ...sizeOf(table) });

    const units = [
        ...groups.map(({ id, tableIds }) => {
            const inside = tables.filter((table) => tableIds.includes(table.id)).map(itemOf);
            const positions = arrangeItems(inside, links);
            const frame = frameAround(inside.map((item) => ({ ...item, ...positions[item.id] })));
            return { item: { id: `group ${id}`, width: frame.width, height: frame.height }, positions };
        }),
        ...tables.filter(({ id }) => !groups.some(({ tableIds }) => tableIds.includes(id))).map((table) => ({ item: itemOf(table), positions: undefined })),
    ];
    const unitOf = (tableId: string) => units.find(({ positions }) => positions?.[tableId])?.item.id ?? tableId;
    const places = arrangeItems(
        units.map(({ item }) => item),
        links.map(({ from, to }) => ({ from: unitOf(from), to: unitOf(to) }))
    );

    return Object.fromEntries(
        units.flatMap(({ item, positions }): [string, Position][] => {
            const place = places[item.id];
            if (!positions) return [[item.id, place]];
            return Object.entries(positions).map(([id, { x, y }]) => [id, { x: place.x + FRAME_PADDING + x, y: place.y + FRAME_TITLE_HEIGHT + FRAME_PADDING + y }]);
        })
    );
}

function arrangeItems(items: readonly Item[], allLinks: readonly Link[]): Record<string, Position> {
    const ids = new Set(items.map(({ id }) => id));
    const links = allLinks.filter(({ from, to }) => from !== to && ids.has(from) && ids.has(to));
    const positions: Record<string, Position> = {};
    let x = 0;

    for (const layer of layersOf(items, links)) {
        const ordered = layer
            .map((item) => ({ item, y: averageTargetY(item, links, positions) }))
            .sort((a, b) => a.y - b.y)
            .map(({ item }) => item);
        let [y, columnWidth] = [0, 0];
        for (const { id, width, height } of ordered) {
            if (y > 0 && y + height > MAX_COLUMN_HEIGHT) {
                x += columnWidth + COLUMN_GAP;
                [y, columnWidth] = [0, 0];
            }
            positions[id] = { x, y };
            y += height + ROW_GAP;
            columnWidth = Math.max(columnWidth, width);
        }
        x += columnWidth + COLUMN_GAP;
    }
    return positions;
}

/** The items by how many steps of references they are away from one that refers to nothing. */
function layersOf(items: readonly Item[], links: readonly Link[]): Item[][] {
    const targets = new Map<string, string[]>(items.map(({ id }) => [id, []]));
    for (const { from, to } of links) targets.get(from)!.push(to);

    const depths = new Map<string, number>();
    const depthOf = (id: string, path: ReadonlySet<string>): number => {
        const known = depths.get(id);
        if (known !== undefined) return known;
        // A circle of references has no first item; it is cut where it closes.
        const above = targets.get(id)!.filter((target) => !path.has(target));
        const depth = Math.max(-1, ...above.map((target) => depthOf(target, new Set([...path, id])))) + 1;
        depths.set(id, depth);
        return depth;
    };

    const linked = new Set(links.flatMap(({ from, to }) => [from, to]));
    const layers: Item[][] = [];
    for (const item of items.filter(({ id }) => linked.has(id))) (layers[depthOf(item.id, new Set())] ??= []).push(item);
    const alone = items.filter(({ id }) => !linked.has(id));
    return [...layers.filter((layer) => layer !== undefined), ...(alone.length > 0 ? [alone] : [])];
}

function averageTargetY({ id }: Item, links: readonly Link[], positions: Readonly<Record<string, Position>>): number {
    const heights = links.filter(({ from }) => from === id).flatMap(({ to }) => positions[to]?.y ?? []);
    return heights.length === 0 ? 0 : heights.reduce((sum, y) => sum + y, 0) / heights.length;
}

/** The free place for one more box that is closest to having its middle at `center`. */
export function findFreePosition({ width, height }: Size, placed: readonly Box[], center: Position): Position {
    const wanted = { x: Math.round(center.x - width / 2), y: Math.round(center.y - height / 2) };
    // For every box that is there: where this one cannot start, because it would be on it or too close to it.
    const blocked = placed.map((box) => ({
        left: box.x - width - COLUMN_GAP,
        right: box.x + box.width + COLUMN_GAP,
        top: box.y - height - ROW_GAP,
        bottom: box.y + box.height + ROW_GAP,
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

/** The middle of the area that the boxes take up together. */
export function middleOf(boxes: readonly Box[]): Position {
    const [left, top] = [Math.min(...boxes.map(({ x }) => x)), Math.min(...boxes.map(({ y }) => y))];
    const [right, bottom] = [Math.max(...boxes.map(({ x, width }) => x + width)), Math.max(...boxes.map(({ y, height }) => y + height))];
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
}
