import { tokenize, type Token } from '../../reading/tokenizer';
import type { Constraint, Index, SqlWords } from '../../schema/types';
import type { DatabaseCatalog, RunQuery } from '../dialect';
import { lexicalRules } from './lexicalRules';
import { naming } from './naming';

const OBJECT_KINDS = new Set(['view', 'trigger', 'function', 'procedure', 'event']);

const NUMBER_TYPES: Record<string, string> = {
    ...Object.fromEntries(['tinyint', 'smallint', 'mediumint', 'int', 'bigint'].map((type) => [type, '^[+-]?[0-9]+$'])),
    ...Object.fromEntries(['decimal', 'float', 'double'].map((type) => [type, '^[+-]?[0-9]+([.][0-9]+)?([eE][+-]?[0-9]+)?$'])),
};

/** MySQL writes a table out as a statement when it is asked to: SHOW CREATE TABLE. */
export const catalog: DatabaseCatalog = {
    readScript: async (query) => {
        const [[database]] = await query('SELECT DATABASE()');
        const tables = await show(query, 'TABLE', "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY CREATE_TIME, TABLE_NAME", 1);
        const objects = [
            ...(await show(query, 'FUNCTION', routines('FUNCTION'), 2)),
            ...(await show(query, 'PROCEDURE', routines('PROCEDURE'), 2)),
            ...(await show(query, 'VIEW', 'SELECT TABLE_NAME FROM information_schema.VIEWS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME', 1)),
            ...(await show(query, 'TRIGGER', 'SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() ORDER BY ACTION_ORDER, TRIGGER_NAME', 2)),
            ...(await show(query, 'EVENT', 'SELECT EVENT_NAME FROM information_schema.EVENTS WHERE EVENT_SCHEMA = DATABASE() ORDER BY EVENT_NAME', 3)),
        ];
        const statements = [...inOrderOfReferences(tables), ...objects].map((sql) => `${asWritten(sql, String(database)).replace(/;$/, '')};\n`);
        return statements.join('\n');
    },
    readsObject: ({ kind }) => OBJECT_KINDS.has(kind),
    plainExpression: (words) => withoutDefaultWords(words).filter((word) => !/^_(?:utf8mb[34]|utf8|latin1|ascii|binary)$/.test(word)).map(withoutEscapedQuotes),
    plainKeys: ({ constraints, indexes }) => ({
        constraints: constraints.filter(({ kind }) => kind !== 'unique'),
        indexes: [...indexes, ...constraints.filter(({ kind }) => kind === 'unique').map(uniqueIndex)],
    }),
    // A foreign key needs an index, and MySQL makes one with the name of the key, or of its first column, when there is none.
    isImpliedIndex: (index, { constraints }) =>
        constraints.some(({ kind, name, columns }) => kind === 'foreignKey' && index.columns.join() === columns.join() && [name?.key, columns[0]].includes(index.name?.key)),
    writesAllOptions: true,
    hasTransactionalDdl: false,
    rowRules: {
        lengthOf: (column) => `char_length(${column})`,
        doesNotConvert: (column, [type]) => NUMBER_TYPES[type] && `CAST(${column} AS CHAR) NOT REGEXP '${NUMBER_TYPES[type]}'`,
        uniqueCountsNulls: false,
        fillsRequiredColumns: true,
    },
};

const routines = (type: string) => `SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE() AND ROUTINE_TYPE = '${type}' ORDER BY ROUTINE_NAME`;

/** Asks for the statement of everything the query names. It is in another column for each kind, and empty for who may not see it. */
async function show(query: RunQuery, kind: string, namesQuery: string, column: number): Promise<string[]> {
    const statements: string[] = [];
    for (const [name] of await query(namesQuery)) {
        const [row] = await query(`SHOW CREATE ${kind} \`${String(name).replaceAll('`', '``')}\``);
        if (typeof row?.[column] === 'string') statements.push(row[column]);
    }
    return statements;
}

/** A table after the ones it refers to. In a circle, one of them has to come first; it then fails to run and is still read right. */
function inOrderOfReferences(statements: string[]): string[] {
    const nameOf = (sql: string) => /^CREATE TABLE (`(?:[^`]|``)*`)/.exec(sql)?.[1] ?? '';
    const ordered: string[] = [];
    const visit = (sql: string, path: readonly string[]) => {
        if (ordered.includes(sql) || path.includes(sql)) return;
        for (const other of statements) if (other !== sql && sql.includes(`REFERENCES ${nameOf(other)} (`)) visit(other, [...path, sql]);
        ordered.push(sql);
    };
    statements.forEach((sql) => visit(sql, []));
    return ordered;
}

/** Leaves out what a person would not write: the user who made it, the database it is in, a counter, and quotes that are not needed. */
function asWritten(sql: string, database: string): string {
    const { tokens } = tokenize(sql, lexicalRules);
    const [from, isCreate] = [tokens.findIndex(({ value }) => value === 'DEFINER'), tokens[0]?.value === 'CREATE'];
    const skipped = new Set<Token>();
    const skip = (at: number, count: number) => tokens.slice(at, at + count).forEach((token) => skipped.add(token));
    // DEFINER = `root`@`localhost`
    if (isCreate && from !== -1 && from < 6) skip(from, 5);
    tokens.forEach((token, at) => {
        const [next, afterNext] = [tokens[at + 1], tokens[at + 2]];
        if (token.kind === 'quotedName' && token.value === database && next?.value === '.') skip(at, 2);
        if (at < 12 && token.value === 'ALGORITHM' && afterNext?.value === 'UNDEFINED') skip(at, 3);
        if (at < 12 && token.value === 'SQL' && next?.value === 'SECURITY' && afterNext?.value === 'DEFINER') skip(at, 3);
        if (token.value === 'AUTO_INCREMENT' && next?.value === '=') skip(at, 3);
    });

    let [text, end] = ['', 0];
    for (const token of tokens) {
        const space = sql.slice(end, token.start);
        end = token.end;
        if (skipped.has(token)) continue;
        text += (text === '' ? '' : space) + (token.kind === 'quotedName' ? naming.write(token.value) : token.text);
    }
    return text;
}

/** `generated always as (a * 2) virtual` as `as (a * 2)`, which says the same. */
function withoutDefaultWords(words: SqlWords): SqlWords {
    const start = words[0] === 'generated' && words[1] === 'always' ? 2 : 0;
    return words.slice(start, words.at(-1) === 'virtual' ? -1 : undefined);
}

/** `\'a\'`, as a string inside a check is written out, is `'a'`. A quote in it can be written as `\'` and as `''`. */
const withoutEscapedQuotes = (word: string): string =>
    word.replace(/^\\?'(.*?)\\?'$/s, (_, text: string) => `'${text.replace(/\\(.)/gs, (escaped: string, character: string) => (character === "'" ? "''" : escaped))}'`);

/** To MySQL a unique constraint is an index that takes each value once. */
function uniqueIndex({ name, columns, definitionSql, writtenIn, onColumn, range, options }: Constraint): Index {
    const parts: SqlWords = columns.flatMap((column, index) => (index === 0 ? [column] : [',', column]));
    const definition = options.length > 0 ? options : ['(', ...parts, ')'];
    const sql = definitionSql.replace(/^CONSTRAINT\s+(\S+)\s+UNIQUE(?:\s+(?:KEY|INDEX))?/i, 'UNIQUE KEY $1');
    return { kind: 'unique', name, columns, definition, definitionSql: sql, writtenIn, onColumn, range };
}

