import type { Identifier, Index, IndexKind, QualifiedName, SqlWords } from '../schema/types';
import { takeQualifiers } from './constraintReader';
import { isName, takeIdentifier, takeQualifiedName, toIdentifier, toSqlWords } from './names';
import { textIn, type ReadSource } from './readSource';
import type { Statement } from './statementSplitter';
import { rangeOf, splitAtCommas, TokenCursor } from './tokenCursor';
import type { Token } from './tokenizer';

const INDEX_KINDS: Record<string, IndexKind> = { UNIQUE: 'unique', FULLTEXT: 'fulltext', SPATIAL: 'spatial' };

const takeKind = (cursor: TokenCursor): IndexKind => INDEX_KINDS[cursor.takeAnyWord('UNIQUE', 'FULLTEXT', 'SPATIAL') ?? ''] ?? 'plain';

/** Reads `KEY name (a, b)`, an index written inside a table. */
export function readTableIndex(item: readonly Token[], source: ReadSource, writtenIn: Index['writtenIn']): Index | undefined {
    const { naming } = source.dialect;
    const cursor = new TokenCursor(item);
    let kind = takeKind(cursor);
    if (!cursor.takeAnyWord('KEY', 'INDEX') && kind === 'plain') return undefined;
    const name = cursor.isWord('USING') ? undefined : takeIdentifier(cursor, naming);
    if (kind === 'plain') kind = takeKind(cursor);
    const qualifiers = takeQualifiers(cursor, source);
    return finishIndex(cursor, source, { kind, name, writtenIn, definitionSql: textIn(source, rangeOf(item)), range: rangeOf(item) }, qualifiers);
}

/** Reads `CREATE INDEX name ON table (a, b)`. */
export function readCreateIndex(statement: Statement, source: ReadSource): { table: QualifiedName; index: Index } | undefined {
    const { naming } = source.dialect;
    const cursor = new TokenCursor(statement.tokens);
    if (!cursor.takeWords('CREATE')) return undefined;
    const kind = takeKind(cursor);
    const qualifiers = takeQualifiers(cursor, source);
    if (!cursor.takeWords('INDEX')) return undefined;
    cursor.takeWords('CONCURRENTLY');
    cursor.takeWords('IF', 'NOT', 'EXISTS');

    // The schema of an index is that of its table, so only the last part is its name.
    let name: Identifier | undefined;
    if (!cursor.isWord('ON')) name = takeQualifiedName(cursor, naming);
    const method = takeMethod(cursor, source);
    if (!cursor.takeWords('ON')) return undefined;
    cursor.takeWords('ONLY');
    const table = takeQualifiedName(cursor, naming);
    const range = { start: statement.start, end: statement.end };
    const index = table && finishIndex(cursor, source, { kind, name, writtenIn: 'statement', definitionSql: statement.sql, range }, qualifiers, method);
    return index && { table, index };
}

function finishIndex(cursor: TokenCursor, source: ReadSource, start: Omit<Index, 'columns' | 'definition'>, qualifiers: SqlWords, methodBefore: SqlWords = []): Index | undefined {
    const { naming, grammar } = source.dialect;
    const method = [...methodBefore, ...takeMethod(cursor, source)];
    const list = cursor.takeParentheses();
    if (!list) return undefined;
    const parts = splitAtCommas(list.inner);
    const methodAfter = takeMethod(cursor, source);
    return {
        ...start,
        columns: parts.flatMap((part) => (part.length === 1 && isName(part[0]) ? [toIdentifier(part[0], naming).key] : [])),
        definition: [
            ...grammar.canonicalKeyOptions('index', qualifiers),
            ...method,
            ...methodAfter,
            '(',
            // ASC is how an index is ordered anyway.
            ...toSqlWords(list.inner, naming).filter((word) => word !== 'asc'),
            ')',
            ...toSqlWords(cursor.takeRest(), naming),
        ],
    };
}

/** `USING btree` is what an index is anyway, so it reads as nothing. */
function takeMethod(cursor: TokenCursor, source: ReadSource): SqlWords {
    if (!cursor.takeWords('USING')) return [];
    const method = cursor.next();
    return !method || method.value === 'BTREE' ? [] : ['using', ...toSqlWords([method], source.dialect.naming)];
}
