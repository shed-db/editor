import type { Problem, Table, WrittenIn } from '../schema/types';
import { readColumn } from './columnReader';
import { readTableConstraint } from './constraintReader';
import { readTableIndex } from './indexReader';
import { takeQualifiedName, toSqlWords } from './names';
import { textIn, type ReadSource } from './readSource';
import type { Statement } from './statementSplitter';
import { rangeOf, splitAtCommas, TokenCursor } from './tokenCursor';
import type { Token } from './tokenizer';

export interface ReadTable {
    table: Table;
    problems: Problem[];
}

/**
 * Reads CREATE TABLE. Undefined when the statement makes a table some other way (AS SELECT, PARTITION OF) or a temporary
 * one: such a statement has no columns to draw and is kept as an object.
 */
export function readCreateTable(statement: Statement, source: ReadSource): ReadTable | undefined {
    const { naming, grammar } = source.dialect;
    const cursor = new TokenCursor(statement.tokens);
    if (!cursor.takeWords('CREATE')) return undefined;
    cursor.takeWords('UNLOGGED');
    if (!cursor.takeWords('TABLE')) return undefined;
    cursor.takeWords('IF', 'NOT', 'EXISTS');
    const nameStart = cursor.peek()?.start ?? statement.end;
    const name = takeQualifiedName(cursor, naming);
    const nameRange = { start: nameStart, end: cursor.peek(-1)!.end };
    const body = cursor.takeParentheses();
    if (!name || !body || cursor.isWord('AS', 'SELECT')) return undefined;

    const optionTokens = cursor.takeRest();
    const table: Table = {
        name,
        columns: [],
        constraints: [],
        indexes: [],
        unreadParts: [],
        options: grammar.canonicalTableOptions(toSqlWords(optionTokens, naming)),
        optionsSql: textIn(source, rangeOf(optionTokens)),
        createSql: statement.sql,
        nameRange,
        range: { start: statement.start, end: statement.end },
        bodyRange: body.range,
    };
    const problems: Problem[] = body.isClosed ? [] : [{ severity: 'error', message: `The definition of ${name.sql} has a parenthesis that is not closed.`, range: rangeOf(statement.tokens.slice(0, 3)) }];
    for (const item of splitAtCommas(body.inner)) problems.push(...addTableItem(table, item, source, 'table'));
    problems.push(...looseCommas(body.inner).map(({ start, end }): Problem => ({ severity: 'error', message: 'There is nothing between this comma and the next one, or the end of the table.', range: { start, end } })));
    return { table, problems };
}

/** The commas that are not between two items. Every database refuses them. */
function looseCommas(body: readonly Token[]): Token[] {
    const commas: Token[] = [];
    let depth = 0;
    body.forEach((token, index) => {
        if (token.kind !== 'symbol') return;
        if (token.value === '(') depth++;
        if (token.value === ')') depth--;
        const next = body[index + 1];
        if (token.value === ',' && depth === 0 && (next === undefined || (next.kind === 'symbol' && next.value === ','))) commas.push(token);
    });
    return commas;
}

/** Reads one item of a table definition into the table: a column, a constraint or an index. What it does not know is kept as it is. */
export function addTableItem(table: Table, item: readonly Token[], source: ReadSource, writtenIn: Exclude<WrittenIn, 'column'>): Problem[] {
    const range = rangeOf(item);
    const isColumn = !(item[0].kind === 'word' && source.dialect.grammar.tableItemWords.has(item[0].value));

    if (isColumn) {
        const read = readColumn(item, source, writtenIn);
        if (read) {
            if (table.columns.some((column) => column.key === read.column.key)) {
                return [{ severity: 'error', message: `${table.name.sql} has two columns named ${read.column.sql}.`, range }];
            }
            table.columns.push(read.column);
            table.constraints.push(...read.constraints);
            const isTypeMissing = read.column.typeSql === '' && !read.column.generated && source.dialect.grammar.columnsNeedType;
            return isTypeMissing ? [{ severity: 'error', message: `Column ${read.column.sql} has no type.`, range }] : [];
        }
    } else {
        const constraint = readTableConstraint(item, source, writtenIn);
        if (constraint) {
            table.constraints.push(constraint);
            return [];
        }
        const index = readTableIndex(item, source, writtenIn);
        if (index) {
            table.indexes.push(index);
            return [];
        }
    }

    const sql = textIn(source, range);
    table.unreadParts.push({ words: toSqlWords(item, source.dialect.naming), sql, range });
    return [{ severity: 'info', message: 'Shed keeps this part as you wrote it, and does not show it in the diagram.', range }];
}
