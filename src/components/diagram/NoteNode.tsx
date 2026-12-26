import type { Node, NodeProps } from '@xyflow/react';
import { GripHorizontal, X } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import { changeNote, NOTE_WIDTH, removeNote } from '../../domain/diagram/layoutEdits';
import type { DiagramNote } from '../../domain/diagram/types';
import { classNames } from '../../utils/classNames';
import { CUT_BOTTOM_RIGHT } from '../ui/cutCorners';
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
        const edit = written.trim() === '' ? removeNote(note.id) : changeNote(note.id, { text: written });
        (note.text === '' ? actions?.completeLayout : actions?.changeLayout)?.(edit);
    };
    return (
        <div
            style={{ width: NOTE_WIDTH }}
            className={classNames('group/note bg-wood-surface pb-1 text-[13px] text-wood-foreground', CUT_BOTTOM_RIGHT)}
        >
            {actions ? (
                <>
                    <div className="flex h-5 cursor-grab items-center justify-between px-2 pt-1 text-wood">
                        <GripHorizontal className="size-3.5" />
                        <button
                            type="button"
                            title="Remove the note"
                            aria-label="Remove the note"
                            onClick={() => actions.changeLayout(removeNote(note.id))}
                            className="nodrag opacity-0 transition-opacity hover:text-wood-foreground focus-visible:opacity-100 group-hover/note:opacity-100"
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
                        className="nodrag nowheel field-sizing-content block min-h-10 w-full resize-none bg-transparent px-3 pb-2 outline-none placeholder:text-wood"
                    />
                </>
            ) : (
                <p className="whitespace-pre-wrap px-3 py-2.5">{note.text}</p>
            )}
        </div>
    );
});
