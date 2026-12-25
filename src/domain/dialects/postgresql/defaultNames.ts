import { nameWord } from '../../reading/names';
import type { Constraint } from '../../schema/types';
import type { DefaultNames } from '../dialect';

/** The names PostgreSQL gives: `users_pkey`, `users_email_key`, `orders_user_id_fkey`, `items_price_check`. */
export const defaultNames: DefaultNames = {
    constraint: (table, constraint) => {
        const tableName = table.name.name;
        switch (constraint.kind) {
            case 'primaryKey':
                return `${tableName}_pkey`;
            case 'unique':
                return [tableName, ...constraint.columns, 'key'].join('_');
            case 'foreignKey':
                return [tableName, ...constraint.columns, 'fkey'].join('_');
            case 'check': {
                const used = table.columns.filter((column) => constraint.expression?.includes(nameWord(column.key)));
                return used.length === 1 ? `${tableName}_${used[0].name}_check` : `${tableName}_check`;
            }
            case 'exclude':
                return `${tableName}_${excludedColumns(constraint).join('_')}_excl`;
        }
    },
    index: (table, index) => [table.name.name, ...index.columns, 'idx'].join('_'),
};

/** The columns of `EXCLUDE USING gist (room WITH =, during WITH &&)`: the words before each WITH. */
const excludedColumns = ({ expression = [] }: Constraint): string[] => expression.filter((_, index) => expression[index + 1] === 'with');
