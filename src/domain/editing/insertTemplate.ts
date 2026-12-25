import type { Dialect } from '../dialects/dialect';
import type { Column, Table } from '../schema/types';
import { appendStatement } from './textInsertion';
import type { SchemaEdit } from './schemaEdit';

/** Adds an INSERT for one row of the table to a script, with a value to fill in for every column that does not fill itself. */
export function addInsert(sql: string, table: Table, dialect: Dialect): SchemaEdit {
    const columns = table.columns.filter((column) => !dialect.grammar.fillsItself(column, table));
    const names = columns.map((column) => column.sql).join(', ');
    return appendStatement(sql, `INSERT INTO ${table.name.sql} (${names}) VALUES\n    (${columns.map(emptyValue).join(', ')})`, dialect);
}

const emptyValue = ({ isNullable }: Column): string => (isNullable ? 'NULL' : "''");
