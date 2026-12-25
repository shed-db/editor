import type { Dialect } from '../dialects/dialect';
import { splitStatements } from '../reading/statementSplitter';
import { tokenize } from '../reading/tokenizer';
import type { TextRange } from '../schema/types';
import type { TextEdit } from './schemaEdit';

/** Takes text out of a script together with the comma, the line and the comment that would be left behind without it. */

const isBlank = (text: string) => text.trim() === '';
const isBlankOrComment = (text: string) => /^\s*(--.*|#.*|\/\*.*\*\/\s*)?$/.test(text);

/** Removes the whole statement that this part of the text is in, with the comment right above it. */
export function removeStatement(sql: string, { start }: TextRange, dialect: Dialect): TextEdit[] {
    const statement = splitStatements(sql, dialect.lexicalRules).statements.find((candidate) => candidate.start <= start && start < candidate.end);
    if (!statement) return [];
    const ended = dialect.endStatement(statement.sql);
    const ending = ended.slice(ended.indexOf(statement.sql) + statement.sql.length).split('\n')[0];
    const terminated = sql.startsWith(ending, statement.end) ? statement.end + ending.length : statement.end;

    let from = lineStart(sql, statement.start);
    if (!isBlank(sql.slice(from, statement.start))) return [{ from: statement.start, to: terminated, insert: '' }];
    while (from > 0 && /^\s*--/.test(sql.slice(lineStart(sql, from - 1), from - 1))) from = lineStart(sql, from - 1);
    let to = isBlankOrComment(sql.slice(terminated, lineEnd(sql, terminated))) ? lineEnd(sql, terminated) + 1 : terminated;
    while (to < sql.length && lineEnd(sql, to) < sql.length && isBlank(sql.slice(to, lineEnd(sql, to)))) to = lineEnd(sql, to) + 1;
    return [{ from, to: Math.min(to, sql.length), insert: '' }];
}

/** Removes an item of a CREATE TABLE and the comma that belongs to it: the one after it, or before it when it is the last. */
export function removeTableItem(sql: string, { start, end }: TextRange, dialect: Dialect): TextEdit[] {
    const { tokens } = tokenize(sql, dialect.lexicalRules);
    const next = tokens.find((token) => token.start >= end);
    const previous = tokens.findLast((token) => token.end <= start);
    const itemEnd = next?.value === ',' ? next.end : end;
    const startsLine = isBlank(sql.slice(lineStart(sql, start), start));
    const endsLine = isBlankOrComment(sql.slice(itemEnd, lineEnd(sql, itemEnd)));

    const comma: TextEdit[] = next?.value !== ',' && previous?.value === ',' ? [{ from: previous.start, to: previous.end, insert: '' }] : [];
    if (startsLine && endsLine) return [...comma, { from: Math.max(lineStart(sql, start) - 1, comma[0]?.to ?? 0), to: lineEnd(sql, itemEnd), insert: '' }];
    const spaceAfter = /^[ \t]*/.exec(sql.slice(itemEnd))![0].length;
    return comma.length > 0 ? [{ from: comma[0].from, to: end, insert: '' }] : [{ from: start, to: itemEnd + spaceAfter, insert: '' }];
}

/** Removes a part of a column definition, with the space before it. */
export function removeColumnPart(sql: string, { start, end }: TextRange): TextEdit[] {
    const before = sql.slice(0, start);
    return [{ from: before.trimEnd().length, to: end, insert: '' }];
}

const lineStart = (sql: string, at: number) => sql.lastIndexOf('\n', at - 1) + 1;

function lineEnd(sql: string, at: number): number {
    const end = sql.indexOf('\n', at);
    return end === -1 ? sql.length : end;
}
