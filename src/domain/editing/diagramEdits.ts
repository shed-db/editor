import type { Dialect } from '../dialects/dialect';
import { isName } from '../reading/names';
import { tokenize } from '../reading/tokenizer';
import { findColumn, findTable } from '../schema/queries';
import type { Schema } from '../schema/types';
import type { SchemaEdit } from './schemaEdit';
import { appendStatement, insertTableItem } from './textInsertion';

/** What can be done on the diagram. Each one gives the change to the SQL, or undefined when the tables it is about are gone. */

const NEW_TABLE_NAME = 'new_table';

export function addTable(sql: string, schema: Schema, dialect: Dialect): SchemaEdit {
    let name = NEW_TABLE_NAME;
    for (let number = 2; findTable(schema, name); number++) name = `${NEW_TABLE_NAME}_${number}`;
    const opening = 'CREATE TABLE ';
    const edit = appendStatement(sql, `${opening}${name} (\n    ${dialect.newIdColumn}\n)`, dialect);
    // The name is what the user changes first.
    const start = edit.select.start + opening.length;
    return { ...edit, select: { start, end: start + name.length } };
}

/** Adds a column from its definition: a name and a type, and whatever else SQL allows after them. */
export function addColumn(sql: string, schema: Schema, tableKey: string, definition: string, dialect: Dialect): SchemaEdit | undefined {
    const table = findTable(schema, tableKey);
    const [name, type] = tokenize(definition, dialect.lexicalRules).tokens;
    if (!table || !isName(name) || !type) return undefined;
    const nameSql = name.kind === 'quotedName' ? name.text : dialect.naming.write(dialect.naming.foldUnquoted(name.text));
    return insertTableItem(sql, table, `${nameSql} ${definition.slice(name.end).trim()}`, 'afterColumns');
}

export interface NewForeignKey {
    from: { tableId: string; columnKey: string };
    to: { tableId: string; columnKey: string };
}

export function addForeignKey(sql: string, schema: Schema, { from, to }: NewForeignKey, dialect: Dialect): SchemaEdit | undefined {
    const table = findTable(schema, from.tableId);
    const target = findTable(schema, to.tableId);
    const column = table && findColumn(table, from.columnKey);
    const targetColumn = target && findColumn(target, to.columnKey);
    if (!column || !targetColumn) return undefined;

    const definition = `FOREIGN KEY (${column.sql}) REFERENCES ${target.name.sql} (${targetColumn.sql})`;
    // A script runs from the top, so a table cannot refer to one that is created further down.
    return target.range.start <= table.range.start || !dialect.grammar.canAddForeignKeys
        ? insertTableItem(sql, table, definition, 'atEnd')
        : appendStatement(sql, `ALTER TABLE ${table.name.sql} ADD ${definition}`, dialect);
}
