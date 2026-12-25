import type { SqlWords } from '../../schema/types';
import type { Grammar } from '../dialect';
import { splitType } from '../typeWords';

const TYPE_ALIASES: Record<string, string> = {
    integer: 'int',
    dec: 'decimal',
    numeric: 'decimal',
    fixed: 'decimal',
    'double precision': 'double',
    real: 'double',
    'character varying': 'varchar',
    character: 'char',
};

const INTEGER_TYPES = new Set(['tinyint', 'smallint', 'mediumint', 'int', 'bigint']);

/** Follows a type and is part of it: `int unsigned`. */
const TYPE_MODIFIERS = new Set(['unsigned', 'signed', 'zerofill']);

function canonicalType(type: SqlWords): SqlWords {
    const { name: allWords, size } = splitType(type);
    const words = allWords.filter((word) => !TYPE_MODIFIERS.has(word));
    const modifiers = allWords.filter((word) => TYPE_MODIFIERS.has(word) && word !== 'signed');
    if (words.length === 1 && (words[0] === 'bool' || words[0] === 'boolean')) return ['tinyint', '(', '1', ')'];

    const name = TYPE_ALIASES[words.join(' ')]?.split(' ') ?? words;
    // The width of an integer only says how it is shown, and MySQL 8 ignores it, except in tinyint(1), the boolean.
    const isShownWidth = INTEGER_TYPES.has(name[0]) && !(name[0] === 'tinyint' && size[1] === '1');
    return [...name, ...(isShownWidth ? [] : size), ...modifiers];
}

/** Leaves out `=`, commas, and the counter of AUTO_INCREMENT, which is data and not schema. */
function canonicalTableOptions(options: SqlWords): SqlWords {
    const words = options.filter((word) => word !== '=' && word !== ',');
    const counter = words.indexOf('auto_increment');
    return counter === -1 ? words : words.toSpliced(counter, 2);
}

export const grammar: Grammar = {
    columnClauseWords: new Set([
        ...['CONSTRAINT', 'NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'KEY', 'UNIQUE', 'CHECK', 'REFERENCES', 'GENERATED', 'AS'],
        ...['AUTO_INCREMENT', 'COMMENT', 'ON', 'COLLATE', 'CHARACTER', 'CHARSET', 'VISIBLE', 'INVISIBLE', 'COLUMN_FORMAT', 'STORAGE', 'SRID'],
    ]),
    tableItemWords: new Set(['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK', 'KEY', 'INDEX', 'FULLTEXT', 'SPATIAL', 'LIKE']),
    columnsNeedType: true,
    keyQualifiers: new Set(),
    canonicalKeyOptions: (_, options) => options,
    canonicalAttribute: (attribute) => attribute,
    addTakesList: false,
    canAddForeignKeys: true,
    canonicalType,
    canonicalTableOptions,
    impliesNotNull: () => false,
    fillsItself: ({ generated, attributes }) => generated !== undefined || attributes.some(([word]) => word === 'auto_increment'),
    keepsPrimaryKeyName: false,
    checksFollowRenames: false,
    inlineReferencesWarning: 'MySQL before version 9 ignores REFERENCES written on a column. Write FOREIGN KEY (...) REFERENCES ... on a line of its own.',

    /** MySQL takes a column out of its indexes, and drops an index that has none left. Foreign keys and checks stop the drop instead. */
    dropsWithColumns: (item, removedColumns) =>
        item.kind !== 'foreignKey' && item.kind !== 'check' && item.columns.length > 0 && item.columns.every((key) => removedColumns.includes(key)),
};
