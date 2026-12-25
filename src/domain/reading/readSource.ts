import type { Dialect } from '../dialects/dialect';
import type { TextRange } from '../schema/types';

/** What every reader needs next to the tokens: the script itself, and the database it is written for. */
export interface ReadSource {
    sql: string;
    dialect: Dialect;
}

export const textIn = (source: ReadSource, range: TextRange): string => source.sql.slice(range.start, range.end);

/** The text of a range with some parts taken out. What is left is joined with single spaces. */
export function textWithout(source: ReadSource, range: TextRange, parts: readonly TextRange[]): string {
    const kept: string[] = [];
    let from = range.start;
    for (const part of parts) {
        kept.push(source.sql.slice(from, part.start).trim());
        from = part.end;
    }
    kept.push(source.sql.slice(from, range.end).trim());
    return kept.filter((text) => text !== '').join(' ');
}
