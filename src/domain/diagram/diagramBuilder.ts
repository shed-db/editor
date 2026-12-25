import { findColumn, findTable, foreignKeysOf, isUniqueTogether, primaryKeyOf, targetColumnsOf } from '../schema/queries';
import type { Schema, Table } from '../schema/types';
import type { Diagram, DiagramRelation, DiagramTable } from './types';

export function buildDiagram(schema: Schema): Diagram {
    return { tables: schema.tables.map(drawTable), relations: schema.tables.flatMap((table) => drawRelations(schema, table)) };
}

function drawTable(table: Table): DiagramTable {
    const foreignKeyColumns = new Set(foreignKeysOf(table).flatMap((foreignKey) => foreignKey.columns));
    const primaryKeyColumns = primaryKeyOf(table)?.columns ?? [];
    return {
        id: table.name.key,
        title: table.name.schemaName ? `${table.name.schemaName}.${table.name.name}` : table.name.name,
        range: table.range,
        columns: table.columns.map((column) => ({
            key: column.key,
            name: column.name,
            type: column.typeSql,
            isNullable: column.isNullable,
            isPrimaryKey: primaryKeyColumns.includes(column.key),
            isForeignKey: foreignKeyColumns.has(column.key),
            isUnique: isUniqueTogether(table, [column.key]),
            range: column.range,
        })),
    };
}

/** A foreign key is drawn when both of its ends are in the schema. The problems say what is wrong with the others. */
function drawRelations(schema: Schema, table: Table): DiagramRelation[] {
    return foreignKeysOf(table).flatMap((foreignKey, index) => {
        const target = findTable(schema, foreignKey.references!.table.key);
        const [fromColumn] = foreignKey.columns;
        const [toColumn] = targetColumnsOf(schema, foreignKey);
        if (!target || !findColumn(table, fromColumn) || !findColumn(target, toColumn)) return [];
        return [
            {
                id: `${table.name.key}/${foreignKey.columns.join(',')}/${index}`,
                from: { tableId: table.name.key, columnKey: fromColumn },
                to: { tableId: target.name.key, columnKey: toColumn },
                columnCount: foreignKey.columns.length,
                isOneToOne: isUniqueTogether(table, foreignKey.columns),
                range: foreignKey.range,
            },
        ];
    });
}
