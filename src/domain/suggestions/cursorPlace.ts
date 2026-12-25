import type { Dialect } from '../dialects/dialect';
import { isName, takeQualifiedName, toIdentifier } from '../reading/names';
import { splitStatements } from '../reading/statementSplitter';
import { TokenCursor } from '../reading/tokenCursor';
import type { Token } from '../reading/tokenizer';

/** Where in a script the user is writing, told from the text before the cursor alone: what follows may not fit yet. */
export type Place = WrittenWord &
    (
        | { kind: 'tableItem' }
        /** After the name of a column: its type, and what else is said about it. */
        | { kind: 'columnDefinition'; definition: readonly Token[] }
        /** In a key or a check that stands between the columns. */
        | { kind: 'tableKey'; item: readonly Token[] }
        | { kind: 'tableName'; isReference: boolean }
        /** `listed` are the columns that are in the same list already. */
        | { kind: 'columnName'; tableKey: string; listed: readonly string[] }
        /** Only the user knows what comes here: a new name, a value, the text of a comment. */
        | { kind: 'open' }
    );

interface WrittenWord {
    /** What is written of the word at the cursor, with the schema before it. Empty after a space. */
    written: string;
    start: number;
    /** True when the user writes the words of this statement in lower case. */
    isLowerCase: boolean;
}

/** Stands for the word that is being written, so that there always is one. */
const MARK = 'x';
/** What has a list of columns in parentheses after it, or after its name. */
const LIST_WORDS = ['KEY', 'UNIQUE', 'INDEX', 'CLUSTERED', 'NONCLUSTERED'];
const NAMED_LIST_WORDS = ['KEY', 'INDEX'];
/** What has a condition or a formula in parentheses after it. */
const EXPRESSION_WORDS = ['CHECK', 'AS'];
const EXPRESSION_JOINTS = ['AND', 'OR', 'NOT', 'IN', 'LIKE', 'BETWEEN', 'WHEN', 'THEN', 'ELSE'];

/** Undefined where this knows no better than a plain list of the words of SQL. */
export function findPlace(sql: string, position: number, dialect: Dialect): Place | undefined {
    const before = sql.slice(0, position) + MARK;
    const statement = splitStatements(before, dialect.lexicalRules).statements.at(-1);
    const mark = statement?.tokens.at(-1);
    let tokens = statement?.tokens.slice(0, -1) ?? [];
    let start = mark?.start ?? position;
    const isLowerCase = tokens[0] !== undefined && tokens[0].text === tokens[0].text.toLowerCase();
    // In a comment or in quotes the mark is no word of its own.
    const isWriting = mark?.kind === 'word' && mark.end === before.length && tokens.at(-1)?.end !== start;
    const isAfterSymbol = mark?.kind === 'word' && mark.end === before.length && tokens.at(-1)?.kind === 'symbol';
    if (!isWriting && !isAfterSymbol) return { kind: 'open', written: '', start: position, isLowerCase };

    while (isSymbol(tokens.at(-1), '.') && isName(tokens.at(-2))) {
        start = tokens.at(-2)!.start;
        tokens = tokens.slice(0, -2);
    }
    const place = placeInTable(tokens, dialect) ?? placeInStatement(tokens, dialect);
    return place && { ...place, written: sql.slice(start, position), start, isLowerCase };
}

type PlaceKind = Place extends infer Each ? (Each extends WrittenWord ? Omit<Each, keyof WrittenWord> : never) : never;

const isSymbol = (token: Token | undefined, symbol: string) => token?.kind === 'symbol' && token.value === symbol;

const isAnyWord = (token: Token | undefined, words: readonly string[]) => token?.kind === 'word' && words.includes(token.value);

/** In CREATE TABLE between the parentheses, or in ALTER TABLE after ADD. */
function placeInTable(tokens: readonly Token[], dialect: Dialect): PlaceKind | undefined {
    const cursor = new TokenCursor(tokens);
    const isNew = cursor.takeWords('CREATE');
    if (isNew) while (cursor.takeAnyWord('UNLOGGED', 'GLOBAL', 'TEMPORARY', 'TEMP'));
    else if (!cursor.takeWords('ALTER')) return undefined;
    if (!cursor.takeWords('TABLE')) return undefined;
    if (!cursor.takeWords('IF', 'NOT', 'EXISTS')) cursor.takeWords('IF', 'EXISTS');
    cursor.takeWords('ONLY');

    const table = takeQualifiedName(cursor, dialect.naming);
    if (!table) return isNew ? { kind: 'open' } : undefined;
    if (isNew && !cursor.takeSymbol('(')) return undefined;
    const last = lastItem(cursor.takeRest());
    if (!last) return undefined;
    if (isNew) return placeInItem(last, table.key, dialect);

    const added = new TokenCursor(last.item);
    if (!added.takeWords('ADD') && !(dialect.grammar.addTakesList && last.isAfterComma)) return undefined;
    added.takeWords('COLUMN');
    added.takeWords('IF', 'NOT', 'EXISTS');
    const item = added.takeRest();
    const skipped = last.item.length - item.length;
    return placeInItem({ item, open: last.open.map((index) => index - skipped) }, table.key, dialect);
}

interface OpenItem {
    item: readonly Token[];
    /** Where in the item the parentheses are that are still open, the innermost last. */
    open: readonly number[];
}

/** What stands after the last comma that is not in parentheses. Undefined when the parentheses around it were closed. */
function lastItem(tokens: readonly Token[]): (OpenItem & { isAfterComma: boolean }) | undefined {
    let start = 0;
    let open: number[] = [];
    for (const [index, token] of tokens.entries()) {
        if (isSymbol(token, '(')) open.push(index);
        else if (isSymbol(token, ')') && open.pop() === undefined) return undefined;
        else if (isSymbol(token, ',') && open.length === 0) start = index + 1;
    }
    return { item: tokens.slice(start), open: open.map((index) => index - start), isAfterComma: start > 0 };
}

function placeInItem({ item, open }: OpenItem, tableKey: string, dialect: Dialect): PlaceKind {
    if (open.length > 0) return placeInParentheses(item, open, tableKey, dialect);
    if (item.length === 0) return { kind: 'tableItem' };
    if (isAnyWord(item.at(-1), ['REFERENCES'])) return { kind: 'tableName', isReference: true };
    return isAnyWord(item[0], [...dialect.grammar.tableItemWords]) ? { kind: 'tableKey', item } : { kind: 'columnDefinition', definition: item.slice(1) };
}

function placeInParentheses(item: readonly Token[], open: readonly number[], tableKey: string, dialect: Dialect): PlaceKind {
    const innermost = open.at(-1)!;
    const previous = item.at(-1);
    const isListEntry = item.length - 1 === innermost || isSymbol(previous, ',');
    const target = tableBefore(item.slice(0, innermost), ['REFERENCES'], dialect);
    const isList = isAnyWord(item[innermost - 1], LIST_WORDS) || (isName(item[innermost - 1]) && isAnyWord(item[innermost - 2], NAMED_LIST_WORDS));

    if (target || isList) return isListEntry ? { kind: 'columnName', tableKey: target ?? tableKey, listed: namesIn(item.slice(innermost + 1), dialect) } : { kind: 'open' };
    const isExpression = open.some((index) => isAnyWord(item[index - 1], EXPRESSION_WORDS));
    const isOperand = (previous?.kind === 'symbol' && previous.value !== ')') || isAnyWord(previous, EXPRESSION_JOINTS);
    return isExpression && isOperand ? { kind: 'columnName', tableKey, listed: [] } : { kind: 'open' };
}

/** In the statements around the tables, and in those that fill them. */
function placeInStatement(tokens: readonly Token[], dialect: Dialect): PlaceKind | undefined {
    const [first] = tokens;
    const previous = tokens.at(-1);
    if (isAnyWord(previous, ['REFERENCES'])) return { kind: 'tableName', isReference: true };
    const isBeforeTable =
        isAnyWord(previous, ['FROM', 'JOIN', 'INTO']) ||
        (isAnyWord(previous, ['TABLE']) && isAnyWord(first, ['ALTER', 'DROP', 'TRUNCATE'])) ||
        (isAnyWord(previous, ['ON']) && isAnyWord(first, ['CREATE'])) ||
        (isAnyWord(previous, ['UPDATE']) && tokens.length === 1);
    if (isBeforeTable) return { kind: 'tableName', isReference: false };

    const open = lastItem(tokens)?.open ?? [];
    const list = open.length === 1 ? tokens.findIndex((token) => isSymbol(token, '(')) : -1;
    if (list === -1) return undefined;
    const words = isAnyWord(first, ['INSERT']) ? ['INTO'] : isAnyWord(first, ['CREATE']) ? ['ON'] : [];
    const tableKey = tableBefore(tokens.slice(0, list), words, dialect);
    const isListEntry = list === tokens.length - 1 || isSymbol(previous, ',');
    return tableKey && isListEntry ? { kind: 'columnName', tableKey, listed: namesIn(tokens.slice(list + 1), dialect) } : undefined;
}

/** The table that is named after one of these words, when nothing but the method of an index follows it. */
function tableBefore(tokens: readonly Token[], words: readonly string[], dialect: Dialect): string | undefined {
    const at = tokens.findLastIndex((token) => isAnyWord(token, words));
    if (at === -1) return undefined;
    const cursor = new TokenCursor(tokens.slice(at + 1));
    const table = takeQualifiedName(cursor, dialect.naming);
    if (cursor.takeWords('USING')) cursor.next();
    return cursor.isAtEnd ? table?.key : undefined;
}

const namesIn = (tokens: readonly Token[], { naming }: Dialect): string[] => tokens.filter(isName).map((token) => toIdentifier(token, naming).key);
