import { useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

const MIN_SHARE = 20;
const MAX_SHARE = 80;
const KEYBOARD_STEP = 2;
const KEY_DIRECTIONS: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

const withinLimits = (share: number) => Math.min(MAX_SHARE, Math.max(MIN_SHARE, share));

const NARROW_SCREEN = '(max-width: 48rem)';
const watchScreen = (notify: () => void) => {
    const query = window.matchMedia(NARROW_SCREEN);
    query.addEventListener('change', notify);
    return () => query.removeEventListener('change', notify);
};
const useIsNarrowScreen = () => useSyncExternalStore(watchScreen, () => window.matchMedia(NARROW_SCREEN).matches);

interface SplitPaneProps {
    /** Stands on the left. */
    first: ReactNode;
    second: ReactNode;
    /** Share of the room the first pane starts with, in percent. */
    initialShare?: number;
}

/** Two panes side by side, or under each other on a phone, with a bar between them that can be dragged or moved with the arrow keys. */
export function SplitPane({ first, second, initialShare = 42 }: SplitPaneProps) {
    const container = useRef<HTMLDivElement>(null);
    const [share, setShare] = useState(initialShare);
    const isStacked = useIsNarrowScreen();

    const drag = (event: PointerEvent<HTMLDivElement>) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const { left, top, width, height } = container.current!.getBoundingClientRect();
        setShare(withinLimits((isStacked ? (event.clientY - top) / height : (event.clientX - left) / width) * 100));
    };
    const moveWithKeys = (event: KeyboardEvent) => {
        const direction = KEY_DIRECTIONS[event.key];
        if (direction) setShare((current) => withinLimits(current + direction * KEYBOARD_STEP));
    };

    return (
        <div ref={container} className={isStacked ? 'flex h-full min-h-0 w-full flex-col' : 'flex h-full min-h-0 w-full'}>
            <div className="min-h-0 min-w-0 shrink-0" style={{ flexBasis: `${share}%` }}>
                {first}
            </div>
            <div
                role="separator"
                aria-orientation={isStacked ? 'horizontal' : 'vertical'}
                aria-label="Resize the panes"
                aria-valuenow={Math.round(share)}
                aria-valuemin={MIN_SHARE}
                aria-valuemax={MAX_SHARE}
                tabIndex={0}
                onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
                onPointerMove={drag}
                onKeyDown={moveWithKeys}
                className={`shrink-0 touch-none bg-border transition-colors hover:bg-primary focus-visible:bg-primary focus-visible:outline-none ${isStacked ? 'h-2 cursor-row-resize' : 'w-1 cursor-col-resize'}`}
            />
            <div className="min-h-0 min-w-0 flex-1">{second}</div>
        </div>
    );
}
