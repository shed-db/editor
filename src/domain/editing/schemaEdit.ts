import type { TextRange } from '../schema/types';

export interface TextEdit {
    from: number;
    to: number;
    insert: string;
}

/**
 * A change made on the diagram, as a change to the text of the SQL. Such a change only adds text: what the user wrote,
 * and how they wrote it, stays as it is.
 */
export interface SchemaEdit {
    /** In the order of the text, with positions in the text before the change. */
    edits: TextEdit[];
    /** What to select afterwards, with positions in the text after the change. */
    select: TextRange;
}

export function applyEdits(sql: string, edits: readonly TextEdit[]): string {
    return edits.toReversed().reduce((text, { from, to, insert }) => text.slice(0, from) + insert + text.slice(to), sql);
}
