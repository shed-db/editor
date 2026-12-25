import { step, todoStep, type MigrationPhase, type MigrationStep } from '../../migration/migrationStep';
import type { Column, Constraint, Table } from '../../schema/types';

/**
 * Dropping constraints. SQL Server gives one without a name a name of its own that nobody can guess (`UQ__users__AB6E61641A2B`),
 * so such a one is looked up by what it is on at the moment it is dropped.
 */

const text = (value: string) => `N'${value.replaceAll("'", "''")}'`;

export function dropConstraint(table: Table, constraint: Constraint): MigrationStep {
    const phase = constraint.kind === 'foreignKey' ? 'dropForeignKeys' : 'dropKeys';
    if (constraint.name) return step(phase, `ALTER TABLE ${table.name.sql} DROP CONSTRAINT ${constraint.name.sql};`);
    const query = lookup(table, constraint);
    if (!query) return todoStep(phase, `Your SQL does not name this check on ${table.name.sql}, so drop it by the name SQL Server gave it:\n${constraint.definitionSql}`);
    return dropByLookup(phase, table.name.sql, [constraint.kind, table.name.name, ...constraint.columns, constraint.onColumn ?? ''], query);
}

export function dropDefault(phase: MigrationPhase, table: Table, column: Column): MigrationStep {
    if (column.defaultName) return step(phase, `ALTER TABLE ${table.name.sql} DROP CONSTRAINT ${column.defaultName.sql};`);
    const query = `SELECT name FROM sys.default_constraints WHERE parent_object_id = OBJECT_ID(${text(table.name.sql)}) AND COL_NAME(parent_object_id, parent_column_id) = ${text(column.name)}`;
    return dropByLookup(phase, table.name.sql, ['default', table.name.name, column.name], query);
}

/** One statement without a semicolon inside, so whatever runs the script one statement at a time keeps it whole. */
function dropByLookup(phase: MigrationPhase, tableSql: string, about: string[], query: string): MigrationStep {
    const variable = `@${about.join('_').replace(/\W/g, '_')}`;
    return step(phase, `DECLARE ${variable} nvarchar(max) = ${text(`ALTER TABLE ${tableSql} DROP CONSTRAINT `)} + QUOTENAME((\n    ${query}\n))\nEXEC (${variable});`);
}

function lookup(table: Table, constraint: Constraint): string | undefined {
    const tableId = `OBJECT_ID(${text(table.name.sql)})`;
    const names = text(constraint.columns.map((key) => table.columns.find((column) => column.key === key)?.name ?? key).join());
    switch (constraint.kind) {
        case 'primaryKey':
            return `SELECT name FROM sys.key_constraints WHERE type = 'PK' AND parent_object_id = ${tableId}`;
        case 'unique':
            return (
                `SELECT TOP 1 k.name FROM sys.key_constraints k WHERE k.type = 'UQ' AND k.parent_object_id = ${tableId} AND ${names} = (\n` +
                `        SELECT STRING_AGG(COL_NAME(c.object_id, c.column_id), ',') WITHIN GROUP (ORDER BY c.key_ordinal)\n` +
                `        FROM sys.index_columns c WHERE c.object_id = k.parent_object_id AND c.index_id = k.unique_index_id)`
            );
        case 'foreignKey':
            return (
                `SELECT TOP 1 f.name FROM sys.foreign_keys f WHERE f.parent_object_id = ${tableId} AND f.referenced_object_id = OBJECT_ID(${text(constraint.references!.table.sql)}) AND ${names} = (\n` +
                `        SELECT STRING_AGG(COL_NAME(c.parent_object_id, c.parent_column_id), ',') WITHIN GROUP (ORDER BY c.constraint_column_id)\n` +
                `        FROM sys.foreign_key_columns c WHERE c.constraint_object_id = f.object_id)`
            );
        case 'check': {
            const column = table.columns.find(({ key }) => key === constraint.onColumn);
            const isOnlyOne = table.constraints.filter(({ kind, name, onColumn }) => kind === 'check' && !name && onColumn === constraint.onColumn).length === 1;
            const place = column ? `COL_NAME(parent_object_id, parent_column_id) = ${text(column.name)}` : 'parent_column_id = 0';
            return isOnlyOne ? `SELECT name FROM sys.check_constraints WHERE parent_object_id = ${tableId} AND ${place} AND is_system_named = 1` : undefined;
        }
        case 'exclude':
            return undefined;
    }
}
