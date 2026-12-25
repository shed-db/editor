import type { Dialect } from '../dialects/dialect';
import { tokenize } from '../reading/tokenizer';
import type { Table, TextRange } from '../schema/types';
import type { SchemaEdit, TextEdit } from './schemaEdit';

const DEFAULT_INDENT = '    ';

/** A line that has nothing more after an item than its comma and a comment. */
const ONLY_COMMA_AND_COMMENT = /^\s*,?\s*(--.*|#.*|\/\*.*\*\/\s*)?$/;

/** Adds a statement at the end of the script, and ends the last one when it has no semicolon yet. */
export function appendStatement(sql: string, statement: string, dialect: Dialect): SchemaEdit {
    const lastToken = tokenize(sql, dialect.lexicalRules).tokens.at(-1);
    const edits: TextEdit[] = lastToken && lastToken.value !== ';' ? [{ from: lastToken.end, to: lastToken.end, insert: ';' }] : [];
    const space = sql.trim() === '' || sql.endsWith('\n\n') ? '' : sql.endsWith('\n') ? '\n' : '\n\n';
    edits.push({ from: sql.length, to: sql.length, insert: `${space}${statement}\n` });

    const start = sql.length + (edits.length - 1) + space.length;
    return { edits, select: { start, end: start + statement.length } };
}

/**
 * Adds an item to a CREATE TABLE, after its last column or after everything in it. It takes over the indent of the line
 * before it, and a comment at the end of that line stays there.
 */
export function insertTableItem(sql: string, table: Table, item: string, place: 'afterColumns' | 'atEnd'): SchemaEdit {
    const previous = lastItem(table, place) ?? lastItem(table, 'atEnd');
    if (!previous) {
        const { start, end } = table.bodyRange;
        const at = start + 1 + DEFAULT_INDENT.length;
        return { edits: [{ from: start, to: end, insert: `\n${DEFAULT_INDENT}${item}\n` }], select: { start: at, end: at + item.length } };
    }

    const lineStart = sql.lastIndexOf('\n', previous.start - 1) + 1;
    const indent = sql.slice(lineStart, previous.start);
    const nextLine = sql.indexOf('\n', previous.end);
    const lineEnd = Math.min(nextLine === -1 ? sql.length : nextLine, table.bodyRange.end);
    const restOfLine = sql.slice(previous.end, lineEnd);

    if (indent.trim() !== '' || !ONLY_COMMA_AND_COMMENT.test(restOfLine)) {
        const at = previous.end + 2;
        return { edits: [{ from: previous.end, to: previous.end, insert: `, ${item}` }], select: { start: at, end: at + item.length } };
    }
    if (restOfLine.trimStart().startsWith(',')) {
        const at = lineEnd + 1 + indent.length;
        return { edits: [{ from: lineEnd, to: lineEnd, insert: `\n${indent}${item},` }], select: { start: at, end: at + item.length } };
    }
    const at = lineEnd + 2 + indent.length;
    return {
        edits: [
            { from: previous.end, to: previous.end, insert: ',' },
            { from: lineEnd, to: lineEnd, insert: `\n${indent}${item}` },
        ],
        select: { start: at, end: at + item.length },
    };
}

function lastItem(table: Table, place: 'afterColumns' | 'atEnd'): TextRange | undefined {
    const items = place === 'afterColumns' ? table.columns : [...table.columns, ...table.constraints, ...table.indexes, ...table.unreadParts];
    const isInBody = ({ range }: { range: TextRange }) => range.start >= table.bodyRange.start && range.end <= table.bodyRange.end;
    return items
        .filter(isInBody)
        .map(({ range }) => range)
        .reduce<TextRange | undefined>((last, range) => (last && last.end >= range.end ? last : range), undefined);
}
