import type { SchemaChange } from '../../comparison/changes';
import type { Column, Table } from '../../schema/types';

/** SQLite can rename, add most columns, and make and drop indexes. Everything else about a table is fixed once it is made. */
export function needsRebuild(change: SchemaChange): boolean {
    switch (change.kind) {
        case 'columnAdded':
            return !canAddColumn(change.table, change.column);
        case 'columnChanged':
        case 'columnRemoved':
        case 'constraintAdded':
        case 'constraintRemoved':
        case 'tableOptionsChanged':
        case 'unreadPartsChanged':
            return true;
        default:
            return false;
    }
}

/** ADD COLUMN takes no key, no value that has to be worked out, and no column that would leave a row without a value. */
function canAddColumn(table: Table, column: Column): boolean {
    const constraints = table.constraints.filter(({ onColumn }) => onColumn === column.key);
    if (constraints.some(({ kind }) => kind === 'primaryKey' || kind === 'unique')) return false;
    if (column.generated) return !column.generated.includes('stored');
    if (!column.default) return column.isNullable;
    const refersToRows = constraints.some(({ kind }) => kind === 'foreignKey');
    return !refersToRows && !column.default.some((word) => word === '(' || word.startsWith('current_'));
}
