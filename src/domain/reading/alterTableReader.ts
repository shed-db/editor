import type { Problem, Table } from '../schema/types';
import { takeQualifiedName } from './names';
import type { ReadSource } from './readSource';
import type { Statement } from './statementSplitter';
import { addTableItem } from './tableReader';
import { splitAtCommas, TokenCursor } from './tokenCursor';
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

    const actions = splitAtCommas(cursor.takeRest());
    const items = actions.map(readAddedItem);
    if (items.length === 0 || !items.every((item) => item !== undefined)) return undefined;
    return items.flatMap((item) => addTableItem(table, item, source, 'statement'));
}

/** What `ADD [COLUMN] ...` adds, as it would be written in the table. */
function readAddedItem(action: Token[]): readonly Token[] | undefined {
    const cursor = new TokenCursor(action);
    if (!cursor.takeWords('ADD')) return undefined;
    if (cursor.takeWords('COLUMN')) cursor.takeWords('IF', 'NOT', 'EXISTS');
    const item = cursor.takeRest();
    return item.length === 0 || item[0].kind === 'symbol' ? undefined : item;
}
