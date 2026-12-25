import type { ReactFlowInstance } from '@xyflow/react';
import { useCallback, useRef } from 'react';
import { TABLE_WIDTH, tableHeight } from '../../domain/diagram/tableSize';
import type { DiagramTable, Position } from '../../domain/diagram/types';
import type { RelationLineType } from './RelationLine';
import type { TableNodeType } from './TableNode';

type Flow = ReactFlowInstance<TableNodeType, RelationLineType>;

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

    /** Moves the view to a table, unless all of the table can be seen already. */
    const show = useCallback((table: DiagramTable, { x, y }: Position) => {
        if (!container.current || !flow.current) return;
        const area = container.current.getBoundingClientRect();
        const start = flow.current.flowToScreenPosition({ x, y });
        const end = flow.current.flowToScreenPosition({ x: x + TABLE_WIDTH, y: y + tableHeight(table) });
        if (start.x >= area.left && start.y >= area.top && end.x <= area.right && end.y <= area.bottom) return;
        void flow.current.setCenter(x + TABLE_WIDTH / 2, y + tableHeight(table) / 2, { zoom: flow.current.getZoom(), duration: MOVE_DURATION_MS });
    }, []);

    return { container, keepFlow, getCenter, show };
}
