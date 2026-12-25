import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { Dialect } from '../../domain/dialects';
import type { SchemaEdit } from '../../domain/editing/schemaEdit';
import { readSchema } from '../../domain/reading/schemaReader';
import type { Schema } from '../../domain/schema/types';

export type ReadText = (text: Text) => Schema;

/** Reads the text of an editor as it is at this moment, once for each text. */
export function createTextReader(dialect: Dialect): ReadText {
    const readings = new WeakMap<Text, Schema>();
    return (text) => {
        const known = readings.get(text);
        if (known) return known;
        const schema = readSchema(text.toString(), dialect);
        readings.set(text, schema);
        return schema;
    };
}

/** Changes the text as one step that can be undone, and selects what the change is about. */
export function applyEdit(view: EditorView, { edits, select }: SchemaEdit): void {
    view.dispatch({ changes: edits, selection: { anchor: select.start, head: select.end }, scrollIntoView: true, userEvent: 'input' });
    view.focus();
}
