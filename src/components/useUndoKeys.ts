import { useEffect, useRef, type RefObject } from 'react';

/**
 * The keys of undo and redo when the focus is not in a text, such as after a click on the diagram. A text has its own. Does nothing while the
 * editor is hidden.
 */
export function useUndoKeys(root: RefObject<HTMLElement | null>, undo: () => void, redo: () => void): void {
    const steps = useRef({ undo, redo });
    steps.current = { undo, redo };
    useEffect(() => {
        const press = (event: KeyboardEvent) => {
            const step = stepOfKey(event);
            if (!step || event.defaultPrevented || !root.current || root.current.getClientRects().length === 0 || hasOwnUndo(event.target, root.current)) return;
            event.preventDefault();
            steps.current[step]();
        };
        window.addEventListener('keydown', press);
        return () => window.removeEventListener('keydown', press);
    }, [root]);
}

function stepOfKey({ key, ctrlKey, metaKey, shiftKey, altKey }: KeyboardEvent): 'undo' | 'redo' | undefined {
    if (altKey || !(ctrlKey || metaKey)) return undefined;
    if (key.toLowerCase() === 'z') return shiftKey ? 'redo' : 'undo';
    return key.toLowerCase() === 'y' ? 'redo' : undefined;
}

/** An empty field of the editor has nothing to take back: it is the one of a group or a note that was just made. */
function hasOwnUndo(target: EventTarget | null, root: HTMLElement): boolean {
    if (!(target instanceof HTMLElement)) return false;
    if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && root.contains(target)) return target.value !== '';
    return target.closest('input, textarea, select, [contenteditable], [role=dialog]') !== null;
}
