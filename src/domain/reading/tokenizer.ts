import type { LexicalRules } from '../dialects/dialect';
import type { TextRange } from '../schema/types';

export type TokenKind = 'word' | 'quotedName' | 'string' | 'number' | 'symbol';

export interface Token extends TextRange {
    kind: TokenKind;
    /** The token as written. */
    text: string;
    /** A quoted name without its quotes, a word in upper case, anything else as written. */
    value: string;
}

export interface TokenizedSql {
    tokens: Token[];
    /** Set when the text ends inside a quote or a comment. `start` is where it was most likely left open. */
    unclosed?: { start: number; what: 'quote' | 'comment' };
}

const WORD = /[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*/y;
const NUMBER = /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const DOLLAR_TAG = /\$(?:[A-Za-z_]\w*)?\$/y;
const SPACE = /\s+/y;

function matchAt(pattern: RegExp, sql: string, at: number): string | undefined {
    pattern.lastIndex = at;
    return pattern.exec(sql)?.[0];
}

/** Cuts a script into tokens and leaves spacing and comments out. It never fails: any text gives tokens. */
export function tokenize(sql: string, rules: LexicalRules): TokenizedSql {
    const tokens: Token[] = [];
    let unclosed: TokenizedSql['unclosed'];
    let at = 0;

    const add = (kind: TokenKind, end: number, value?: string) => {
        const text = sql.slice(at, end);
        tokens.push({ kind, text, value: value ?? text, start: at, end });
        at = end;
    };
    const leaveOpen = (what: 'quote' | 'comment') => {
        unclosed = { start: what === 'quote' ? firstOpenQuote(tokens, sql[at]) ?? at : at, what };
        return sql.length;
    };

    while (at < sql.length) {
        const space = matchAt(SPACE, sql, at);
        if (space) {
            at += space.length;
            continue;
        }

        if (startsLineComment(sql, at, rules)) {
            const lineEnd = sql.indexOf('\n', at);
            at = lineEnd === -1 ? sql.length : lineEnd;
            continue;
        }
        if (sql.startsWith('/*', at)) {
            at = endOfBlockComment(sql, at, rules.hasNestedBlockComments) ?? leaveOpen('comment');
            continue;
        }

        const character = sql[at];
        const closingQuote = rules.nameQuotes[character];
        if (closingQuote) {
            const end = endOfQuoted(sql, at, closingQuote, false) ?? leaveOpen('quote');
            add('quotedName', end, sql.slice(at + 1, end - 1).replaceAll(closingQuote + closingQuote, closingQuote));
            continue;
        }
        if (rules.stringQuotes.includes(character)) {
            const previous = tokens.at(-1);
            const prefix = previous?.end === at ? previous.value : undefined;
            const hasEscapes = rules.backslashEscapes === 'always' || (rules.backslashEscapes === 'afterE' && prefix === 'E');
            const isCustom = rules.hasCustomQuotes && (prefix === 'Q' || prefix === 'NQ');
            add('string', (isCustom ? endOfCustomQuoted(sql, at) : endOfQuoted(sql, at, character, hasEscapes)) ?? leaveOpen('quote'));
            continue;
        }
        const tag = rules.hasDollarQuotes ? matchAt(DOLLAR_TAG, sql, at) : undefined;
        if (tag) {
            const close = sql.indexOf(tag, at + tag.length);
            add('string', close === -1 ? leaveOpen('quote') : close + tag.length);
            continue;
        }

        const word = matchAt(WORD, sql, at);
        if (word) {
            add('word', at + word.length, word.toUpperCase());
            continue;
        }
        const number = matchAt(NUMBER, sql, at);
        if (number) {
            add('number', at + number.length);
            continue;
        }
        add('symbol', at + 1);
    }
    return { tokens, unclosed };
}

/**
 * One missing quote turns every later one around, so the text ends in the last quote and not in the one that was left
 * open. That one is most likely the first that runs over the end of its line.
 */
function firstOpenQuote(tokens: readonly Token[], quote: string): number | undefined {
    return tokens.find((token) => (token.kind === 'string' || token.kind === 'quotedName') && token.text.startsWith(quote) && token.text.includes('\n'))?.start;
}

function startsLineComment(sql: string, at: number, rules: LexicalRules): boolean {
    if (rules.hasHashComments && sql[at] === '#') return true;
    if (!sql.startsWith('--', at)) return false;
    const next = sql[at + 2];
    return !rules.dashCommentNeedsSpace || next === undefined || /\s/.test(next);
}

function endOfBlockComment(sql: string, start: number, isNested: boolean): number | undefined {
    let depth = 0;
    for (let at = start; at < sql.length; at++) {
        if (sql.startsWith('/*', at) && (isNested || depth === 0)) {
            depth++;
            at++;
        } else if (sql.startsWith('*/', at)) {
            depth--;
            at++;
            if (depth === 0) return at + 1;
        }
    }
    return undefined;
}

const CLOSING_BRACKETS: Record<string, string> = { '[': ']', '(': ')', '{': '}', '<': '>' };

/** The end of `'[it's]'`: whatever follows the first quote, or the bracket that closes it, comes before the last one. */
function endOfCustomQuoted(sql: string, start: number): number | undefined {
    const opening = sql[start + 1];
    const close = opening ? sql.indexOf(`${CLOSING_BRACKETS[opening] ?? opening}'`, start + 2) : -1;
    return close === -1 ? undefined : close + 2;
}

/** The end of a quoted text that starts at `start`. A doubled quote stands for the quote itself. */
function endOfQuoted(sql: string, start: number, quote: string, hasBackslashEscapes: boolean): number | undefined {
    for (let at = start + 1; at < sql.length; at++) {
        if (hasBackslashEscapes && sql[at] === '\\') at++;
        else if (sql[at] === quote) {
            if (sql[at + 1] !== quote) return at + 1;
            at++;
        }
    }
    return undefined;
}
