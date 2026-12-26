import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type Edge, type EdgeProps } from '@xyflow/react';
import type { DiagramRelation } from '../../domain/diagram/types';

export type RelationLineType = Edge<{ relation: DiagramRelation; isActive: boolean }, 'relation'>;

/** How far before the foreign key the line turns up or down. */
const TURN_DISTANCE = 45;
const CORNER_SIZE = 14;

/** A foreign key: a bar at the column that is referred to, and a crow's foot (or a bar, for one to one) at the one that refers. */
export function RelationLine({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<RelationLineType>) {
    const { relation, isActive } = data!;
    // A line that turned halfway could do so behind a table in between, and look as if it came from there.
    const centerX = targetX - sourceX > 2 * TURN_DISTANCE ? targetX - TURN_DISTANCE : undefined;
    const [roundedPath, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, centerX, borderRadius: CORNER_SIZE, offset: 28 });
    const path = cutCorners(roundedPath);
    const style = { stroke: isActive ? 'var(--primary)' : 'var(--relation)', strokeWidth: isActive ? 2 : 1.5, fill: 'none' };

    const oneEnd = `M ${sourceX + 9} ${sourceY - 5} v 10`;
    const manyEnd = `M ${targetX} ${targetY - 6} L ${targetX - 11} ${targetY} L ${targetX} ${targetY + 6}`;
    const singleEnd = `M ${targetX - 9} ${targetY - 5} v 10`;
    return (
        <>
            <BaseEdge path={path} style={style} />
            <path d={`${oneEnd} ${relation.isOneToOne ? singleEnd : manyEnd}`} style={style} />
            {relation.columnCount > 1 && (
                <EdgeLabelRenderer>
                    <span
                        style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
                        className="absolute border border-border bg-card px-1.5 text-xs font-semibold text-muted-foreground"
                    >
                        {relation.columnCount} columns
                    </span>
                </EdgeLabelRenderer>
            )}
        </>
    );
}

/** Goes straight from the start of each bend to its end. A bend is a curve in the path: Q, the corner, and where it ends. */
const cutCorners = (path: string): string => path.replace(/Q\s*\S+\s+/g, 'L ');
