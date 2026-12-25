import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

const MIN_SHARE = 20;
const MAX_SHARE = 80;
const KEYBOARD_STEP = 2;

const withinLimits = (share: number) => Math.min(MAX_SHARE, Math.max(MIN_SHARE, share));

interface SplitPaneProps {
    left: ReactNode;
    right: ReactNode;
    /** Share of the width the left side starts with, in percent. */
    initialShare?: number;
}

/** Two panes side by side, with a bar between them that can be dragged or moved with the arrow keys. */
export function SplitPane({ left, right, initialShare = 42 }: SplitPaneProps) {
    const container = useRef<HTMLDivElement>(null);
    const [share, setShare] = useState(initialShare);

    const drag = (event: PointerEvent<HTMLDivElement>) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const { left: start, width } = container.current!.getBoundingClientRect();
        setShare(withinLimits(((event.clientX - start) / width) * 100));
    };
    const moveWithKeys = (event: KeyboardEvent) => {
        const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (direction) setShare((current) => withinLimits(current + direction * KEYBOARD_STEP));
    };

    return (
        <div ref={container} className="flex h-full min-h-0 w-full">
            <div className="min-w-0 shrink-0" style={{ width: `${share}%` }}>
                {left}
            </div>
            <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize the panes"
                aria-valuenow={Math.round(share)}
                aria-valuemin={MIN_SHARE}
                aria-valuemax={MAX_SHARE}
                tabIndex={0}
                onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
                onPointerMove={drag}
                onKeyDown={moveWithKeys}
                className="w-1 shrink-0 cursor-col-resize touch-none bg-border transition-colors hover:bg-primary focus-visible:bg-primary focus-visible:outline-none"
            />
            <div className="min-w-0 flex-1">{right}</div>
        </div>
    );
}
