import type { SqlWords } from '../../schema/types';
import type { Grammar } from '../dialect';
import { splitType } from '../typeWords';

const TYPE_ALIASES: Record<string, string> = {
    varchar: 'varchar2',
    'character varying': 'varchar2',
    'char varying': 'varchar2',
    character: 'char',
    'national character': 'nchar',
    'national char': 'nchar',
    'national character varying': 'nvarchar2',
    'national char varying': 'nvarchar2',
    'nchar varying': 'nvarchar2',
    numeric: 'number',
    decimal: 'number',
    dec: 'number',
};

const WHOLE_NUMBERS = new Set(['integer', 'int', 'smallint']);

function canonicalType(type: SqlWords): SqlWords {
    const { name: words, size } = splitType(type);
    if (words.length === 1 && WHOLE_NUMBERS.has(words[0])) return ['number', '(', '38', ')'];
    const name = TYPE_ALIASES[words.join(' ')]?.split(' ') ?? words;
    // A length is in bytes, and a number has no decimals, unless it says so.
    const [open, digits, comma, decimals] = size;
    if (comma === 'byte' || (name[0] === 'number' && comma === ',' && decimals === '0')) return [...name, open, digits, ')'];
    return [...name, ...size];
}

/** What is so without saying it: a constraint is in force and is true for the rows that are there. */
const USUAL_STATE = new Set(['enable', 'validate']);

export const grammar: Grammar = {
    columnClauseWords: new Set([
        ...['CONSTRAINT', 'NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'UNIQUE', 'CHECK', 'REFERENCES', 'GENERATED', 'AS'],
        ...['VISIBLE', 'INVISIBLE', 'COLLATE', 'ENCRYPT', 'ENABLE', 'DISABLE', 'VALIDATE', 'NOVALIDATE', 'USING'],
    ]),
    tableItemWords: new Set(['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK', 'SUPPLEMENTAL', 'PERIOD']),
    columnsNeedType: true,
    keyQualifiers: new Set(['ENABLE', 'DISABLE', 'VALIDATE', 'NOVALIDATE', 'BITMAP']),
    canonicalKeyOptions: (_, options) => options.filter((word) => !USUAL_STATE.has(word)),
    canonicalAttribute: (attribute) => attribute.filter((word) => !USUAL_STATE.has(word)),
    addTakesList: false,
    canAddForeignKeys: true,
    canonicalType,
    canonicalTableOptions: (options) => options,
    impliesNotNull: ({ generated }) => generated?.includes('identity') ?? false,
    fillsItself: ({ generated }) => generated !== undefined,
    keepsPrimaryKeyName: true,
    checksFollowRenames: true,

    /** Oracle drops what stands on that column alone, and refuses while something stands on it and on another. */
    dropsWithColumns: (item, removedColumns) => {
        if (item.kind === 'check') return 'onColumn' in item && item.onColumn !== undefined && removedColumns.includes(item.onColumn);
        return item.columns.length > 0 && item.columns.every((key) => removedColumns.includes(key));
    },
};
