import type { Problem, Table } from '../schema/types';
import { takeIdentifier, takeQualifiedName, toSqlWords } from './names';
import { textIn, type ReadSource } from './readSource';
import type { Statement } from './statementSplitter';
import { addTableItem } from './tableReader';
import { rangeOf, splitAtCommas, TokenCursor } from './tokenCursor';
import type { Token } from './tokenizer';

/**
 * Reads `ALTER TABLE ... ADD ...` into the table it is about: dumps write keys and constraints that way. Undefined, with
 * nothing changed, when the statement does anything else as well; it is then kept as an object.
 */
export function readAlterTable(statement: Statement, tables: readonly Table[], source: ReadSource): Problem[] | undefined {
    const cursor = new TokenCursor(statement.tokens);
    if (!cursor.takeWords('ALTER', 'TABLE')) return undefined;
    cursor.takeWords('IF', 'EXISTS');
    cursor.takeWords('ONLY');
    const name = takeQualifiedName(cursor, source.dialect.naming);
    const table = tables.find((candidate) => candidate.name.key === name?.key);
    if (!table) return undefined;

    // `WITH CHECK ADD CONSTRAINT`: the rows are checked, which is what happens anyway.
    cursor.takeWords('WITH', 'CHECK');

    const items = readAddedItems(cursor.takeRest(), source.dialect.grammar.addTakesList);
    if (!items) return undefined;
    return items.flatMap((item) => (addDefault(table, item, source) ? [] : addTableItem(table, item, source, 'statement')));
}

/** What each `ADD [COLUMN] ...` adds, as it would be written in the table. Undefined when an action does something else. */
function readAddedItems(tokens: Token[], isOneAddEnough: boolean): (readonly Token[])[] | undefined {
    const items: (readonly Token[])[] = [];
    for (const action of splitAtCommas(tokens)) {
        const cursor = new TokenCursor(action);
        if (!cursor.takeWords('ADD') && !(isOneAddEnough && items.length > 0)) return undefined;
        if (cursor.takeWords('COLUMN')) cursor.takeWords('IF', 'NOT', 'EXISTS');
        const list = cursor.takeParentheses();
        if (list) items.push(...splitAtCommas(list.inner));
        else if (cursor.isAtEnd) return undefined;
        else items.push(cursor.takeRest());
    }
    return items.length > 0 ? items : undefined;
}

/** Reads `[CONSTRAINT name] DEFAULT 0 FOR amount`, the way SQL Server gives a default to a column that is there. */
function addDefault(table: Table, item: readonly Token[], source: ReadSource): boolean {
    const { naming } = source.dialect;
    const cursor = new TokenCursor(item);
    const name = cursor.takeWords('CONSTRAINT') ? takeIdentifier(cursor, naming) : undefined;
    if (!cursor.takeWords('DEFAULT')) return false;
    const value = cursor.takeUntil((token) => token.kind === 'word' && token.value === 'FOR');
    if (value.length === 0 || !cursor.takeWords('FOR')) return false;
    const key = takeIdentifier(cursor, naming)?.key;
    const column = table.columns.find((candidate) => candidate.key === key);
    if (!column) return false;
    Object.assign(column, { default: toSqlWords(value, naming), defaultSql: textIn(source, rangeOf(value)), defaultName: name });
    return true;
}
