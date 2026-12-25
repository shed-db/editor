import { primaryKeyOf } from '../../schema/queries';
import type { Grammar } from '../dialect';

export const grammar: Grammar = {
    columnClauseWords: new Set([
        ...['CONSTRAINT', 'NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'UNIQUE', 'CHECK', 'REFERENCES', 'GENERATED', 'AS'],
        ...['AUTOINCREMENT', 'COLLATE', 'ON'],
    ]),
    tableItemWords: new Set(['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK']),
    columnsNeedType: false,
    keyQualifiers: new Set(['ASC', 'DESC']),
    canonicalKeyOptions: (_, options) => options.filter((word) => word !== 'asc'),
    canonicalAttribute: (attribute) => attribute,
    addTakesList: false,
    canAddForeignKeys: false,
    // SQLite keeps the type as it is written, and only `integer` makes a primary key count, so no two spellings are one.
    canonicalType: (type) => type,
    canonicalTableOptions: (options) => options.filter((word) => word !== ','),
    impliesNotNull: () => false,
    // An integer that is the primary key by itself is the id of the row, which SQLite hands out.
    fillsItself: ({ generated, type, key }, table) => generated !== undefined || (type.join(' ') === 'integer' && primaryKeyOf(table)?.columns.join() === key),
    keepsPrimaryKeyName: true,
    checksFollowRenames: true,
    // A column only goes when its table is made again, and then everything on it goes along.
    dropsWithColumns: () => true,
};
