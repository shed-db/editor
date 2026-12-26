import type { Edge } from '@xyflow/react';
import { sizeOf } from '../../domain/diagram/autoLayout';
import { frameAround } from '../../domain/diagram/groupFrame';
import { groupToJoin } from '../../domain/diagram/layoutEdits';
import type { Diagram, DiagramLayout, Position, TablePositions } from '../../domain/diagram/types';
import { GroupNode, type GroupNodeType } from './GroupNode';
import { NoteNode, type NoteNodeType } from './NoteNode';
import { RelationLine, type RelationLineType } from './RelationLine';
import { foreignKeyEnd, referencedEnd, TableNode, type TableNodeType } from './TableNode';

/** The diagram as React Flow wants it: nodes and edges. */
export type DiagramNode = TableNodeType | GroupNodeType | NoteNodeType;

export const NODE_TYPES = { table: TableNode, tableGroup: GroupNode, note: NoteNode };
export const EDGE_TYPES = { relation: RelationLine };

/** What React Flow measured of a node, and that it is selected, is kept, so it is not drawn from nothing at every change. */
export function toNodes(diagram: Diagram, layout: DiagramLayout, activeTableId: string | undefined, previous: readonly DiagramNode[]): DiagramNode[] {
    const known = <Kind extends DiagramNode['type']>(id: string, type: Kind) => previous.find((node): node is Extract<DiagramNode, { type: Kind }> => node.id === id && node.type === type);
    return [
        ...layout.groups.flatMap((group): GroupNodeType[] => {
            const id = `group ${group.id}`;
            const frame = frameOf(group.tableIds, diagram, layout.tables);
            return frame ? [{ ...known(id, 'tableGroup'), id, type: 'tableGroup', data: { group, isTarget: false }, selectable: false, zIndex: -1, ...frame }] : [];
        }),
        ...diagram.tables.map(
            (table): TableNodeType => ({
                ...known(table.id, 'table'),
                id: table.id,
                type: 'table',
                position: layout.tables[table.id] ?? { x: 0, y: 0 },
                data: { table, isActive: table.id === activeTableId, groupColor: layout.groups.find(({ tableIds }) => tableIds.includes(table.id))?.color },
            })
        ),
        ...layout.notes.map((note): NoteNodeType => ({ ...known(`note ${note.id}`, 'note'), id: `note ${note.id}`, type: 'note', selectable: false, position: note.position, data: { note } })),
    ];
}

function frameOf(tableIds: readonly string[], { tables }: Diagram, positions: TablePositions): Pick<GroupNodeType, 'position' | 'style'> | undefined {
    const boxes = tables.filter(({ id }) => tableIds.includes(id) && positions[id]).map((table) => ({ ...positions[table.id], ...sizeOf(table) }));
    if (boxes.length === 0) return undefined;
    const { x, y, width, height } = frameAround(boxes);
    // The frame lets the mouse through to the diagram; its title takes it.
    return { position: { x, y }, style: { width, height, pointerEvents: 'none' } };
}

/**
 * The nodes while some of them are being dragged: the tables of a group go along with it, a frame follows its tables, and one that would take
 * in a table if it was dropped now shows it. `all` is what is dragged together.
 */
export function whileDragging(nodes: readonly DiagramNode[], dragged: DiagramNode, all: readonly DiagramNode[], diagram: Diagram, layout: DiagramLayout): DiagramNode[] {
    if (dragged.type === 'tableGroup') {
        const positions = positionsWithGroup(dragged, diagram, layout);
        return nodes.map((node) => (node.type === 'table' && positions[node.id] ? { ...node, position: positions[node.id] } : node));
    }
    const positions = Object.fromEntries(nodes.flatMap((node) => (node.type === 'table' ? [[node.id, node.position]] : [])));
    const targets = all.flatMap(({ id, type }) => (type === 'table' ? (groupToJoin(id, { ...layout, tables: positions }, diagram)?.id ?? []) : []));
    return nodes.map((node) =>
        node.type === 'tableGroup' ? { ...node, ...frameOf(node.data.group.tableIds, diagram, positions), data: { ...node.data, isTarget: targets.includes(node.data.group.id) } } : node
    );
}

/** Where the tables of a group are when its frame is where it was dragged to. */
export function positionsWithGroup({ position, data: { group } }: GroupNodeType, diagram: Diagram, layout: DiagramLayout): Record<string, Position> {
    const from = frameOf(group.tableIds, diagram, layout.tables)?.position ?? position;
    const [right, down] = [position.x - from.x, position.y - from.y];
    return Object.fromEntries(group.tableIds.map((id) => [id, { x: layout.tables[id].x + right, y: layout.tables[id].y + down }]));
}

/** React Flow draws from the column that is referred to (its source) to the foreign key (its target). */
export function toEdges(diagram: Diagram, activeTableId: string | undefined): (RelationLineType & Edge)[] {
    return diagram.relations.map((relation) => ({
        id: relation.id,
        type: 'relation',
        source: relation.to.tableId,
        sourceHandle: referencedEnd(relation.to.columnKey),
        target: relation.from.tableId,
        targetHandle: foreignKeyEnd(relation.from.columnKey),
        data: { relation, isActive: activeTableId === relation.from.tableId || activeTableId === relation.to.tableId },
    }));
}
