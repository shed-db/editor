import type { SchemaChange } from '../comparison/changes';
import type { Dialect } from '../dialects/dialect';
import { readSchema } from '../reading/schemaReader';
import { findTable } from '../schema/queries';
import type { Column, Schema, Table, TextRange } from '../schema/types';
import { replaceColumnName, replaceTableName } from './nameReplacement';
import { applyEdits, type TextEdit } from './schemaEdit';
import { appendStatement, insertFirstTableItem, insertTableItem } from './textInsertion';
import { removeColumnPart, removeStatement, removeTableItem } from './textRemoval';

/**
 * Changes the text of a script until `findChanges` finds nothing left to change, one change at a time. What is not about a change
 * stays as the user wrote it, comments and spacing included.
 */
export function updateScript(script: string, dialect: Dialect, findChanges: (schema: Schema) => SchemaChange[]): string {
    let sql = script;
    const tried = new Set<string>();
    for (;;) {
        const schema = readSchema(sql, dialect);
        const change = findChanges(schema)
            .filter((candidate) => !tried.has(idOf(candidate)))
            .toSorted((a, b) => placeOf(a) - placeOf(b))[0];
        if (!change) return sql;
        // One that comes back was not made by its edit. It is left as it is, and the comparison goes on showing it.
        tried.add(idOf(change));
        sql = applyEdits(sql, editsFor(change, sql, schema, dialect));
    }
}

/** What is there already comes first. What is added follows in the order of the other script, where each thing comes after what it uses. */
function placeOf(change: SchemaChange): number {
    switch (change.kind) {
        case 'tableRenamed':
            return -2;
        case 'tableAdded':
            return change.table.range.start;
        case 'indexAdded':
            return change.index.range.start;
        case 'constraintAdded':
            return change.constraint.range.start;
        case 'objectAdded':
            return change.object.range.start;
        default:
            return -1;
    }
}

function idOf(change: SchemaChange): string {
    const names = Object.values(change).flatMap((value: unknown) => {
        if (typeof value !== 'object' || value === null) return [];
        const { name, key, definitionSql, createSql } = value as Partial<Column & { createSql: string; name: string | { key: string } }>;
        return [typeof name === 'object' ? (name as { key: string }).key : name, key, definitionSql, createSql];
    });
    return JSON.stringify([change.kind, names]);
}

function editsFor(change: SchemaChange, sql: string, schema: Schema, dialect: Dialect): TextEdit[] {
    const append = (statement: string) => appendStatement(sql, statement, dialect).edits;
    const tableOf = ({ name }: Table) => findTable(schema, name.key);
    const addKey = (table: Table | undefined, item: string) => (table ? insertTableItem(sql, table, item, 'atEnd').edits : []);

    switch (change.kind) {
        case 'tableAdded':
            return append(change.table.createSql);
        case 'tableRemoved':
            return removeTable(change.table, sql, dialect);
        case 'tableRenamed':
            return replaceTableName(sql, change.from, change.to.name.sql, dialect);
        case 'tableOptionsChanged': {
            const { bodyRange, range } = change.from;
            return [{ from: bodyRange.end + 1, to: range.end, insert: change.to.optionsSql && ` ${change.to.optionsSql}` }];
        }
        case 'columnAdded':
            return addColumn(change.column, change.table, tableOf(change.table), sql);
        case 'columnRemoved':
            return change.column.writtenIn === 'statement' ? removeStatement(sql, change.column.range, dialect) : removeTableItem(sql, change.column.range, dialect);
        case 'columnRenamed': {
            const table = tableHaving(schema, change.from);
            return table ? replaceColumnName(sql, schema, table, change.from, change.to.sql, dialect) : [];
        }
        case 'columnChanged':
            return [replaceColumn(change.from, change.to, tableHaving(schema, change.from), sql)];
        case 'constraintAdded': {
            const table = tableOf(change.table);
            const target = change.constraint.references && findTable(schema, change.constraint.references.table.key);
            const isLater = table !== undefined && target !== undefined && target.range.start > table.range.start;
            return isLater && dialect.grammar.canAddForeignKeys
                ? append(`ALTER TABLE ${table.name.sql} ADD ${change.constraint.definitionSql}`)
                : addKey(table, change.constraint.definitionSql);
        }
        case 'constraintRemoved':
            return removeKey(change.constraint.range, change.table, sql, dialect);
        case 'indexAdded':
            return change.index.writtenIn === 'statement' ? append(change.index.definitionSql) : addKey(tableOf(change.table), change.index.definitionSql);
        case 'indexRemoved':
            return removeKey(change.index.range, change.table, sql, dialect);
        case 'objectAdded':
            return append(change.object.sql);
        case 'objectRemoved':
            return removeStatement(sql, change.object.range, dialect);
        case 'objectChanged':
            return [{ from: change.from.range.start, to: change.from.range.end, insert: change.to.sql }];
        case 'unreadPartsChanged':
        case 'viewAffected':
        case 'constraintAffected':
        case 'indexAffected':
        case 'tableRebuilt':
            return [];
    }
}

const contains = (outer: TextRange, inner: TextRange) => outer.start <= inner.start && inner.end <= outer.end;

const tableHaving = (schema: Schema, column: Column) => schema.tables.find((table) => table.columns.some(({ range }) => range.start === column.range.start));

/** The column in the place it has in the other table: after the column that is before it there. */
function addColumn(column: Column, other: Table, table: Table | undefined, sql: string): TextEdit[] {
    if (!table) return [];
    const [first] = table.columns;
    const before = other.columns.slice(0, other.columns.indexOf(column)).toReversed();
    const previous = before.flatMap(({ key }) => table.columns.find((candidate) => candidate.key === key && candidate.writtenIn === 'table') ?? [])[0];
    if (!previous && first?.writtenIn === 'table') return insertFirstTableItem(sql, first.range, column.definitionSql).edits;
    return insertTableItem(sql, table, column.definitionSql, previous?.range ?? 'afterColumns').edits;
}

/** The new definition, followed by the keys and checks that are written on the column, which are changes of their own. */
function replaceColumn(from: Column, to: Column, table: Table | undefined, sql: string): TextEdit {
    const written = (table?.constraints ?? []).filter(({ writtenIn, range }) => writtenIn === 'column' && contains(from.range, range));
    const parts = [to.definitionWithoutConstraintsSql, ...written.map(({ range }) => sql.slice(range.start, range.end))];
    return { from: from.range.start, to: from.range.end, insert: parts.join(' ') };
}

function removeKey(range: TextRange, table: Table, sql: string, dialect: Dialect): TextEdit[] {
    if (!contains(table.bodyRange, range)) return removeStatement(sql, range, dialect);
    return table.columns.some((column) => contains(column.range, range)) ? removeColumnPart(sql, range) : removeTableItem(sql, range, dialect);
}

/** The table, and the statements that add to it. */
function removeTable(table: Table, sql: string, dialect: Dialect): TextEdit[] {
    const ranges = [table.range, ...[...table.columns, ...table.constraints, ...table.indexes].filter(({ writtenIn }) => writtenIn === 'statement').map(({ range }) => range)];
    const edits = ranges.flatMap((range) => removeStatement(sql, range, dialect)).toSorted((a, b) => a.from - b.from);
    return edits.filter((edit, index) => edits.findIndex(({ from }) => from === edit.from) === index);
}
