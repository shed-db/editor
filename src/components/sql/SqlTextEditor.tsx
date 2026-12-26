import { lintGutter, setDiagnostics } from '@codemirror/lint';
import { EditorState, type Extension, type StateCommand } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import type { DialectId } from '../../domain/dialects';
import type { SchemaEdit } from '../../domain/editing/schemaEdit';
import type { Problem, TextRange } from '../../domain/schema/types';
import { sqlAppearance, sqlIndent, sqlLanguage } from './codeMirrorSetup';
import { applyEdit } from './schemaReading';
import { redoStep, stepOf, undoStep, type HistoryPart } from './stepHistory';

export interface SqlTextEditorHandle {
    /** Changes the text as one step that can be undone, and selects what was added. */
    apply(edit: SchemaEdit): void;
    /** Puts another text in its place, as one step that can be undone. `parts` are what is about to change along with it. */
    replace(text: string, ...parts: readonly HistoryPart[]): void;
    /** Says that these are about to change, as one step. Only for an editor with a `stepHistory` among its helpers, and so are the next two. */
    noteStep(...parts: readonly HistoryPart[]): void;
    /** True when the step was about the text. */
    undo(): boolean;
    redo(): boolean;
    /** Selects a part of the text and scrolls to it, without taking the focus. */
    reveal(range: TextRange): void;
}

interface SqlTextEditorProps {
    ref?: Ref<SqlTextEditorHandle>;
    label: string;
    dialectId: DialectId;
    value: string;
    onChange(value: string): void;
    onCursorMove?(position: number): void;
    problems?: readonly Problem[];
    /** Shows a long line on several, instead of scrolling sideways. */
    wrapsLines?: boolean;
    /** What helps the user write. It has to stay the same value: another one makes the editor anew. */
    helpers?: Extension;
}

/** True when it changed the text. */
function takeStep(editor: EditorView, step: StateCommand): boolean {
    const { doc } = editor.state;
    step(editor);
    return editor.state.doc !== doc;
}

const NO_PROBLEMS: readonly Problem[] = [];
const NO_HELPERS: Extension = [];

/** CodeMirror as a React component. It holds the text itself; `value` replaces it only when that comes from elsewhere. */
export function SqlTextEditor({ ref, label, dialectId, value, onChange, onCursorMove, problems = NO_PROBLEMS, wrapsLines = false, helpers = NO_HELPERS }: SqlTextEditorProps) {
    const host = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView>(null);
    const handlers = useRef({ onChange, onCursorMove });
    handlers.current = { onChange, onCursorMove };
    const initialValue = useRef(value);

    useEffect(() => {
        const editor = new EditorView({
            parent: host.current!,
            state: EditorState.create({
                doc: view.current?.state.doc ?? initialValue.current,
                extensions: [
                    helpers,
                    basicSetup,
                    sqlLanguage(dialectId),
                    sqlIndent,
                    sqlAppearance,
                    lintGutter(),
                    wrapsLines ? EditorView.lineWrapping : [],
                    EditorView.contentAttributes.of({ 'aria-label': label }),
                    EditorView.updateListener.of((update) => {
                        if (update.docChanged) handlers.current.onChange(update.state.doc.toString());
                        if (update.selectionSet || update.docChanged) handlers.current.onCursorMove?.(update.state.selection.main.head);
                    }),
                ],
            }),
        });
        view.current = editor;
        return () => editor.destroy();
    }, [dialectId, label, wrapsLines, helpers]);

    useEffect(() => {
        const editor = view.current!;
        if (editor.state.doc.toString() !== value) editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    }, [value]);

    useEffect(() => {
        const { state } = view.current!;
        // The text may have become shorter since it was read.
        const inText = (position: number) => Math.min(position, state.doc.length);
        view.current!.dispatch(
            setDiagnostics(state, problems.map(({ severity, message, range }) => ({ severity, message, from: inText(range.start), to: inText(range.end) })))
        );
    }, [problems]);

    useImperativeHandle(ref, () => ({
        apply: (edit) => applyEdit(view.current!, edit),
        replace: (text, ...parts) => {
            const editor = view.current!;
            editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text }, userEvent: 'input', ...stepOf(...parts) });
        },
        noteStep: (...parts) => view.current!.dispatch(stepOf(...parts)),
        undo: () => takeStep(view.current!, undoStep),
        redo: () => takeStep(view.current!, redoStep),
        reveal: ({ start, end }) => {
            const editor = view.current!;
            const length = editor.state.doc.length;
            if (start > length) return;
            editor.dispatch({ selection: { anchor: start, head: Math.min(end, length) }, effects: EditorView.scrollIntoView(start, { y: 'center' }) });
        },
    }));

    return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}
