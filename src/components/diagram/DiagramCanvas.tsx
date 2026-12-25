import { Background, Controls, Panel, ReactFlow, ReactFlowProvider, useNodesState, type ReactFlowProps } from '@xyflow/react';
import { ImageDown } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Diagram, DiagramLayout } from '../../domain/diagram/types';
import { saveFile } from '../../utils/saveFile';
import { Button } from '../ui/Button';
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
    /** Buttons for what can be done, also with the tables that are selected. They stand next to the one that saves the image. */
    renderButtons?(selectedTableIds: string[]): ReactNode;
    corner?: ReactNode;
}

/** The surface the diagram is drawn on. What can be done on it is up to whoever uses it. */
export function DiagramCanvas({ diagram, layout, activeTableId, view, imageName, isEditable, renderButtons, corner, ...handlers }: DiagramCanvasProps) {
    const edges = useMemo(() => toEdges(diagram, activeTableId), [diagram, activeTableId]);
    const [nodes, setNodes, onNodesChange] = useNodesState<DiagramNode>(toNodes(diagram, layout, activeTableId, []));
    useEffect(() => setNodes((previous) => toNodes(diagram, layout, activeTableId, previous)), [diagram, layout, activeTableId, setNodes]);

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
        <ReactFlowProvider>
            <ReactFlow
                ref={view.container}
                onInit={view.keepFlow}
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                edgeTypes={EDGE_TYPES}
                onNodesChange={onNodesChange}
                onNodeDrag={(_, dragged) => setNodes((previous) => whileDragging(previous, dragged, diagram, layout))}
                nodesDraggable={isEditable}
                nodesConnectable={isEditable}
                elementsSelectable={isEditable}
                deleteKeyCode={null}
                minZoom={0.1}
                fitView
                fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
                {...handlers}
            >
                <Background />
                <Controls showInteractive={false} />
                <Panel position="top-left">{corner}</Panel>
                <Panel position="top-right" className="flex flex-wrap justify-end gap-1.5">
                    {renderButtons?.(nodes.flatMap(({ id, type, selected }) => (selected && type === 'table' ? [id] : [])))}
                    {diagram.tables.length > 0 && (
                        <Button onClick={saveImage} disabled={isDrawing} title={hasFailed ? 'The image could not be drawn. Try again.' : 'Save the whole diagram as an image'}>
                            <ImageDown className="size-3.5" /> {hasFailed ? 'Image failed' : 'Image'}
                        </Button>
                    )}
                </Panel>
            </ReactFlow>
        </ReactFlowProvider>
    );
}
