import type { SqlWords } from '../../schema/types';
import type { Grammar } from '../dialect';
import { splitType } from '../typeWords';

const TYPE_ALIASES: Record<string, string> = {
    integer: 'int',
    dec: 'decimal',
    'double precision': 'float',
    character: 'char',
    'character varying': 'varchar',
    'char varying': 'varchar',
    'national character': 'nchar',
    'national char': 'nchar',
    'national character varying': 'nvarchar',
    'national char varying': 'nvarchar',
    timestamp: 'rowversion',
};

function canonicalType(type: SqlWords): SqlWords {
    const { name: words, size } = splitType(type);
    const name = TYPE_ALIASES[words.join(' ')]?.split(' ') ?? words;
    if (name[0] !== 'decimal' && name[0] !== 'numeric') return [...name, ...size];
    const [, digits = '18', , decimals = '0'] = size;
    return [...name, '(', digits, ',', decimals === ')' ? '0' : decimals, ')'];
}

/** The file group everything is put on anyway. */
const DEFAULT_PLACE = /\b(?:on|textimage_on) primary\b ?/g;

export const grammar: Grammar = {
    columnClauseWords: new Set([
        ...['CONSTRAINT', 'NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN', 'REFERENCES', 'GENERATED', 'AS'],
        ...['IDENTITY', 'COLLATE', 'ROWGUIDCOL', 'SPARSE', 'FILESTREAM', 'MASKED', 'ENCRYPTED', 'HIDDEN', 'INDEX', 'WITH', 'ON'],
    ]),
    tableItemWords: new Set(['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK', 'INDEX', 'PERIOD']),
    columnsNeedType: true,
    keyQualifiers: new Set(['CLUSTERED', 'NONCLUSTERED']),
    canonicalKeyOptions: (kind, options) => {
        const usual = kind === 'primaryKey' ? 'clustered' : 'nonclustered';
        return withoutDefaultPlace(options).filter((word) => word !== usual);
    },
    canonicalAttribute: (attribute) => (attribute.length === 1 && attribute[0] === 'identity' ? ['identity', '(', '1', ',', '1', ')'] : attribute),
    addTakesList: true,
    canAddForeignKeys: true,
    canonicalType,
    canonicalTableOptions: withoutDefaultPlace,
    impliesNotNull: ({ attributes }) => attributes.some(([word]) => word === 'identity'),
    fillsItself: ({ generated, attributes }) => generated !== undefined || attributes.some(([word]) => word === 'identity'),
    keepsPrimaryKeyName: true,
    checksFollowRenames: false,
    // SQL Server refuses to drop a column for as long as anything stands on it.
    dropsWithColumns: () => false,
};

function withoutDefaultPlace(options: SqlWords): SqlWords {
    const text = options.join(' ');
    return DEFAULT_PLACE.test(text) ? text.replace(DEFAULT_PLACE, '').split(' ').filter((word) => word !== '') : options;
}
