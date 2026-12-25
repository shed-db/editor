import type { SchemaMatch } from '../comparison/schemaMatch';
import { displayName } from '../schema/queries';
import type { Schema, SchemaObject, Table } from '../schema/types';

/** A table, view or other object that only one of the two has. */
export interface OneSidedItem {
    id: string;
    /** `table`, `view`. */
    what: string;
    name: string;
    isIn: 'database' | 'script';
}

type Side = Pick<Schema, 'tables' | 'objects'>;

const tableId = (table: Table) => `table ${table.name.key}`;

/** What `before` has and `after` does not. A trigger or a policy on such a table is a part of it, and not named. */
export function itemsOnlyIn(before: SchemaMatch, isIn: OneSidedItem['isIn']): OneSidedItem[] {
    const { tables, objects } = partsOnlyInBefore(before);
    const lost = new Set(tables.map(({ name }) => name.key));
    return [
        ...tables.map((table): OneSidedItem => ({ id: tableId(table), what: 'table', name: displayName(table.name), isIn })),
        ...objects.filter(({ onTableKey }) => !lost.has(onTableKey ?? '')).map((object): OneSidedItem => ({ id: object.key, what: object.kind, name: object.label, isIn })),
    ];
}

function partsOnlyInBefore({ before, after, removedTables }: SchemaMatch): Side {
    const keys = new Set(after.objects.map(({ key }) => key));
    return { tables: removedTables, objects: before.objects.filter(({ key }) => !keys.has(key)) };
}

/** The schema a change goes to, with what only the other one has, so that the change leaves that alone. All but `given` is kept. */
export function keepOneSided(match: SchemaMatch, given: ReadonlySet<string>): Schema {
    const { tables, objects } = partsOnlyInBefore(match);
    const keptTables = tables.filter((table) => !given.has(tableId(table)));
    const goneTables = new Set(tables.filter((table) => !keptTables.includes(table)).map(({ name }) => name.key));
    const keptObjects = objects.filter(({ key, onTableKey }) => !given.has(key) && !goneTables.has(onTableKey ?? ''));
    // What is kept can use what the schema has, and not the other way around, so it comes after it.
    const end = Math.max(0, ...[...match.after.tables, ...match.after.objects].map(({ range }) => range.end));
    const afterAll = <Item extends Table | SchemaObject>(item: Item): Item => ({ ...item, range: { start: item.range.start + end, end: item.range.end + end } });
    return { ...match.after, tables: [...match.after.tables, ...keptTables], objects: [...match.after.objects, ...keptObjects.map(afterAll)] };
}
