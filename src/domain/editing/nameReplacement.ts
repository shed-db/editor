import type { Dialect } from '../dialects/dialect';
import { isName, toIdentifier } from '../reading/names';
import { tokenize, type Token } from '../reading/tokenizer';
import type { Column, Constraint, Schema, Table, TextRange } from '../schema/types';
import type { TextEdit } from './schemaEdit';

/** Gives a table or a column another name in the whole script: where it is made, and in the keys, checks and indexes that use it. */

/** A name after one of these is the name of a table. */
const BEFORE_TABLE = new Set(['TABLE', 'ONLY', 'EXISTS', 'ON', 'REFERENCES', 'FROM', 'JOIN', 'INTO', 'UPDATE']);

export function replaceTableName(sql: string, table: Table, newName: string, dialect: Dialect): TextEdit[] {
    const { tokens } = tokenize(sql, dialect.lexicalRules);
    return tokens.flatMap((token, index): TextEdit[] => {
        const isSchemaBefore = tokens[index - 1]?.value === '.';
        const start = isSchemaBefore ? index - 2 : index;
        const key = tokens.slice(start, index + 1).filter(isName).map((part) => toIdentifier(part, dialect.naming).key);
        if (!isName(token) || withoutDefaultSchema(key, dialect).join('.') !== table.name.key) return [];
        const isTable = BEFORE_TABLE.has(tokens[start - 1]?.value) || tokens[index + 1]?.value === '.' || token.start === table.nameRange.start;
        return isTable ? [{ from: tokens[start].start, to: token.end, insert: newName }] : [];
    });
}

const withoutDefaultSchema = (parts: string[], { naming }: Dialect) => (parts.length > 1 && parts[0] === naming.defaultSchema ? parts.slice(1) : parts);

export function replaceColumnName(sql: string, schema: Schema, table: Table, column: Column, newName: string, dialect: Dialect): TextEdit[] {
    const { tokens } = tokenize(sql, dialect.lexicalRules);
    const isColumn = (token: Token, index: number) => isName(token) && toIdentifier(token, dialect.naming).key === column.key && tokens[index + 1]?.value !== '(';

    /** The places in this part of the script, inside its parentheses, on one side of REFERENCES. */
    const placesIn = ({ start, end }: TextRange, side: 'here' | 'target'): Token[] => {
        const inside = tokens.map((token, index) => ({ token, index })).filter(({ token }) => token.start >= start && token.end <= end);
        const references = inside.find(({ token }) => token.value === 'REFERENCES')?.token.start ?? end;
        const from = inside.find(({ token }) => token.value === '(' && (side === 'here' || token.start > references))?.token.start ?? end;
        return inside.filter(({ token, index }) => token.start > from && (side === 'target' || token.start < references) && isColumn(token, index)).map(({ token }) => token);
    };

    const pointsHere = ({ references }: Constraint) => references?.table.key === table.name.key;
    const places = [
        { start: column.range.start, end: column.range.start + column.sql.length },
        ...table.columns.filter(({ generated }) => generated !== undefined).flatMap(({ range }) => placesIn(range, 'here')),
        ...[...table.constraints, ...table.indexes].flatMap(({ range }) => placesIn(range, 'here')),
        ...schema.tables.flatMap(({ constraints }) => constraints.filter(pointsHere).flatMap(({ range }) => placesIn(range, 'target'))),
    ];
    const edits = new Map(places.map(({ start, end }): [number, TextEdit] => [start, { from: start, to: end, insert: newName }]));
    return [...edits.values()].toSorted((a, b) => a.from - b.from);
}
