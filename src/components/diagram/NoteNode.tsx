import type { Node, NodeProps } from '@xyflow/react';
import { GripHorizontal, X } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import { changeNote, NOTE_WIDTH, removeNote } from '../../domain/diagram/layoutEdits';
import type { DiagramNote } from '../../domain/diagram/types';
import { useDiagramActions } from './DiagramActions';

export type NoteNodeType = Node<{ note: DiagramNote }, 'note'>;

export const NoteNode = memo(function NoteNode({ data: { note }, width = 0 }: NodeProps<NoteNodeType>) {
    const actions = useDiagramActions();
    const text = useRef<HTMLTextAreaElement>(null);
    // React Flow hides a node until it has measured it, and what is hidden cannot take the focus.
    const isShown = width > 0;
    useEffect(() => {
        if (isShown && note.text === '') text.current?.focus();
    }, [isShown, note.text]);
    /** A note without a text is one the user thought better of. */
    const write = (written: string) => {
        if (written.trim() === '') actions?.changeLayout(removeNote(note.id));
        else if (written !== note.text) actions?.changeLayout(changeNote(note.id, { text: written }));
    };
    return (
        <div
            style={{ width: NOTE_WIDTH, backgroundColor: 'color-mix(in srgb, #facc15 18%, var(--card))', borderColor: 'color-mix(in srgb, #facc15 60%, var(--border))' }}
            className="group/note rounded-md border text-xs text-foreground shadow-sm"
        >
            {actions ? (
                <>
                    <div className="flex h-5 cursor-grab items-center justify-between px-1.5 text-muted-foreground">
                        <GripHorizontal className="size-3.5" />
                        <button
                            type="button"
                            title="Remove the note"
                            aria-label="Remove the note"
                            onClick={() => actions.changeLayout(removeNote(note.id))}
                            className="nodrag opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/note:opacity-100"
                        >
                            <X className="size-3.5" />
                        </button>
                    </div>
                    <textarea
                        ref={text}
                        key={note.text}
                        aria-label="Note"
                        defaultValue={note.text}
                        placeholder="Write a note"
                        onBlur={(event) => write(event.target.value)}
                        className="nodrag nowheel field-sizing-content block min-h-10 w-full resize-none bg-transparent px-2.5 pb-2 outline-none"
                    />
                </>
            ) : (
                <p className="whitespace-pre-wrap px-2.5 py-2">{note.text}</p>
            )}
        </div>
    );
});
