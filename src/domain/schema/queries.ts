import type { Column, Constraint, QualifiedName, Schema, Table } from './types';

/** Questions about a schema that more than one part of the editor asks. */

/** The name as people say it, with its schema unless that is the default one. */
export const displayName = ({ schemaName, name }: QualifiedName): string => (schemaName ? `${schemaName}.${name}` : name);

export const findTable = (schema: Pick<Schema, 'tables'>, key: string): Table | undefined => schema.tables.find((table) => table.name.key === key);

export const findColumn = (table: Table, key: string): Column | undefined => table.columns.find((column) => column.key === key);

export const primaryKeyOf = (table: Table): Constraint | undefined => table.constraints.find((constraint) => constraint.kind === 'primaryKey');

export const foreignKeysOf = (table: Table): Constraint[] => table.constraints.filter((constraint) => constraint.kind === 'foreignKey');

/** The columns a foreign key points at. When the script leaves them out, the primary key of the other table is meant. */
export function targetColumnsOf(schema: Schema, foreignKey: Constraint): readonly string[] {
    const target = foreignKey.references;
    if (!target) return [];
    if (target.columns.length > 0) return target.columns;
    const table = findTable(schema, target.table.key);
    return (table && primaryKeyOf(table)?.columns) ?? [];
}

/** True when no two rows can have the same values in these columns. */
export function isUniqueTogether(table: Table, columns: readonly string[]): boolean {
    const isSameSet = (other: readonly string[]) => other.length === columns.length && other.every((key) => columns.includes(key));
    return (
        table.constraints.some((constraint) => (constraint.kind === 'primaryKey' || constraint.kind === 'unique') && isSameSet(constraint.columns)) ||
        table.indexes.some((index) => index.kind === 'unique' && !index.definition.includes('where') && isSameSet(index.columns))
    );
}
