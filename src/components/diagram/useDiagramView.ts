import type { ReactFlowInstance } from '@xyflow/react';
import { useCallback, useRef } from 'react';
import type { Box, Position } from '../../domain/diagram/types';
import type { DiagramNode } from './diagramNodes';
import type { RelationLineType } from './RelationLine';

type Flow = ReactFlowInstance<DiagramNode, RelationLineType>;

const MOVE_DURATION_MS = 300;

/** The part of the diagram that is on screen. Positions are those of the diagram, not of the screen. */
export function useDiagramView() {
    const container = useRef<HTMLDivElement>(null);
    const flow = useRef<Flow>(null);

    const keepFlow = useCallback((instance: Flow) => {
        flow.current = instance;
    }, []);

    /** Undefined until the diagram is on screen. */
    const getCenter = useCallback((): Position | undefined => {
        if (!container.current || !flow.current) return undefined;
        const { left, top, width, height } = container.current.getBoundingClientRect();
        return flow.current.screenToFlowPosition({ x: left + width / 2, y: top + height / 2 });
    }, []);

    /** Moves the view to a part of the diagram, unless all of it can be seen already. */
    const show = useCallback((box: Box) => {
        if (!container.current || !flow.current) return;
        const area = container.current.getBoundingClientRect();
        const start = flow.current.flowToScreenPosition({ x: box.x, y: box.y });
        const end = flow.current.flowToScreenPosition({ x: box.x + box.width, y: box.y + box.height });
        if (start.x >= area.left && start.y >= area.top && end.x <= area.right && end.y <= area.bottom) return;
        if (end.x - start.x > area.width || end.y - start.y > area.height) void flow.current.fitBounds(box, { duration: MOVE_DURATION_MS });
        else void flow.current.setCenter(box.x + box.width / 2, box.y + box.height / 2, { zoom: flow.current.getZoom(), duration: MOVE_DURATION_MS });
    }, []);

    /** The part of the diagram that has something in it. */
    const getBounds = useCallback((): Box => flow.current!.getNodesBounds(flow.current!.getNodes()), []);

    return { container, keepFlow, getCenter, getBounds, show };
}

export type DiagramView = ReturnType<typeof useDiagramView>;
