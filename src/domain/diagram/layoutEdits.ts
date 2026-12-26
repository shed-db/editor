import { arrangeTables } from './autoLayout';
import { frameAround } from './groupFrame';
import { boxesOf, placesOfNewGroup } from './groupPlacement';
import { GROUP_COLORS, type Box, type Diagram, type DiagramGroup, type DiagramLayout, type DiagramNote, type Position, type TablePositions } from './types';

/** What the user does to the diagram that is no change to the SQL. Each gives the layout as it is afterwards. */
export type LayoutEdit = (layout: DiagramLayout) => DiagramLayout;

export const NOTE_WIDTH = 220;

/**
 * Moves tables. One that is in a group stays in it wherever it goes, and the frame follows. One that is in no group joins the group whose
 * frame it is dropped in.
 */
export const moveTables =
    (positions: TablePositions, diagram: Diagram): LayoutEdit =>
    (layout) => {
        const moved = { ...layout, tables: { ...layout.tables, ...positions } };
        const joining = Object.keys(positions).map((id) => ({ id, group: groupToJoin(id, moved, diagram) }));
        return { ...moved, groups: layout.groups.map((group) => ({ ...group, tableIds: [...group.tableIds, ...joining.flatMap(({ id, group: joined }) => (joined === group ? [id] : []))] })) };
    };

/** The group that a table joins when it is dropped where it is now. None for a table that is in a group already. */
export function groupToJoin(tableId: string, { groups, tables }: DiagramLayout, diagram: Diagram): DiagramGroup | undefined {
    if (groups.some(({ tableIds }) => tableIds.includes(tableId))) return undefined;
    const boxes = (ids: readonly string[]) => boxesOf(diagram.tables.filter(({ id }) => ids.includes(id)), tables);
    const [box] = boxes([tableId]);
    return groups.find(({ tableIds }) => box && holdsMiddleOf(frameAround(boxes(tableIds)), box));
}

function holdsMiddleOf(frame: Box, box: Box): boolean {
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    return x > frame.x && x < frame.x + frame.width && y > frame.y && y < frame.y + frame.height;
}

/** Forgets where the tables stand and arranges them again. */
export const arrange =
    (diagram: Diagram): LayoutEdit =>
    (layout) => ({ ...layout, tables: arrangeTables(diagram, layout.groups) });

/** Makes a group of these tables, which leave the ones they were in. It has no title yet. */
export const addGroup =
    (tableIds: readonly string[], diagram: Diagram): LayoutEdit =>
    (layout) => {
        const others = withoutTables(layout.groups, tableIds);
        const color = GROUP_COLORS.find((candidate) => !others.some((group) => group.color === candidate)) ?? GROUP_COLORS[others.length % GROUP_COLORS.length];
        const groups = [...others, { id: freeId(layout.groups), title: '', color, tableIds }];
        return { ...layout, groups, tables: placesOfNewGroup(tableIds, [], { ...layout, groups }, diagram) };
    };

/** Says which tables are in a group. Those that were in another one leave it. */
export const setTablesOfGroup =
    (id: string, tableIds: readonly string[], diagram: Diagram): LayoutEdit =>
    (layout) => {
        const group = layout.groups.find((candidate) => candidate.id === id);
        if (!group) return layout;
        const left = group.tableIds.filter((tableId) => !tableIds.includes(tableId));
        const groups = layout.groups.flatMap((candidate) => (candidate === group ? [{ ...group, tableIds }] : withoutTables([candidate], tableIds)));
        return { ...layout, groups, tables: placesOfNewGroup(tableIds, left, { ...layout, groups }, diagram) };
    };

export const changeGroup =
    (id: string, change: Partial<Pick<DiagramGroup, 'title' | 'color'>>): LayoutEdit =>
    (layout) => ({ ...layout, groups: layout.groups.map((group) => (group.id === id ? { ...group, ...change } : group)) });

/** The tables stay where they are. */
export const removeGroup =
    (id: string): LayoutEdit =>
    (layout) => ({ ...layout, groups: layout.groups.filter((group) => group.id !== id) });

export const addNote =
    (center: Position): LayoutEdit =>
    (layout) => ({ ...layout, notes: [...layout.notes, { id: freeId(layout.notes), text: '', position: { x: Math.round(center.x - NOTE_WIDTH / 2), y: Math.round(center.y) } }] });

export const changeNote =
    (id: string, change: Partial<Pick<DiagramNote, 'text' | 'position'>>): LayoutEdit =>
    (layout) => ({ ...layout, notes: layout.notes.map((note) => (note.id === id ? { ...note, ...change } : note)) });

export const removeNote =
    (id: string): LayoutEdit =>
    (layout) => ({ ...layout, notes: layout.notes.filter((note) => note.id !== id) });

/** The groups when these tables have left them. One that has no tables any more is gone. */
const withoutTables = (groups: readonly DiagramGroup[], tableIds: readonly string[]): DiagramGroup[] =>
    groups.map((group) => ({ ...group, tableIds: group.tableIds.filter((id) => !tableIds.includes(id)) })).filter((group) => group.tableIds.length > 0);

const freeId = (items: readonly { id: string }[]): string => String(Math.max(0, ...items.map(({ id }) => Number(id))) + 1);
