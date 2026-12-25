import type { Constraint, Table } from '../../schema/types';
import type { DefaultNames } from '../dialect';

/** The names MySQL gives: the first column for a key, `orders_ibfk_1` for a foreign key, `items_chk_1` for a check. */
export const defaultNames: DefaultNames = {
    constraint: (table, constraint) => {
        if (constraint.kind === 'foreignKey') return `${table.name.name}_ibfk_${numberAmongUnnamed(table, constraint)}`;
        if (constraint.kind === 'check') return `${table.name.name}_chk_${numberAmongUnnamed(table, constraint)}`;
        return columnName(table, constraint.columns[0]);
    },
    index: (table, index) => columnName(table, index.columns[0]),
};

function numberAmongUnnamed(table: Table, constraint: Constraint): number {
    return table.constraints.filter((other) => other.kind === constraint.kind && !other.name).indexOf(constraint) + 1;
}

const columnName = (table: Table, key: string | undefined) => table.columns.find((column) => column.key === key)?.name ?? key ?? '';
