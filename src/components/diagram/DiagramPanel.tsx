import { Background, Controls, Panel, ReactFlow, ReactFlowProvider, useNodesState, type Connection, type Edge } from '@xyflow/react';
import { LayoutGrid, Plus } from 'lucide-react';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react';
import { buildDiagram } from '../../domain/diagram/diagramBuilder';
import type { Diagram, DiagramLayout, Position } from '../../domain/diagram/types';
import type { NewForeignKey } from '../../domain/editing/diagramEdits';
import type { Schema } from '../../domain/schema/types';
import { Button } from '../ui/Button';
import { DiagramActionsContext, type DiagramActions } from './DiagramActions';
import { OtherObjects } from './OtherObjects';
import { RelationLine, type RelationLineType } from './RelationLine';
import { columnOfEnd, foreignKeyEnd, referencedEnd, TableNode, type TableNodeType } from './TableNode';
import { useDiagramView } from './useDiagramView';

const NODE_TYPES = { table: TableNode };
const EDGE_TYPES = { relation: RelationLine };

export interface DiagramPanelHandle {
    /** The point of the diagram in the middle of the screen. */
    getViewCenter(): Position | undefined;
}

interface DiagramPanelProps extends DiagramActions {
    ref?: Ref<DiagramPanelHandle>;
    schema: Schema;
    layout: DiagramLayout;
    /** The table the cursor is in, in the SQL. */
    activeTableId?: string;
    onMove(positions: DiagramLayout): void;
    onArrange(): void;
    onAddTable(): void;
    onAddForeignKey(foreignKey: NewForeignKey): void;
}

/** The diagram of the schema. It shows what the SQL says; everything done on it, other than moving tables, is a change to the SQL. */
export function DiagramPanel({ ref, schema, layout, activeTableId, reveal, addColumn, onMove, onArrange, onAddTable, onAddForeignKey }: DiagramPanelProps) {
    const diagram = useMemo(() => buildDiagram(schema), [schema]);
    const edges = useMemo(() => toEdges(diagram, activeTableId), [diagram, activeTableId]);
    const [nodes, setNodes, onNodesChange] = useNodesState<TableNodeType>(toNodes(diagram, layout, activeTableId, []));
    useEffect(() => setNodes((previous) => toNodes(diagram, layout, activeTableId, previous)), [diagram, layout, activeTableId, setNodes]);

    const view = useDiagramView();
    useImperativeHandle(ref, () => ({ getViewCenter: view.getCenter }), [view.getCenter]);

    /** The diagram as it was when a table was asked for, until that table is there. */
    const diagramBeforeAdd = useRef<Diagram>(undefined);
    const askForTable = () => {
        diagramBeforeAdd.current = diagram;
        onAddTable();
    };
    useEffect(() => {
        const before = diagramBeforeAdd.current;
        if (!before || before === diagram) return;
        diagramBeforeAdd.current = undefined;
        const added = diagram.tables.find(({ id }) => !before.tables.some((table) => table.id === id));
        if (added) view.show(added, layout[added.id]);
    }, [diagram, layout, view.show]);

    const actions = useMemo(() => ({ reveal, addColumn }), [reveal, addColumn]);
    const connect = (connection: Connection) => onAddForeignKey(toForeignKey(connection));
    const canConnect = useCallback(
        (connection: Connection | Edge) => {
            const { from, to } = toForeignKey(connection);
            return !diagram.relations.some((relation) => isSameEnd(relation.from, from) && isSameEnd(relation.to, to)) && !isSameEnd(from, to);
        },
        [diagram]
    );

    return (
        <DiagramActionsContext value={actions}>
            <ReactFlowProvider>
                <ReactFlow
                    ref={view.container}
                    onInit={view.keepFlow}
                    nodes={nodes}
                    edges={edges}
                    nodeTypes={NODE_TYPES}
                    edgeTypes={EDGE_TYPES}
                    onNodesChange={onNodesChange}
                    onNodeDragStop={(_, __, moved) => onMove(Object.fromEntries(moved.map((node) => [node.id, node.position])))}
                    onEdgeClick={(_, edge: RelationLineType) => edge.data && reveal(edge.data.relation.range)}
                    onConnect={connect}
                    isValidConnection={canConnect}
                    deleteKeyCode={null}
                    minZoom={0.1}
                    fitView
                    fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
                >
                    <Background />
                    <Controls showInteractive={false} />
                    <Panel position="top-left">
                        <OtherObjects objects={schema.objects} onReveal={reveal} />
                    </Panel>
                    <Panel position="top-right" className="flex gap-1.5">
                        <Button onClick={onArrange}>
                            <LayoutGrid className="size-3.5" /> Arrange
                        </Button>
                        <Button onClick={askForTable}>
                            <Plus className="size-3.5" /> Add table
                        </Button>
                    </Panel>
                </ReactFlow>
            </ReactFlowProvider>
        </DiagramActionsContext>
    );
}

function toNodes(diagram: Diagram, layout: DiagramLayout, activeTableId: string | undefined, previous: readonly TableNodeType[]): TableNodeType[] {
    const known = new Map(previous.map((node) => [node.id, node]));
    return diagram.tables.map((table) => ({
        // What React Flow measured of a node is kept, so it is not drawn from nothing at every change.
        ...known.get(table.id),
        id: table.id,
        type: 'table',
        position: layout[table.id] ?? { x: 0, y: 0 },
        data: { table, isActive: table.id === activeTableId },
    }));
}

/** React Flow draws from the column that is referred to (its source) to the foreign key (its target). */
function toEdges(diagram: Diagram, activeTableId: string | undefined): RelationLineType[] {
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

const toForeignKey = ({ source, sourceHandle, target, targetHandle }: Connection | Edge): NewForeignKey => ({
    from: { tableId: target, columnKey: columnOfEnd(targetHandle!) },
    to: { tableId: source, columnKey: columnOfEnd(sourceHandle!) },
});

const isSameEnd = (a: NewForeignKey['from'], b: NewForeignKey['from']) => a.tableId === b.tableId && a.columnKey === b.columnKey;
