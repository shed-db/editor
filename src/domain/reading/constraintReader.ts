import type { Constraint, ForeignKeyTarget, SqlWords, WrittenIn } from '../schema/types';
import { isName, takeIdentifier, takeQualifiedName, toIdentifier, toSqlWords } from './names';
import { textIn, type ReadSource } from './readSource';
import { rangeOf, splitAtCommas, TokenCursor } from './tokenCursor';
import type { Token } from './tokenizer';

/** Reads a constraint written as an item of a table: `[CONSTRAINT name] PRIMARY KEY (id)`. Undefined when it is not one Shed knows. */
export function readTableConstraint(item: readonly Token[], source: ReadSource, writtenIn: WrittenIn): Constraint | undefined {
    const { naming, grammar } = source.dialect;
    const cursor = new TokenCursor(item);
    const range = rangeOf(item);
    let name = cursor.takeWords('CONSTRAINT') && !cursor.isWord('PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK') ? takeIdentifier(cursor, naming) : undefined;
    const base = { range, writtenIn, definitionSql: textIn(source, range) };

    if (cursor.takeWords('PRIMARY', 'KEY')) {
        const qualifiers = takeQualifiers(cursor, source);
        const columns = takeColumnList(cursor, source);
        if (!columns) return undefined;
        const options = grammar.canonicalKeyOptions('primaryKey', [...qualifiers, ...columns.details, ...takeWordsLeft(cursor, source)]);
        return { ...base, kind: 'primaryKey', name: grammar.keepsPrimaryKeyName ? name : undefined, columns: columns.keys, options };
    }

    if (cursor.takeWords('UNIQUE')) {
        cursor.takeAnyWord('KEY', 'INDEX');
        const nulls = cursor.isWord('NULLS') ? toSqlWords(cursor.takeUntil((token) => token.value === '('), naming) : [];
        const qualifiers = takeQualifiers(cursor, source);
        if (isName(cursor.peek())) name = takeIdentifier(cursor, naming);
        const columns = takeColumnList(cursor, source);
        if (!columns) return undefined;
        const options = grammar.canonicalKeyOptions('unique', [...nulls, ...qualifiers, ...columns.details, ...takeWordsLeft(cursor, source)]);
        return { ...base, kind: 'unique', name, columns: columns.keys, options };
    }

    if (cursor.takeWords('FOREIGN', 'KEY')) {
        if (isName(cursor.peek())) name ??= takeIdentifier(cursor, naming);
        const columns = takeColumnList(cursor, source);
        const references = takeReferences(cursor, source);
        if (!columns || !references) return undefined;
        return { ...base, kind: 'foreignKey', name, columns: columns.keys, references, options: grammar.canonicalKeyOptions('foreignKey', takeWordsLeft(cursor, source)) };
    }

    if (cursor.takeWords('CHECK')) {
        const condition = cursor.takeParentheses();
        if (!condition) return undefined;
        return { ...base, kind: 'check', name, columns: [], expression: toSqlWords(condition.inner, naming), options: grammar.canonicalKeyOptions('check', takeWordsLeft(cursor, source)) };
    }

    if (cursor.isWord('EXCLUDE')) {
        return { ...base, kind: 'exclude', name, columns: [], expression: takeWordsLeft(cursor, source), options: [] };
    }
    return undefined;
}

const takeWordsLeft = (cursor: TokenCursor, source: ReadSource): SqlWords => toSqlWords(cursor.takeRest(), source.dialect.naming);

/** Takes the words that say how a key or an index is kept, up to its name or its columns. */
export function takeQualifiers(cursor: TokenCursor, source: ReadSource): SqlWords {
    const { naming, grammar } = source.dialect;
    return toSqlWords(cursor.takeUntil((token) => token.kind !== 'word' || !grammar.keyQualifiers.has(token.value)), naming);
}

/** Takes `(a, b)`. `details` holds the list again when a part is more than a column: a prefix length, a direction. */
function takeColumnList(cursor: TokenCursor, source: ReadSource): { keys: string[]; details: SqlWords } | undefined {
    const { naming } = source.dialect;
    const list = cursor.takeParentheses();
    if (!list) return undefined;
    // ASC is how a column is ordered anyway.
    const inner = list.inner.filter(({ kind, value }) => kind !== 'word' || value !== 'ASC');
    const parts = splitAtCommas(inner);
    const keys = parts.flatMap(([first]) => (isName(first) ? [toIdentifier(first, naming).key] : []));
    return { keys, details: parts.some((part) => part.length > 1) ? toSqlWords(inner, naming) : [] };
}

/** Takes `REFERENCES other (id) ON DELETE CASCADE`. */
export function takeReferences(cursor: TokenCursor, source: ReadSource): ForeignKeyTarget | undefined {
    if (!cursor.takeWords('REFERENCES')) return undefined;
    const table = takeQualifiedName(cursor, source.dialect.naming);
    if (!table) return undefined;

    const target: ForeignKeyTarget = { table, columns: cursor.isSymbol('(') ? (takeColumnList(cursor, source)?.keys ?? []) : [] };
    for (;;) {
        if (cursor.takeWords('MATCH')) cursor.next();
        else if (cursor.takeWords('ON', 'DELETE')) target.onDelete = takeReferenceAction(cursor);
        else if (cursor.takeWords('ON', 'UPDATE')) target.onUpdate = takeReferenceAction(cursor);
        else return target;
    }
}

/** NO ACTION is what the database does anyway, so it reads as nothing. */
function takeReferenceAction(cursor: TokenCursor): string | undefined {
    if (cursor.takeWords('NO', 'ACTION')) return undefined;
    if (cursor.takeWords('SET', 'NULL')) return 'SET NULL';
    if (cursor.takeWords('SET', 'DEFAULT')) return 'SET DEFAULT';
    return cursor.takeAnyWord('CASCADE', 'RESTRICT');
}
