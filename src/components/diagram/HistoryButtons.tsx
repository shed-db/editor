import { ControlButton, Panel } from '@xyflow/react';
import { Redo2, Undo2 } from 'lucide-react';
import type { StepsLeft } from '../sql/stepHistory';

/** Undo and redo of all that is done in the editor, next to the buttons that zoom and in their look. */
export function HistoryButtons({ canUndo, canRedo, onUndo, onRedo }: StepsLeft & { onUndo(): void; onRedo(): void }) {
    return (
        <Panel position="bottom-left" className="react-flow__controls horizontal beside-zoom">
            <ControlButton title="Undo" aria-label="Undo" disabled={!canUndo} onClick={onUndo}>
                <Undo2 />
            </ControlButton>
            <ControlButton title="Redo" aria-label="Redo" disabled={!canRedo} onClick={onRedo}>
                <Redo2 />
            </ControlButton>
        </Panel>
    );
}
