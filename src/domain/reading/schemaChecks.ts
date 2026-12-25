import type { Dialect } from '../dialects/dialect';
import { findColumn, findTable, foreignKeysOf, primaryKeyOf } from '../schema/queries';
import type { Problem, Schema, Table } from '../schema/types';

/**
 * What can be seen to be wrong from the script alone. Whether the database accepts the script is for the database to say:
 * nothing here stops the user, and syntax Shed does not know is not a problem.
 */
export function checkSchema(schema: Schema, dialect: Dialect): Problem[] {
    return schema.tables.flatMap((table) => [...checkColumnsExist(table), ...checkForeignKeys(schema, table, dialect)]);
}

function checkColumnsExist(table: Table): Problem[] {
    return [...table.constraints, ...table.indexes].flatMap((item) =>
        item.columns
            .filter((key) => !findColumn(table, key))
            .map((key): Problem => ({ severity: 'error', message: `${table.name.sql} has no column "${key}".`, range: item.range }))
    );
}

function checkForeignKeys(schema: Schema, table: Table, dialect: Dialect): Problem[] {
    return foreignKeysOf(table).flatMap((foreignKey): Problem[] => {
        const { range } = foreignKey;
        const { table: target, columns } = foreignKey.references!;
        const inlineWarning: Problem[] =
            foreignKey.writtenIn === 'column' && dialect.grammar.inlineReferencesWarning
                ? [{ severity: 'warning', message: dialect.grammar.inlineReferencesWarning, range }]
                : [];

        const targetTable = findTable(schema, target.key);
        if (!targetTable) return [...inlineWarning, { severity: 'warning', message: `There is no table ${target.sql} in this schema.`, range }];
        if (columns.length === 0 && !primaryKeyOf(targetTable)) {
            return [...inlineWarning, { severity: 'error', message: `${target.sql} has no primary key, so the reference has to name a column.`, range }];
        }
        const missing = columns.filter((key) => !findColumn(targetTable, key));
        return [...inlineWarning, ...missing.map((key): Problem => ({ severity: 'error', message: `${target.sql} has no column "${key}".`, range }))];
    });
}
