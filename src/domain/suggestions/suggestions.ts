import type { Dialect, Hint } from '../dialects/dialect';
import { splitType } from '../dialects/typeWords';
import { toSqlWords } from '../reading/names';
import { takeColumnType } from '../reading/columnReader';
import { TokenCursor } from '../reading/tokenCursor';
import { tokenize, type Token } from '../reading/tokenizer';
import { findTable, primaryKeyOf } from '../schema/queries';
import type { Schema, SqlWords, TextRange } from '../schema/types';
import { findPlace, type Place } from './cursorPlace';

export type SuggestionKind = 'commonType' | 'ownType' | 'otherType' | 'words' | 'table' | 'column';

export interface Suggestion {
    kind: SuggestionKind;
    label: string;
    /** What it is for, or what it is made of. */
    detail: string;
    /** What it takes the place of. */
    range: TextRange;
    insert: string;
    /** What to select afterwards, counted from the start of what is inserted. */
    select: TextRange;
    /** True when what comes after it can be suggested too. */
    leadsOn: boolean;
}

export interface Suggestions {
    /** The best first. */
    items: Suggestion[];
    /** True where they would be in the way of someone who writes something else, such as the name of a new column. */
    onlyWhenAsked: boolean;
}

/** The tables and types there are to suggest. */
export type KnownNames = Pick<Schema, 'tables' | 'objects'>;

/** What cannot be the end of what is said about a column or a key: only the user knows how it goes on. */
const UNFINISHED = new Set([
    ...['CONSTRAINT', 'NOT', 'DEFAULT', 'PRIMARY', 'FOREIGN', 'CHECK', 'GENERATED', 'ALWAYS', 'BY', 'AS', 'REFERENCES'],
    ...['ON', 'DELETE', 'UPDATE', 'SET', 'NO', 'COLLATE', 'COMMENT', 'CHARACTER', 'CHARSET', 'INDEX'],
]);
/** The words after which a table or a column comes. */
const LEADS_ON = /(REFERENCES|\(\))$/;

/** What can be written at this place. Undefined where this knows no better than a plain list of the words of SQL. */
export function suggest(sql: string, position: number, known: KnownNames, dialect: Dialect): Suggestions | undefined {
    const place = findPlace(sql, position, dialect);
    if (!place) return undefined;
    const target: Target = { sql, position, place };
    const items = suggestionsAt(target, known, dialect);
    return { items, onlyWhenAsked: place.kind === 'tableItem' && place.written.length < 2 };
}

/** The types to put in the place of the one that is selected. Undefined when something else is. */
export function suggestOtherTypes(sql: string, { start, end }: TextRange, schema: Schema, dialect: Dialect): Suggestions | undefined {
    const columns = schema.tables.flatMap((table) => table.columns);
    const type = columns.map((column) => column.typeRange).find((range) => range && start >= range.start && end <= range.end);
    if (!type || start === end) return undefined;
    // Without a comma after it, the next line is read as a part of the type.
    const [line] = sql.slice(type.start, type.end).split('\n', 1);
    const range = { start: type.start, end: type.start + line.trimEnd().length };
    if (end > range.end) return undefined;
    return { items: typesOf(schema, dialect).map(([kind, hint]) => toSuggestion(kind, hint.sql, hint.meaning, range)), onlyWhenAsked: false };
}

interface Target {
    sql: string;
    position: number;
    place: Place;
}

function suggestionsAt(target: Target, known: KnownNames, dialect: Dialect): Suggestion[] {
    const { place } = target;
    const { vocabulary } = dialect;
    switch (place.kind) {
        case 'open':
            return [];
        case 'tableItem':
            return suggestWords(vocabulary.tableItems, [], target);
        case 'tableKey':
            return suggestInKey(place.item, target, dialect);
        case 'columnDefinition':
            return suggestInColumn(place.definition, target, known, dialect);
        case 'tableName':
            return suggestTables(place.isReference, target, known);
        case 'columnName': {
            const columns = findTable(known, place.tableKey)?.columns.filter(({ key }) => !place.listed.includes(key)) ?? [];
            const range = rangeToReplace(target);
            return matching(columns, place.written, ({ sql }) => sql).map(({ sql, typeSql }) => toSuggestion('column', sql, typeSql, range));
        }
    }
}

function suggestInColumn(definition: readonly Token[], target: Target, known: KnownNames, dialect: Dialect): Suggestion[] {
    const type = takeColumnType(new TokenCursor(definition), dialect.grammar);
    const types = type.length === definition.length ? suggestTypes(type, target, known, dialect) : [];
    // The first word after the name is the type.
    if (types === 'complete') return [];
    if (definition.length === 0) return types;

    const { columnClauses, referenceActions } = dialect.vocabulary;
    const isKey = definition.some(({ value }) => value === 'PRIMARY');
    const isReference = definition.some(({ value }) => value === 'REFERENCES');
    // A primary key refuses NULL and takes no value twice.
    const clauses = isKey ? columnClauses.filter(({ sql }) => sql !== 'NOT NULL' && sql !== 'UNIQUE') : columnClauses;
    return [...types, ...suggestWords(isReference ? [...referenceActions, ...clauses] : clauses, definition, target)];
}

function suggestInKey(item: readonly Token[], target: Target, dialect: Dialect): Suggestion[] {
    const { tableItems, referenceActions } = dialect.vocabulary;
    const isNamed = item[0].value === 'CONSTRAINT';
    if (isNamed && item.length === 1) return [];
    const key = isNamed ? item.slice(2) : item;
    if (key.length === 0) return suggestWords(tableItems.filter(({ sql }) => sql.endsWith('()') && !sql.startsWith('INDEX')), [], target);

    const hasColumns = key.at(-1)!.value === ')';
    const isForeign = key[0].value === 'FOREIGN';
    if (isForeign && key.some(({ value }) => value === 'REFERENCES')) return suggestWords(referenceActions, key, target);
    if (hasColumns) return isForeign ? suggestWords([{ sql: 'REFERENCES', meaning: 'the table it points at' }], key, target) : [];
    // Another key only starts after a comma, so all that fits is the rest of this one.
    return suggestWords(tableItems, key, target).filter(({ range }) => range.start < target.place.start);
}

/** The types that go on from what is written, or `complete` when that is a type already. */
function suggestTypes(before: readonly Token[], target: Target, known: KnownNames, dialect: Dialect): Suggestion[] | 'complete' {
    const { sql, position, place } = target;
    const start = before[0]?.start ?? place.start;
    const written = sql.slice(start, position).replace(/\s+/g, ' ');
    const types = typesOf(known, dialect);
    if (place.written !== '' && types.some(([, hint]) => isSameType(written, hint.sql, dialect))) return 'complete';

    const range = { start, end: endOfType(target) };
    const found = before.length > 0 ? types.filter(([, hint]) => startsWith(hint.sql, written)) : matching(types, written, ([, hint]) => hint.sql);
    return found.map(([kind, hint]) => toSuggestion(kind, hint.sql, hint.meaning, range));
}

function typesOf(known: KnownNames, { vocabulary }: Dialect): [SuggestionKind, Hint][] {
    const own = known.objects.filter(({ kind }) => kind === 'type' || kind === 'domain');
    return [
        ...vocabulary.commonTypes.map((hint): [SuggestionKind, Hint] => ['commonType', hint]),
        ...own.map(({ nameSql, words }): [SuggestionKind, Hint] => ['ownType', { sql: nameSql, meaning: words.includes('enum') ? 'one of your values' : 'your own type' }]),
        ...vocabulary.otherTypes.map((hint): [SuggestionKind, Hint] => ['otherType', hint]),
    ];
}

/** True for another spelling too, and whatever the size: `int` is `integer`, and `varchar` is `varchar(255)`. */
function isSameType(written: string, type: string, { grammar, lexicalRules, naming }: Dialect): boolean {
    const nameOf = (sql: string): SqlWords => splitType(grammar.canonicalType(toSqlWords(tokenize(sql, lexicalRules).tokens, naming))).name;
    return nameOf(written).join(' ') === nameOf(type).join(' ');
}

function suggestTables(isReference: boolean, target: Target, { tables }: KnownNames): Suggestion[] {
    const range = rangeToReplace(target);
    const hasColumns = /^\s*\(/.test(target.sql.slice(range.end));
    return matching(tables, target.place.written, ({ name }) => name.sql).map((table) => {
        const key = primaryKeyOf(table)?.columns ?? [];
        const column = isReference && !hasColumns && key.length === 1 ? table.columns.find((each) => each.key === key[0]) : undefined;
        const label = column ? `${table.name.sql} (${column.sql})` : table.name.sql;
        return toSuggestion('table', label, table.columns.map((each) => each.sql).join(', '), range);
    });
}

/**
 * The words that can come next. Of `PRIMARY KEY` the first may be there already, and then only what goes on from there fits.
 * What is said already is not said twice.
 */
function suggestWords(hints: readonly Hint[], before: readonly Token[], target: Target): Suggestion[] {
    const { sql, position, place } = target;
    const end = rangeToReplace(target).end;
    const isSaid = (hint: Hint, tokens: readonly Token[]) => tokens.some((token) => token.kind === 'word' && token.value === firstWord(hint.sql));
    const toWords = (hint: Hint, start: number) => {
        const text = place.isLowerCase ? hint.sql.toLowerCase() : hint.sql;
        const needsMore = UNFINISHED.has(hint.sql.split(' ').at(-1)!);
        return toSuggestion('words', text, hint.meaning, { start, end }, { insert: needsMore ? `${text} ` : text, leadsOn: LEADS_ON.test(hint.sql) });
    };

    const longest = Math.max(0, ...hints.map((hint) => hint.sql.split(' ').length - 1));
    for (let count = Math.min(longest, before.length); count > 0; count--) {
        const { start } = before[before.length - count];
        const written = sql.slice(start, position).replace(/\s+/g, ' ');
        if (hints.some((hint) => hint.sql.toLowerCase() === written.toLowerCase())) return [];
        const found = hints.filter((hint) => startsWith(hint.sql, written) && !isSaid(hint, before.slice(0, -count)));
        if (found.length > 0) return found.map((hint) => toWords(hint, start));
    }

    const previous = before.at(-1);
    if (previous?.kind === 'word' && UNFINISHED.has(previous.value)) return [];
    if (hints.some((hint) => hint.sql.toLowerCase() === place.written.toLowerCase())) return [];
    return hints.filter((hint) => startsWith(hint.sql, place.written) && !isSaid(hint, before)).map((hint) => toWords(hint, place.start));
}

const firstWord = (sql: string) => sql.split(/[ (]/, 1)[0];

const startsWith = (text: string, start: string) => text.toLowerCase().startsWith(start.toLowerCase());

/** What starts with the text comes first, then what has it further on. */
function matching<Item>(items: readonly Item[], text: string, textOf: (item: Item) => string): Item[] {
    const starting = items.filter((item) => startsWith(textOf(item), text));
    const containing = text.length < 2 ? [] : items.filter((item) => !starting.includes(item) && textOf(item).toLowerCase().includes(text.toLowerCase()));
    return [...starting, ...containing];
}

/** The word at the cursor, whole: also the part of it that is behind the cursor. */
function rangeToReplace({ sql, position, place }: Target): TextRange {
    const rest = place.written === '' ? '' : /^[\w$]*/.exec(sql.slice(position))![0];
    return { start: place.start, end: position + rest.length };
}

/** A size that stands behind the type belongs to it. */
function endOfType(target: Target): number {
    const { end } = rangeToReplace(target);
    return end + (target.place.written === '' ? 0 : (/^\([^()\n]*\)/.exec(target.sql.slice(end))?.[0].length ?? 0));
}

const SIZE_KINDS: readonly SuggestionKind[] = ['commonType', 'otherType'];

function toSuggestion(kind: SuggestionKind, label: string, detail: string, range: TextRange, { insert, leadsOn }: { insert: string; leadsOn: boolean } = { insert: label, leadsOn: false }): Suggestion {
    // What the user fills in first: the size of a type, or what goes between empty parentheses.
    const inParentheses = SIZE_KINDS.includes(kind) ? /\((.+)\)/.exec(insert) : /\(()\)/.exec(insert);
    const start = inParentheses ? inParentheses.index + 1 : insert.length;
    return { kind, label, detail, range, insert, leadsOn, select: { start, end: start + (inParentheses?.[1].length ?? 0) } };
}
