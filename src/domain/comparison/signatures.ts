import { nameWord } from '../reading/names';
import { targetColumnsOf } from '../schema/queries';
import type { Constraint, Index, Schema, SqlWords, Table } from '../schema/types';
import type { SchemaMatch } from './schemaMatch';

/** The new names of what was renamed, by the old ones. */
export interface NewNames {
    table(key: string): string;
    column(tableKey: string, key: string): string;
}

export const UNCHANGED_NAMES: NewNames = { table: (key) => key, column: (_, key) => key };

export function newNamesIn(match: SchemaMatch): NewNames {
    const tables = new Map(match.tables.map((table) => [table.before.name.key, table]));
    return {
        table: (key) => tables.get(key)?.after.name.key ?? key,
        column: (tableKey, key) => tables.get(tableKey)?.columns.find((column) => column.before.key === key)?.after.key ?? key,
    };
}

/** What a constraint says, with its names brought up to date. Two constraints with one signature do the same. */
export function constraintSignature(constraint: Constraint, table: Table, schema: Schema, names: NewNames): string {
    const { references } = constraint;
    return JSON.stringify([
        constraint.kind,
        constraint.columns.map((key) => names.column(table.name.key, key)),
        references && [
            names.table(references.table.key),
            targetColumnsOf(schema, constraint).map((key) => names.column(references.table.key, key)),
            references.onDelete,
            references.onUpdate,
        ],
        constraint.expression && renameWords(constraint.expression, table, names),
        renameWords(constraint.options, table, names),
    ]);
}

export function indexSignature(index: Index, table: Table, names: NewNames): string {
    return JSON.stringify([index.kind, renameWords(index.definition, table, names)]);
}

function renameWords(words: SqlWords, table: Table, names: NewNames): SqlWords {
    const newWords = new Map(table.columns.map((column) => [nameWord(column.key), nameWord(names.column(table.name.key, column.key))]));
    return words.map((word) => newWords.get(word) ?? word);
}
