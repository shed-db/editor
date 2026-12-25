import { displayName } from '../schema/queries';
import type { Column, Schema, Table } from '../schema/types';
import { columnQuestionId, findRenamedColumns, findRenamedTables, tableQuestionId, type Rename, type RenameAnswers, type RenameQuestion } from './renames';

export interface ColumnMatch {
    before: Column;
    after: Column;
    /** Set when the two have different names. `isConfirmed` is false until the user says it is a rename. */
    rename?: { isConfirmed: boolean };
}

export interface TableMatch {
    before: Table;
    after: Table;
    rename?: { isConfirmed: boolean };
    columns: ColumnMatch[];
    addedColumns: Column[];
    removedColumns: Column[];
}

/** Which table and column of one schema is which in the other. */
export interface SchemaMatch {
    before: Schema;
    after: Schema;
    tables: TableMatch[];
    addedTables: Table[];
    removedTables: Table[];
}

/**
 * Pairs two versions of a schema up by name. SQL does not say whether a name that is gone was renamed or removed, so each
 * likely pair is a question for the user. Until it is answered the pair counts as a rename that is not confirmed. What is
 * already known to be renamed is no question.
 */
export function matchSchemas(before: Schema, after: Schema, answers: RenameAnswers, known: readonly Rename[] = []): { match: SchemaMatch; questions: RenameQuestion[] } {
    const questions: RenameQuestion[] = [];
    /** Asks about a pair, and says what it counts as: undefined when the user said it is not a rename. */
    const ask = (question: Omit<RenameQuestion, 'answer'>): { isConfirmed: boolean } | undefined => {
        const answer = answers[question.id];
        questions.push({ ...question, answer });
        return answer === 'replaced' ? undefined : { isConfirmed: answer === 'renamed' };
    };

    const tables: TableMatch[] = [];
    const unmatchedBefore = new Map(before.tables.map((table) => [table.name.key, table]));
    const unmatchedAfter = new Map(after.tables.map((table) => [table.name.key, table]));
    const pair = (from: Table, to: Table, rename?: { isConfirmed: boolean }) => {
        unmatchedBefore.delete(from.name.key);
        unmatchedAfter.delete(to.name.key);
        tables.push({ before: from, after: to, rename, ...matchColumns(from, to, ask, known) });
    };

    for (const table of after.tables) {
        const same = unmatchedBefore.get(table.name.key);
        if (same) pair(same, table);
    }
    for (const rename of known.filter(({ kind }) => kind === 'table')) {
        const from = [...unmatchedBefore.values()].find((table) => displayName(table.name) === rename.from);
        const to = [...unmatchedAfter.values()].find((table) => displayName(table.name) === rename.to);
        if (from && to) pair(from, to, { isConfirmed: true });
    }
    for (const { from, to } of findRenamedTables([...unmatchedBefore.values()], [...unmatchedAfter.values()])) {
        const rename = ask({ id: tableQuestionId(from, to), kind: 'table', fromName: from.name.sql, toName: to.name.sql });
        if (rename) pair(from, to, rename);
    }
    return { match: { before, after, tables, addedTables: [...unmatchedAfter.values()], removedTables: [...unmatchedBefore.values()] }, questions };
}

type AskRename = (question: Omit<RenameQuestion, 'answer'>) => { isConfirmed: boolean } | undefined;

function matchColumns(before: Table, after: Table, ask: AskRename, known: readonly Rename[]): Pick<TableMatch, 'columns' | 'addedColumns' | 'removedColumns'> {
    const removed = new Set(before.columns.filter((column) => !after.columns.some((other) => other.key === column.key)));
    const added = new Set(after.columns.filter((column) => !before.columns.some((other) => other.key === column.key)));
    const renames = new Map<Column, ColumnMatch>();
    const pair = (from: Column, to: Column, rename: { isConfirmed: boolean }) => {
        removed.delete(from);
        added.delete(to);
        renames.set(to, { before: from, after: to, rename });
    };
    for (const rename of known.filter(({ kind, table }) => kind === 'column' && table === displayName(after.name))) {
        const from = [...removed].find(({ name }) => name === rename.from);
        const to = [...added].find(({ name }) => name === rename.to);
        if (from && to) pair(from, to, { isConfirmed: true });
    }
    for (const { from, to } of findRenamedColumns(before, after, [...removed], [...added])) {
        const rename = ask({ id: columnQuestionId(after, from, to), kind: 'column', tableName: after.name.sql, fromName: from.sql, toName: to.sql });
        if (rename) pair(from, to, rename);
    }

    const columns = after.columns.flatMap((column): ColumnMatch[] => {
        const same = before.columns.find((other) => other.key === column.key);
        const match = same ? { before: same, after: column } : renames.get(column);
        return match ? [match] : [];
    });
    return { columns, addedColumns: [...added], removedColumns: [...removed] };
}

/** The same match, read from the new schema to the old one. */
export function invertMatch(match: SchemaMatch): SchemaMatch {
    return {
        before: match.after,
        after: match.before,
        tables: match.tables.map((table) => ({
            ...table,
            before: table.after,
            after: table.before,
            columns: table.columns.map((column) => ({ ...column, before: column.after, after: column.before })),
            addedColumns: table.removedColumns,
            removedColumns: table.addedColumns,
        })),
        addedTables: match.removedTables,
        removedTables: match.addedTables,
    };
}
