import { nameWord } from '../../reading/names';
import type { SqlWords } from '../../schema/types';
import type { Grammar } from '../dialect';
import { splitType } from '../typeWords';

const TYPE_ALIASES: Record<string, string> = {
    int: 'integer',
    int4: 'integer',
    int8: 'bigint',
    int2: 'smallint',
    float4: 'real',
    float8: 'double precision',
    bool: 'boolean',
    varchar: 'character varying',
    char: 'character',
    decimal: 'numeric',
    timestamptz: 'timestamp with time zone',
    'timestamp without time zone': 'timestamp',
    timetz: 'time with time zone',
    'time without time zone': 'time',
    varbit: 'bit varying',
    serial4: 'serial',
    serial8: 'bigserial',
    serial2: 'smallserial',
};

export const SERIAL_TYPES = new Set(['serial', 'bigserial', 'smallserial']);

function canonicalType(type: SqlWords): SqlWords {
    const { name, size, suffix } = splitType(type);
    return [...(TYPE_ALIASES[name.join(' ')]?.split(' ') ?? name), ...size, ...suffix];
}

export const grammar: Grammar = {
    columnClauseWords: new Set([
        ...['CONSTRAINT', 'NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'UNIQUE', 'CHECK', 'REFERENCES', 'GENERATED'],
        ...['COLLATE', 'STORAGE', 'COMPRESSION', 'DEFERRABLE', 'INITIALLY'],
    ]),
    tableItemWords: new Set(['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK', 'EXCLUDE', 'LIKE']),
    columnsNeedType: true,
    keyQualifiers: new Set(),
    canonicalKeyOptions: (_, options) => options,
    canonicalAttribute: (attribute) => attribute,
    addTakesList: false,
    canAddForeignKeys: true,
    canonicalType,
    canonicalTableOptions: (options) => options,
    impliesNotNull: ({ type, generated }) => SERIAL_TYPES.has(type[0]) || (generated?.includes('identity') ?? false),
    fillsItself: ({ type, generated }) => SERIAL_TYPES.has(type[0]) || generated !== undefined,
    keepsPrimaryKeyName: true,
    checksFollowRenames: true,

    /** PostgreSQL drops every constraint and index that uses the column in any way. */
    dropsWithColumns: (item, removedColumns) => {
        const words = 'definition' in item ? item.definition : (item.expression ?? []);
        return removedColumns.some((key) => item.columns.includes(key) || words.includes(nameWord(key)));
    },
};
