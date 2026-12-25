import { hasSameWords } from '../comparison/sameWords';
import type { SchemaMatch } from '../comparison/schemaMatch';
import type { DatabaseCatalog, Dialect } from '../dialects/dialect';
import { readSchema } from '../reading/schemaReader';
import type { Column, Constraint, Index, Schema, SchemaObject, SqlWords, Table } from '../schema/types';
import { expressionForm, sortLists } from './expressionForm';
import { plainObject } from './objectForm';

/**
 * What a script said and how the database wrote it down, from a moment when the two were known to be the same. Some things a
 * database writes in a way that no rule can compare, a view above all; this is how they are known again.
 */
export interface KnownSpelling {
    written: string;
    printed: string;
}

export interface AlignedSchemas {
    database: Schema;
    script: Schema;
    /** What the script has that cannot be read back from a database, so nothing can be said about it. */
    notCompared: string[];
}

/** Brings the schema of a database and that of a script to one spelling, so that what still differs is a real difference. */
export function alignSchemas(database: Schema, script: Schema, dialect: Dialect, catalog: DatabaseCatalog, known?: KnownSpelling): AlignedSchemas {
    const plain = { database: plainTables(database, catalog), script: plainTables(script, catalog) };
    const learned = known && {
        written: readSchema(known.written, dialect),
        printed: readSchema(known.printed, dialect),
    };
    const spelling = learned && learnSpelling(plainTables(learned.printed, catalog), plainTables(learned.written, catalog));
    const objects = alignObjects(database.objects, script.objects.filter(catalog.readsObject), catalog, learned);

    return {
        script: { ...script, tables: plain.script.map(withoutUnreadParts), objects: objects.script },
        database: {
            ...database,
            tables: plain.database.map((table) => withoutUnreadParts(spelling ? translate(table, spelling) : table)),
            objects: objects.database,
        },
        notCompared: [
            ...script.tables.flatMap((table) => table.unreadParts.map((part) => `${table.name.sql}: ${part.sql}`)),
            ...script.objects.filter((object) => !catalog.readsObject(object)).map(({ label }) => label),
        ],
    };
}

const withoutUnreadParts = (table: Table): Table => ({ ...table, unreadParts: [] });

const plainTables = (schema: Schema, catalog: DatabaseCatalog): Table[] => schema.tables.map((table) => plainTable(table, catalog));

function plainTable(table: Table, catalog: DatabaseCatalog): Table {
    const plain = (words: SqlWords) => sortLists(expressionForm(catalog.plainExpression(words)));
    const { constraints, indexes } = catalog.plainKeys?.(table) ?? table;
    return {
        ...table,
        columns: table.columns.map((column) => ({
            ...column,
            default: column.default && plain(column.default),
            generated: column.generated && plain(column.generated),
            attributes: column.attributes.map(plain),
        })),
        constraints: constraints.map((constraint) => ({ ...constraint, expression: constraint.expression && plain(constraint.expression) })),
        indexes: indexes.map((index) => ({ ...index, definition: plain(index.definition) })),
    };
}

/**
 * Leaves out of the tables of the database, which is `side` of the match, what it adds by itself: an index nobody wrote, and
 * the options it always writes out.
 */
export function withoutAdditions(match: SchemaMatch, side: 'before' | 'after', catalog: DatabaseCatalog): SchemaMatch {
    const other = side === 'before' ? 'after' : 'before';
    return { ...match, tables: match.tables.map((table) => ({ ...table, [side]: likeWritten(table[side], table[other], catalog) })) };
}

function likeWritten(table: Table, written: Table, catalog: DatabaseCatalog): Table {
    const isWritten = (index: Index) => written.indexes.some(({ name, definition }) => hasSameWords(definition, index.definition) || (name && name.key === index.name?.key));
    const hasAllWritten = catalog.writesAllOptions && written.options.every((word) => table.options.includes(word));
    return {
        ...table,
        indexes: table.indexes.filter((index) => isWritten(index) || !catalog.isImpliedIndex(index, table)),
        options: hasAllWritten ? written.options : table.options,
    };
}

/** The facts about an item, by what the database writes for it: how the script wrote the same thing. */
type Spelling = ReadonlyMap<string, Partial<Column & Constraint & Index>>;

const columnFacts = ({ type, isNullable, default: value, generated, attributes }: Column) => ({ type, isNullable, default: value, generated, attributes });
const constraintFacts = ({ expression, options }: Constraint) => ({ expression, options });
const indexFacts = ({ definition }: Index) => ({ definition });

const columnId = (table: Table, column: Column) => JSON.stringify([table.name.key, column.key, columnFacts(column)]);
const constraintId = (table: Table, constraint: Constraint) => JSON.stringify([table.name.key, constraint.kind, constraint.columns, constraintFacts(constraint)]);
const indexId = (table: Table, index: Index) => JSON.stringify([table.name.key, index.kind, indexFacts(index)]);

function learnSpelling(printed: readonly Table[], written: readonly Table[]): Spelling {
    const spelling = new Map<string, Partial<Column & Constraint & Index>>();
    for (const table of printed) {
        const original = written.find((other) => other.name.key === table.name.key);
        if (!original) continue;
        for (const column of table.columns) {
            const same = original.columns.find((other) => other.key === column.key);
            if (same) spelling.set(columnId(table, column), columnFacts(same));
        }
        for (const [one, other] of pairLeftOver(table.constraints, original.constraints, (item) => constraintId(table, item), ({ kind, columns }) => JSON.stringify([kind, columns]))) {
            spelling.set(constraintId(table, one), constraintFacts(other));
        }
        for (const [one, other] of pairLeftOver(table.indexes, original.indexes, (item) => indexId(table, item), ({ kind }) => kind)) {
            spelling.set(indexId(table, one), indexFacts(other));
        }
    }
    return spelling;
}

/** Pairs what is spelled differently: by name, or in the order it stands in among what is alike. */
function pairLeftOver<Item extends Constraint | Index>(printed: readonly Item[], written: readonly Item[], idOf: (item: Item) => string, likeness: (item: Item) => string): [Item, Item][] {
    const isIn = (items: readonly Item[]) => (item: Item) => items.some((other) => idOf(other) === idOf(item));
    const left = written.filter((item) => !isIn(printed)(item));
    return printed
        .filter((item) => !isIn(written)(item))
        .flatMap((item): [Item, Item][] => {
            const byName = left.findIndex((other) => item.name !== undefined && other.name?.key === item.name.key);
            const at = byName !== -1 ? byName : left.findIndex((other) => likeness(other) === likeness(item) && (!other.name || !item.name));
            return at === -1 ? [] : [[item, left.splice(at, 1)[0]]];
        });
}

function translate(table: Table, spelling: Spelling): Table {
    return {
        ...table,
        columns: table.columns.map((column) => ({ ...column, ...spelling.get(columnId(table, column)) })),
        constraints: table.constraints.map((constraint) => ({ ...constraint, ...spelling.get(constraintId(table, constraint)) })),
        indexes: table.indexes.map((index) => ({ ...index, ...spelling.get(indexId(table, index)) })),
    };
}

/** An object is compared word for word when it is known how the database writes what the script said, and by its plain form when it is not. */
function alignObjects(
    database: readonly SchemaObject[],
    script: readonly SchemaObject[],
    catalog: DatabaseCatalog,
    learned?: { written: Schema; printed: Schema }
): { database: SchemaObject[]; script: SchemaObject[] } {
    const plain = (object: SchemaObject) => plainObject(object, catalog);
    const byKey = (objects: readonly SchemaObject[] = []) => new Map(objects.map((object) => [plain(object).key, object]));
    const [printed, written] = [byKey(learned?.printed.objects), byKey(learned?.written.objects)];

    const known = new Set<string>();
    const alignedDatabase = database.map((object) => {
        const form = plain(object);
        const original = written.get(form.key);
        if (!original || !hasSameWords(printed.get(form.key)?.words, object.words)) return form;
        known.add(form.key);
        return { ...form, words: original.words };
    });
    const alignedScript = script.map((object) => {
        const form = plain(object);
        return known.has(form.key) ? { ...form, words: object.words } : form;
    });
    return { database: alignedDatabase, script: alignedScript };
}

/** The names of the schemas that a script uses, besides the default one. */
export const schemasIn = (schema: Schema): string[] => [
    ...new Set([
        ...schema.tables.flatMap(({ name }) => name.schemaName ?? []),
        ...schema.objects.flatMap(({ kind, label }) => (kind === 'schema' ? [label] : [])),
    ]),
];

