import { displayName } from '../schema/queries';
import type { Schema } from '../schema/types';
import { columnQuestionId, tableQuestionId, type RenameAnswer, type RenameAnswers } from './renames';
import { matchSchemas, type SchemaMatch } from './schemaMatch';

/** A table or column that has another name than before. */
export interface Rename {
    kind: 'table' | 'column';
    /** The table, by the name it has now. */
    table: string;
    from: string;
    to: string;
}

interface LikelyRename {
    questionId: string;
    rename: Rename;
    isConfirmed: boolean;
}

export const confirmedRenames = (match: SchemaMatch): Rename[] => likelyRenames(match).flatMap(({ rename, isConfirmed }) => (isConfirmed ? [rename] : []));

/** The answers that were given when these renames were confirmed and nothing else was. */
export function answersFor(renames: readonly Rename[], before: Schema, after: Schema): RenameAnswers {
    const answers: Record<string, RenameAnswer> = {};
    for (;;) {
        const open = likelyRenames(matchSchemas(before, after, answers).match).filter(({ isConfirmed }) => !isConfirmed);
        if (open.length === 0) return answers;
        // Tables first: when a table turns out to be another one, there is nothing to say about its columns.
        const tables = open.filter(({ rename }) => rename.kind === 'table');
        for (const { questionId, rename } of tables.length > 0 ? tables : open) {
            answers[questionId] = renames.some((other) => isSameRename(other, rename)) ? 'renamed' : 'replaced';
        }
    }
}

const isSameRename = (a: Rename, b: Rename) => a.kind === b.kind && a.table === b.table && a.from === b.from && a.to === b.to;

function likelyRenames(match: SchemaMatch): LikelyRename[] {
    return match.tables.flatMap(({ before, after, rename, columns }) => {
        const table = displayName(after.name);
        const ofTable: LikelyRename[] = rename
            ? [{ questionId: tableQuestionId(before, after), rename: { kind: 'table', table, from: displayName(before.name), to: table }, isConfirmed: rename.isConfirmed }]
            : [];
        const ofColumns = columns.flatMap((column): LikelyRename[] =>
            column.rename
                ? [
                      {
                          questionId: columnQuestionId(after, column.before, column.after),
                          rename: { kind: 'column', table, from: column.before.name, to: column.after.name },
                          isConfirmed: column.rename.isConfirmed,
                      },
                  ]
                : []
        );
        return [...ofTable, ...ofColumns];
    });
}
