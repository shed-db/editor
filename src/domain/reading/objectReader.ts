import type { SchemaObject } from '../schema/types';
import { takeQualifiedName, toSqlWords } from './names';
import { textIn, type ReadSource } from './readSource';
import type { Statement } from './statementSplitter';
import { rangeOf, TokenCursor } from './tokenCursor';

/** What CREATE can make, longest first so that MATERIALIZED VIEW is not read as VIEW. */
const OBJECT_KINDS = [
    ['MATERIALIZED', 'VIEW'],
    ['EVENT', 'TRIGGER'],
    ['PACKAGE', 'BODY'],
    ['TYPE', 'BODY'],
    ...['VIEW', 'TYPE', 'DOMAIN', 'FUNCTION', 'PROCEDURE', 'PROC', 'PACKAGE', 'SYNONYM', 'AGGREGATE', 'TRIGGER', 'EVENT', 'SEQUENCE', 'EXTENSION', 'SCHEMA'].map((kind) => [kind]),
    ...['POLICY', 'RULE', 'INDEX', 'TABLE', 'DATABASE', 'ROLE', 'USER', 'COLLATION', 'OPERATOR', 'CAST', 'STATISTICS', 'PUBLICATION', 'SERVER'].map((kind) => [kind]),
];

const LABEL_LENGTH = 60;

/** Reads any statement that is not about a table. It always gives an object: what Shed does not know, it keeps. */
export function readObject(statement: Statement, source: ReadSource, isBeforeTables: boolean): SchemaObject {
    const { naming } = source.dialect;
    const words = toSqlWords(statement.tokens, naming);
    const common = { words, sql: statement.sql, range: { start: statement.start, end: statement.end }, isBeforeTables };
    return { ...common, ...(readCreated(statement, source) ?? readComment(statement, source) ?? describeStatement(statement, words)) };
}

type Description = Pick<SchemaObject, 'kind' | 'label' | 'key' | 'nameSql' | 'onTableSql' | 'onTableKey' | 'isReplaceable'>;

function readCreated(statement: Statement, source: ReadSource): Description | undefined {
    const { naming } = source.dialect;
    const cursor = new TokenCursor(statement.tokens);
    if (!cursor.takeWords('CREATE')) return undefined;
    const isReplaceable = cursor.takeWords('OR', 'REPLACE') || cursor.takeWords('OR', 'ALTER');

    const kind = takeKind(cursor);
    if (!kind) return undefined;
    cursor.takeWords('IF', 'NOT', 'EXISTS');
    const name = takeQualifiedName(cursor, naming);
    if (!name) return undefined;

    const description: Description = { kind, label: name.name, key: `${kind} ${name.key}`, nameSql: name.sql, isReplaceable };
    if (kind === 'function' || kind === 'procedure') {
        // A function with other arguments is another function.
        const parameters = cursor.takeParentheses();
        return { ...description, key: `${description.key} (${toSqlWords(parameters?.inner ?? [], naming).join(' ')})` };
    }
    if (kind === 'trigger' || kind === 'policy') {
        cursor.takeUntil((token) => token.kind === 'word' && token.value === 'ON');
        cursor.takeWords('ON');
        const table = takeQualifiedName(cursor, naming);
        return { ...description, key: `${description.key} on ${table?.key}`, onTableSql: table?.sql, onTableKey: table?.key };
    }
    return description;
}

function takeKind(cursor: TokenCursor): string | undefined {
    // Words may come before the kind: CREATE DEFINER = root SQL SECURITY INVOKER VIEW.
    while (!cursor.isAtEnd) {
        const kind = OBJECT_KINDS.find((words) => cursor.takeWords(...words));
        if (kind) return kind[0] === 'PROC' ? 'procedure' : kind.join(' ').toLowerCase();
        if (cursor.isSymbol('(')) return undefined;
        cursor.next();
    }
    return undefined;
}

/** `COMMENT ON TABLE users IS '...'`: the comment is the same one when only its text changes. */
function readComment(statement: Statement, source: ReadSource): Description | undefined {
    const cursor = new TokenCursor(statement.tokens);
    if (!cursor.takeWords('COMMENT', 'ON')) return undefined;
    const target = cursor.takeUntil((token) => token.kind === 'word' && token.value === 'IS');
    const targetSql = textIn(source, rangeOf(target));
    return { kind: 'comment', label: targetSql, key: `comment ${toSqlWords(target, source.dialect.naming).join(' ')}`, nameSql: targetSql, isReplaceable: true };
}

function describeStatement(statement: Statement, words: readonly string[]): Description {
    const text = statement.sql.replace(/\s+/g, ' ');
    const label = text.length > LABEL_LENGTH ? `${text.slice(0, LABEL_LENGTH - 1)}…` : text;
    return { kind: 'statement', label, key: `statement ${words.join(' ')}`, nameSql: '', isReplaceable: false };
}
