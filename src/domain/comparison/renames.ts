import type { Column, Table } from '../schema/types';
import { hasSameWords } from './sameWords';

/** A table or column that has another name than before. */
export interface Rename {
    kind: 'table' | 'column';
    /** The table, by the name it has now. */
    table: string;
    from: string;
    to: string;
}

export type RenameAnswer = 'renamed' | 'replaced';

/** The answers so far, by the id of the question. */
export type RenameAnswers = Readonly<Record<string, RenameAnswer>>;

export interface RenameQuestion {
    id: string;
    kind: 'table' | 'column';
    /** For a column: the table it is in. */
    tableName?: string;
    fromName: string;
    toName: string;
    answer?: RenameAnswer;
}

export interface RenamedPair<Item> {
    from: Item;
    to: Item;
}

export const tableQuestionId = (from: Table, to: Table): string => `table ${from.name.key} -> ${to.name.key}`;

export const columnQuestionId = (table: Table, from: Column, to: Column): string => `column ${table.name.key}: ${from.key} -> ${to.key}`;

/** The share of columns two tables must have in common to be the same table under another name. */
const LIKELY_SAME_TABLE = 0.5;

/** The pairs of tables that look like one table under two names, the most alike first. */
export function findRenamedTables(removed: readonly Table[], added: readonly Table[]): RenamedPair<Table>[] {
    const pairs = removed
        .flatMap((from) => added.map((to) => ({ from, to, likeness: likeness(from, to) })))
        .filter((pair) => pair.likeness >= LIKELY_SAME_TABLE)
        .sort((a, b) => b.likeness - a.likeness);

    const taken = new Set<Table>();
    return pairs.flatMap(({ from, to }) => {
        if (taken.has(from) || taken.has(to)) return [];
        taken.add(from).add(to);
        return [{ from, to }];
    });
}

function likeness(a: Table, b: Table): number {
    const shared = a.columns.filter((column) => b.columns.some((other) => other.key === column.key && hasSameWords(other.type, column.type)));
    return shared.length / Math.max(a.columns.length, b.columns.length, 1);
}

/** The pairs of columns that look like one column under two names: the same type in the same place, or the only two left of a type. */
export function findRenamedColumns(before: Table, after: Table, removed: readonly Column[], added: readonly Column[]): RenamedPair<Column>[] {
    const pairs: RenamedPair<Column>[] = [];
    const isFree = (column: Column) => !pairs.some((pair) => pair.from === column || pair.to === column);
    const hasSameType = (a: Column, b: Column) => hasSameWords(a.type, b.type);

    for (const from of removed) {
        const position = before.columns.indexOf(from);
        const to = added.find((column) => after.columns.indexOf(column) === position && hasSameType(from, column));
        if (to) pairs.push({ from, to });
    }
    for (const from of removed.filter(isFree)) {
        const candidates = added.filter((column) => isFree(column) && hasSameType(from, column));
        const rivals = removed.filter((column) => isFree(column) && hasSameType(from, column));
        if (candidates.length === 1 && rivals.length === 1) pairs.push({ from, to: candidates[0] });
    }
    return pairs;
}
