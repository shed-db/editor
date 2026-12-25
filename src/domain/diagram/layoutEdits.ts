import { sizeOf } from './autoLayout';
import { frameAround } from './groupFrame';
import { GROUP_COLORS, type Box, type Diagram, type DiagramGroup, type DiagramLayout, type DiagramNote, type Position, type TablePositions } from './types';

/** What the user does to the diagram that is no change to the SQL. Each gives the layout as it is afterwards. */
export type LayoutEdit = (layout: DiagramLayout) => DiagramLayout;

export const NOTE_WIDTH = 220;

/** Moves tables. The frame a table is dropped in says which group it is in, and one that leaves its frame leaves the group. */
export const moveTables =
    (positions: TablePositions, diagram: Diagram): LayoutEdit =>
    (layout) => {
        const tables = { ...layout.tables, ...positions };
        const boxOf = (id: string): Box[] => diagram.tables.filter((table) => table.id === id).map((table) => ({ ...tables[id], ...sizeOf(table) }));
        const moved = new Set(Object.keys(positions));
        const frames = layout.groups.map((group) => ({ group, others: group.tableIds.filter((id) => !moved.has(id)).flatMap(boxOf) })).filter(({ others }) => others.length > 0);

        const groupIdOf = (id: string): string | undefined => {
            const [box] = boxOf(id);
            const isIn = frames.find(({ others }) => box && holdsMiddleOf(frameAround(others), box))?.group.id;
            const own = layout.groups.find(({ tableIds }) => tableIds.includes(id));
            // A group that moves as a whole stays together.
            return isIn ?? (own && !frames.some(({ group }) => group === own) ? own.id : undefined);
        };
        const newGroups = new Map([...moved].map((id) => [id, groupIdOf(id)]));
        const groups = layout.groups.map((group) => ({
            ...group,
            tableIds: [...group.tableIds.filter((id) => !moved.has(id) || newGroups.get(id) === group.id), ...[...moved].filter((id) => newGroups.get(id) === group.id && !group.tableIds.includes(id))],
        }));
        return { ...layout, tables, groups: withTables(groups) };
    };

function holdsMiddleOf(frame: Box, box: Box): boolean {
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    return x > frame.x && x < frame.x + frame.width && y > frame.y && y < frame.y + frame.height;
}

const withTables = (groups: readonly DiagramGroup[]) => groups.filter(({ tableIds }) => tableIds.length > 0);

/** Makes a group of these tables, which leave the ones they were in. */
export const addGroup =
    (tableIds: readonly string[]): LayoutEdit =>
    (layout) => {
        const others = withTables(layout.groups.map((group) => ({ ...group, tableIds: group.tableIds.filter((id) => !tableIds.includes(id)) })));
        const color = GROUP_COLORS.find((candidate) => !others.some((group) => group.color === candidate)) ?? GROUP_COLORS[others.length % GROUP_COLORS.length];
        return { ...layout, groups: [...others, { id: freeId(layout.groups), title: 'New group', color, tableIds }] };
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

const freeId = (items: readonly { id: string }[]): string => String(Math.max(0, ...items.map(({ id }) => Number(id))) + 1);
