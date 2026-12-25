import type { LexicalRules } from '../dialects/dialect';
import type { TextRange } from '../schema/types';
import { tokenize, type Token } from './tokenizer';

export interface Statement extends TextRange {
    tokens: Token[];
    /** The statement as written, without the semicolon and the comments around it. */
    sql: string;
    /** What should have ended this statement, when another one starts before it. */
    missingTerminator?: ';' | 'GO' | '/';
}

export interface SplitScript {
    statements: Statement[];
    /** The quote, comment or BEGIN block that is still open at the end of the text. */
    unclosed?: { start: number; what: 'quote' | 'comment' | 'block' };
}

const ROUTINE_WORDS = new Set(['FUNCTION', 'PROCEDURE', 'PROC', 'TRIGGER', 'EVENT', 'PACKAGE']);
/** What CREATE makes that has no body. The first word of either set says which it is. */
const BODILESS_WORDS = new Set(['TABLE', 'VIEW', 'INDEX', 'DOMAIN', 'SEQUENCE', 'EXTENSION', 'SCHEMA', 'DATABASE', 'USER', 'ROLE', 'SYNONYM', 'POLICY']);
/** What END is followed by when it closes something that is not a BEGIN or a CASE. */
const OTHER_BLOCK_WORDS = new Set(['IF', 'LOOP', 'WHILE', 'REPEAT']);
/** What BEGIN is followed by when it opens no block. */
const NO_BLOCK_WORDS = new Set(['TRAN', 'TRANSACTION', 'DISTRIBUTED', 'DIALOG', 'CONVERSATION']);
/** The statements that never hold another CREATE or ALTER, so one at the start of a line begins a new statement. */
const PLAIN_STATEMENT = /^(CREATE (UNIQUE |TEMPORARY |TEMP |UNLOGGED )?(TABLE|INDEX|TYPE|DOMAIN|SEQUENCE|EXTENSION)|ALTER) /;
/** What ALTER is followed by when it begins a statement. Inside ALTER TABLE it is followed by a column or a key. */
const ALTERED_THINGS = new Set(['TABLE', 'VIEW', 'SEQUENCE', 'DOMAIN', 'TYPE', 'FUNCTION', 'PROCEDURE', 'TRIGGER']);

/**
 * Cuts a script into statements. A semicolon ends a statement except in the BEGIN ... END body of a routine; where a database
 * has a batch line, that ends one as well.
 *
 * A statement that is still being typed has no semicolon yet. So that it does not swallow the ones below it, a CREATE or
 * ALTER at the start of a line begins a new statement when the open one cannot contain it.
 */
export function splitStatements(sql: string, rules: LexicalRules): SplitScript {
    const { tokens, unclosed } = tokenize(sql, rules);
    const statements: Statement[] = [];
    let current: Token[] = [];
    let delimiter = ';';
    let depth = 0;

    const finish = (missingTerminator?: Statement['missingTerminator']) => {
        if (current.length > 0) {
            const start = current[0].start;
            const end = current[current.length - 1].end;
            statements.push({ tokens: current, start, end, sql: sql.slice(start, end), missingTerminator });
        }
        current = [];
        depth = 0;
    };

    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];

        if (rules.hasDelimiterCommand && token.value === 'DELIMITER' && token.kind === 'word' && isFirstOnLine(sql, token)) {
            finish(current.length > 0 ? ';' : undefined);
            const lineEnd = endOfLine(sql, token.end);
            delimiter = sql.slice(token.end, lineEnd).trim() || ';';
            index = lastTokenBefore(tokens, index, lineEnd);
            continue;
        }

        if (token.value === rules.batchLine && isAloneOnLine(sql, token)) {
            finish();
            continue;
        }

        const isLongRoutine = rules.routinesNeedBatchLine && isRoutine(current);
        if (depth === 0 && !isLongRoutine && token.kind !== 'string' && sql.startsWith(delimiter, token.start)) {
            finish();
            index = lastTokenBefore(tokens, index, token.start + delimiter.length);
            continue;
        }

        if (current.length > 0 && startsNewStatement(sql, tokens, index, current)) {
            if (PLAIN_STATEMENT.test(openingWords(current))) finish(';');
            else if (isLongRoutine && current.at(-1)!.value === ';') finish(rules.batchLine);
        }

        if (delimiter === ';' && !isLongRoutine && isRoutine(current)) depth = Math.max(0, depth + blockChange(tokens, index));
        current.push(token);
    }

    const openBlock = depth > 0 ? { start: current[0].start, what: 'block' as const } : undefined;
    finish();
    return { statements, unclosed: unclosed ?? openBlock };
}

function startsNewStatement(sql: string, tokens: Token[], index: number, open: Token[]): boolean {
    const token = tokens[index];
    if (token.kind !== 'word' || (token.start > 0 && sql[token.start - 1] !== '\n')) return false;
    if (token.value === 'CREATE') return true;
    return token.value === 'ALTER' && (open[0].value !== 'ALTER' || ALTERED_THINGS.has(tokens[index + 1]?.value));
}

const openingWords = (tokens: Token[]) => `${tokens.slice(0, 3).map((token) => token.value).join(' ')} `;

function isRoutine(tokens: Token[]): boolean {
    if (tokens[0]?.value !== 'CREATE') return false;
    const at = tokens.findIndex(({ kind, value }) => kind === 'word' && (value === 'TYPE' || ROUTINE_WORDS.has(value) || BODILESS_WORDS.has(value)));
    if (at === -1) return false;
    return tokens[at].value === 'TYPE' ? tokens[at + 1]?.value === 'BODY' : ROUTINE_WORDS.has(tokens[at].value);
}

/** How a token changes the number of open blocks: BEGIN and CASE open one, END closes one. */
function blockChange(tokens: Token[], index: number): number {
    const token = tokens[index];
    if (token.kind !== 'word') return 0;
    const next = tokens[index + 1]?.value;
    if (token.value === 'BEGIN') return next !== undefined && NO_BLOCK_WORDS.has(next) ? 0 : 1;
    if (token.value === 'CASE') return tokens[index - 1]?.value === 'END' ? 0 : 1;
    if (token.value === 'END') return next !== undefined && OTHER_BLOCK_WORDS.has(next) ? 0 : -1;
    return 0;
}

const isFirstOnLine = (sql: string, token: Token) => sql.slice(sql.lastIndexOf('\n', token.start - 1) + 1, token.start).trim() === '';

const isAloneOnLine = (sql: string, token: Token) => isFirstOnLine(sql, token) && sql.slice(token.end, endOfLine(sql, token.end)).trim() === '';

function endOfLine(sql: string, from: number): number {
    const lineEnd = sql.indexOf('\n', from);
    return lineEnd === -1 ? sql.length : lineEnd;
}

function lastTokenBefore(tokens: Token[], from: number, position: number): number {
    let index = from;
    while (index + 1 < tokens.length && tokens[index + 1].start < position) index++;
    return index;
}
