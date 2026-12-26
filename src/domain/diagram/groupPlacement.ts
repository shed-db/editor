import { arrangeTables, findFreePosition, middleOf, sizeOf } from './autoLayout';
import { frameAround } from './groupFrame';
import type { Box, Diagram, DiagramGroup, DiagramLayout, DiagramTable, Position, TablePositions } from './types';

/** The tables that have a place. */
export const boxesOf = (tables: readonly DiagramTable[], positions: TablePositions): Box[] =>
    tables.flatMap((table) => (positions[table.id] ? [{ ...positions[table.id], ...sizeOf(table) }] : []));

/** The tables that have a place, and the frames of the groups they are in. */
export function placedBoxes({ tables }: Diagram, positions: TablePositions, groups: readonly DiagramGroup[]): Box[] {
    const frames = groups.map(({ tableIds }) => boxesOf(tablesIn(tables, tableIds), positions)).filter((boxes) => boxes.length > 0);
    return [...boxesOf(tables, positions), ...frames.map(frameAround)];
}

/**
 * The places when these tables have just become a group. They stay where they are, unless something that is not in the group would stand in
 * its frame: then they go next to each other, as close to where they were as there is room. A table that has left the group goes out of its frame.
 */
export function placesOfNewGroup(tableIds: readonly string[], left: readonly string[], layout: DiagramLayout, diagram: Diagram): TablePositions {
    const members = tablesIn(diagram.tables, tableIds);
    const others = { ...diagram, tables: diagram.tables.filter(({ id }) => !tableIds.includes(id) && !left.includes(id)) };
    const otherGroups = layout.groups.filter((group) => !group.tableIds.some((id) => tableIds.includes(id)));
    const around = placedBoxes(others, layout.tables, otherGroups);

    const isInTheWay = around.some((box) => overlaps(box, frameAround(boxesOf(members, layout.tables))));
    const positions: Record<string, Position> = { ...layout.tables, ...(isInTheWay && nextToEachOther(members, layout.tables, diagram, around)) };

    const frame = frameAround(boxesOf(members, positions));
    for (const table of tablesIn(diagram.tables, left)) {
        const [box] = boxesOf([table], positions);
        if (!box || !overlaps(box, frame)) continue;
        positions[table.id] = findFreePosition(box, [...around, frame], middleOf([box]));
        around.push({ ...box, ...positions[table.id] });
    }
    return positions;
}

function nextToEachOther(members: readonly DiagramTable[], positions: TablePositions, { relations }: Diagram, around: readonly Box[]): TablePositions {
    const arranged = arrangeTables({ tables: [...members], relations }, []);
    const frame = frameAround(boxesOf(members, arranged));
    const place = findFreePosition(frame, around, middleOf(boxesOf(members, positions)));
    return Object.fromEntries(Object.entries(arranged).map(([id, { x, y }]) => [id, { x: x + place.x - frame.x, y: y + place.y - frame.y }]));
}

const tablesIn = (tables: readonly DiagramTable[], ids: readonly string[]) => tables.filter(({ id }) => ids.includes(id));

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
