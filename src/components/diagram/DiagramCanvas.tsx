import { Background, Controls, Panel, ReactFlow, ReactFlowProvider, SelectionMode, useNodesState, type NodeChange, type ReactFlowProps } from '@xyflow/react';
import { ImageDown } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Diagram, DiagramLayout } from '../../domain/diagram/types';
import { saveFile } from '../../utils/saveFile';
import { Button } from '../ui/Button';
import { ToggleTableContext } from './DiagramActions';
import { drawDiagramImage } from './diagramImage';
import { EDGE_TYPES, NODE_TYPES, toEdges, toNodes, whileDragging, type DiagramNode } from './diagramNodes';
import type { RelationLineType } from './RelationLine';
import type { DiagramView } from './useDiagramView';

interface DiagramCanvasProps extends Pick<ReactFlowProps<DiagramNode, RelationLineType>, 'onNodeDragStop' | 'onEdgeClick' | 'onConnect' | 'isValidConnection'> {
    diagram: Diagram;
    layout: DiagramLayout;
    activeTableId?: string;
    view: DiagramView;
    /** What the image of the diagram is called when it is saved. */
    imageName: string;
    isEditable: boolean;
    /** Whether it only shows the diagram, so that a page can be scrolled over it. */
    isStill?: boolean;
    /**
     * Given while the user chooses tables: the ones that are chosen to begin with. A click on a table adds it or takes it away, a box drawn over
     * tables adds them, and nothing can be moved or changed.
     */
    choosingFrom?: readonly string[];
    /** Buttons for what can be done, also with the tables that are selected. They stand next to the one that saves the image. */
    renderButtons?(selectedTableIds: string[]): ReactNode;
    corner?: ReactNode;
    /** Stands next to the buttons that zoom. */
    besideZoom?: ReactNode;
}

const STILL = { panOnDrag: false, zoomOnScroll: false, zoomOnPinch: false, zoomOnDoubleClick: false, preventScrolling: false, nodesFocusable: false, edgesFocusable: false } satisfies ReactFlowProps;

const CHOOSING = { nodesDraggable: false, nodesConnectable: false, selectionOnDrag: true, panOnDrag: [1, 2], onEdgeClick: undefined, className: 'is-choosing' } satisfies ReactFlowProps<DiagramNode, RelationLineType>;

const isTakenAway = (change: NodeChange<DiagramNode>) => change.type === 'select' && !change.selected;

/** The surface the diagram is drawn on. What can be done on it is up to whoever uses it. */
export function DiagramCanvas({ diagram, layout, activeTableId, view, imageName, isEditable, isStill = false, choosingFrom, renderButtons, corner, besideZoom, ...handlers }: DiagramCanvasProps) {
    const edges = useMemo(() => toEdges(diagram, activeTableId), [diagram, activeTableId]);
    const [nodes, setNodes, onNodesChange] = useNodesState<DiagramNode>(toNodes(diagram, layout, activeTableId, []));
    useEffect(() => setNodes((previous) => toNodes(diagram, layout, activeTableId, previous)), [diagram, layout, activeTableId, setNodes]);

    const isChoosing = choosingFrom !== undefined;
    useEffect(() => setNodes((previous) => previous.map((node) => ({ ...node, selected: choosingFrom?.includes(node.id) ?? false }))), [choosingFrom, setNodes]);
    const toggleTable = useCallback((id: string) => setNodes((previous) => previous.map((node) => (node.id === id ? { ...node, selected: !node.selected } : node))), [setNodes]);

    const [isDrawing, setIsDrawing] = useState(false);
    const [hasFailed, setHasFailed] = useState(false);
    const saveImage = async () => {
        setIsDrawing(true);
        setHasFailed(false);
        try {
            saveFile(await drawDiagramImage(view.container.current!, view.getBounds()), `${imageName}.png`);
        } catch (error) {
            console.error(error);
            setHasFailed(true);
        } finally {
            setIsDrawing(false);
        }
    };

    return (
        <ToggleTableContext value={isChoosing ? toggleTable : null}>
            <ReactFlowProvider>
                <ReactFlow
                    ref={view.container}
                    onInit={view.keepFlow}
                    nodes={nodes}
                    edges={edges}
                    nodeTypes={NODE_TYPES}
                    edgeTypes={EDGE_TYPES}
                    // React Flow starts a selection over at every box and every click next to a table. What was chosen stays chosen.
                    onNodesChange={(changes) => onNodesChange(isChoosing ? changes.filter((change) => !isTakenAway(change)) : changes)}
                    onNodeDrag={(_, dragged, all) => setNodes((previous) => whileDragging(previous, dragged, all, diagram, layout))}
                    nodesDraggable={isEditable}
                    nodesConnectable={isEditable}
                    elementsSelectable={isEditable}
                    selectionMode={SelectionMode.Partial}
                    deleteKeyCode={null}
                    {...(isStill && STILL)}
                    minZoom={0.1}
                    fitView
                    fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
                    {...handlers}
                    {...(isChoosing && CHOOSING)}
                >
                    <Background gap={22} size={1.5} />
                    {!isStill && <Controls showInteractive={false} />}
                    {besideZoom}
                    <Panel position="top-left">{corner}</Panel>
                    <Panel position="top-right" className="flex flex-wrap justify-end gap-2">
                        {renderButtons?.(nodes.flatMap(({ id, type, selected }) => (selected && type === 'table' ? [id] : [])))}
                        {diagram.tables.length > 0 && !isStill && !isChoosing && (
                            <Button onClick={saveImage} disabled={isDrawing} title={hasFailed ? 'The image could not be drawn. Try again.' : 'Save the whole diagram as an image'}>
                                <ImageDown className="size-4" /> {hasFailed ? 'Image failed' : 'Image'}
                            </Button>
                        )}
                    </Panel>
                </ReactFlow>
            </ReactFlowProvider>
        </ToggleTableContext>
    );
}
