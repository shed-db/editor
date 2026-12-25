import type { Dialect } from '../dialects/dialect';
import type { Column, Constraint, Identifier, Index, SchemaObject, Table, UnreadPart } from '../schema/types';
import { findAffectedKeys, type KeptKeys } from './affectedKeys';
import { findAffectedViews } from './affectedViews';
import type { SchemaChange } from './changes';
import { hasSameWords } from './sameWords';
import type { SchemaMatch, TableMatch } from './schemaMatch';
import { constraintSignature, indexSignature, newNamesIn, UNCHANGED_NAMES, type NewNames } from './signatures';

/** What differs between the two schemas of a match, whatever a database has to do to change it. */
export const findDifferences = (match: SchemaMatch, dialect: Dialect): SchemaChange[] =>
    compareSchemas(match, { ...dialect, needsRebuild: () => false, grammar: { ...dialect.grammar, dropsWithColumns: () => false } });

/** The changes a migration has to make to get from one schema of a match to the other. What is only written differently is no change. */
export function compareSchemas(match: SchemaMatch, dialect: Dialect): SchemaChange[] {
    const names = newNamesIn(match);
    const tables = match.tables.map((table) => compareTables(table, match, names, dialect));
    const rebuiltTables = new Set(tables.flatMap(({ changes }) => changes.flatMap((change) => (change.kind === 'tableRebuilt' ? [change.to.name.key] : []))));
    return [
        ...compareObjects(match.before.objects, match.after.objects, rebuiltTables),
        ...findAffectedViews(match).map((view): SchemaChange => ({ kind: 'viewAffected', view })),
        ...match.addedTables.flatMap(addTable),
        ...findAffectedKeys(tables.map(({ kept }) => kept), match, rebuiltTables),
        ...tables.flatMap(({ changes }) => changes),
        // The last table can refer to the ones before it, so it goes first.
        ...match.removedTables.toReversed().flatMap(removeTable),
    ];

    /** CREATE TABLE brings all that is written inside it; what the script adds in statements of its own is added after it. */
    function addTable(table: Table): SchemaChange[] {
        return [
            { kind: 'tableAdded', table },
            ...table.columns.filter(isOwnStatement).map((column): SchemaChange => ({ kind: 'columnAdded', table, column, needsNewTable: true, isTableNew: true })),
            ...addOwnStatements(table, true),
        ];
    }

    /** A foreign key in a statement of its own can point at a later table, so it has to go before either table does. */
    function removeTable(table: Table): SchemaChange[] {
        const foreignKeys = table.constraints.filter((constraint) => constraint.kind === 'foreignKey' && isOwnStatement(constraint));
        return [...foreignKeys.map((constraint): SchemaChange => ({ kind: 'constraintRemoved', table, constraint })), { kind: 'tableRemoved', table }];
    }
}

const isOwnStatement = (item: { writtenIn: string }) => item.writtenIn === 'statement';

const addOwnStatements = (table: Table, isTableNew: boolean): SchemaChange[] => [
    ...table.constraints.filter(isOwnStatement).map((constraint): SchemaChange => ({ kind: 'constraintAdded', table, constraint, isTableNew })),
    ...table.indexes.filter(isOwnStatement).map((index): SchemaChange => ({ kind: 'indexAdded', table, index, isTableNew })),
];

function compareTables(match: TableMatch, schemas: SchemaMatch, names: NewNames, dialect: Dialect): { changes: SchemaChange[]; kept: KeptKeys } {
    const { before, after, addedColumns, removedColumns } = match;
    const renames: SchemaChange[] = [];
    const changes: SchemaChange[] = [];
    if (match.rename) renames.push({ kind: 'tableRenamed', from: before, to: after, isConfirmed: match.rename.isConfirmed });

    for (const column of match.columns) {
        if (column.rename) renames.push({ kind: 'columnRenamed', table: after, from: column.before, to: column.after, isConfirmed: column.rename.isConfirmed });
        if (!isSameColumn(column.before, column.after)) changes.push({ kind: 'columnChanged', table: after, from: column.before, to: column.after });
    }
    const newTables = new Set(schemas.addedTables.map((table) => table.name.key));
    for (const column of addedColumns) {
        const needsNewTable = after.constraints.some(({ onColumn, references }) => onColumn === column.key && references !== undefined && newTables.has(references.table.key));
        changes.push({ kind: 'columnAdded', table: after, column, needsNewTable });
    }
    changes.push(...removedColumns.map((column): SchemaChange => ({ kind: 'columnRemoved', table: after, column })));

    const removedKeys = removedColumns.map((column) => column.key);
    const comesWithColumn = ({ writtenIn, onColumn }: Constraint | Index) => writtenIn === 'column' && addedColumns.some(({ key }) => key === onColumn);
    const constraints = compareItems(
        before.constraints,
        after.constraints,
        (constraint) => constraintSignature(constraint, before, schemas.before, constraint.kind === 'check' && !dialect.grammar.checksFollowRenames ? UNCHANGED_NAMES : names),
        (constraint) => constraintSignature(constraint, after, schemas.after, UNCHANGED_NAMES)
    );
    // Tables go before columns, so a foreign key to a table that goes cannot wait for its column.
    const removedTables = new Set(schemas.removedTables.map((table) => table.name.key));
    for (const constraint of constraints.removed) {
        const blocksTable = constraint.references !== undefined && removedTables.has(constraint.references.table.key);
        if (blocksTable || !dialect.grammar.dropsWithColumns(constraint, removedKeys)) changes.push({ kind: 'constraintRemoved', table: before, constraint });
    }
    for (const constraint of constraints.added) {
        if (!comesWithColumn(constraint)) changes.push({ kind: 'constraintAdded', table: after, constraint });
    }

    const indexes = compareItems(
        before.indexes,
        after.indexes,
        (index) => indexSignature(index, before, names),
        (index) => indexSignature(index, after, UNCHANGED_NAMES)
    );
    for (const index of indexes.removed) {
        if (!dialect.grammar.dropsWithColumns(index, removedKeys)) changes.push({ kind: 'indexRemoved', table: before, index });
    }
    changes.push(...indexes.added.filter((index) => !comesWithColumn(index)).map((index): SchemaChange => ({ kind: 'indexAdded', table: after, index })));

    if (!hasSameWords(before.options, after.options)) changes.push({ kind: 'tableOptionsChanged', from: before, to: after });
    const added = partsNotIn(before.unreadParts, after.unreadParts);
    const removed = partsNotIn(after.unreadParts, before.unreadParts);
    if (added.length + removed.length > 0) changes.push({ kind: 'unreadPartsChanged', table: after, added, removed });

    const kept = { table: match, constraints: constraints.kept, indexes: indexes.kept };
    if (!changes.some((change) => dialect.needsRebuild(change))) return { changes: [...renames, ...changes], kept };
    return { changes: [...renames, { kind: 'tableRebuilt', from: before, to: after, columns: match.columns, removedColumns }, ...addOwnStatements(after, false)], kept };
}

const partsNotIn = (known: readonly UnreadPart[], parts: readonly UnreadPart[]) =>
    parts.filter((part) => !known.some((other) => hasSameWords(other.words, part.words)));

function isSameColumn(before: Column, after: Column): boolean {
    return (
        before.isNullable === after.isNullable &&
        hasSameWords(before.type, after.type) &&
        hasSameWords(before.default, after.default) &&
        hasSameWords(before.generated, after.generated) &&
        before.attributes.length === after.attributes.length &&
        before.attributes.every((attribute, index) => hasSameWords(attribute, after.attributes[index]))
    );
}

/**
 * Pairs items that say the same, and gives the pairs and the ones that are left. A name counts only when both sides give one: leaving it
 * to the database and writing it down is the same item.
 */
function compareItems<Item extends { name?: Identifier }>(
    before: readonly Item[],
    after: readonly Item[],
    signatureBefore: (item: Item) => string,
    signatureAfter: (item: Item) => string
): { added: Item[]; removed: Item[]; kept: [Item, Item][] } {
    const removed = [...before];
    const kept: [Item, Item][] = [];
    const added = after.filter((item) => {
        const signature = signatureAfter(item);
        const isSame = (other: Item) => signatureBefore(other) === signature && (!other.name || !item.name || other.name.key === item.name.key);
        const index = removed.findIndex(isSame);
        if (index !== -1) kept.push([removed.splice(index, 1)[0], item]);
        return index === -1;
    });
    return { added, removed, kept };
}

/** A trigger goes with its table, so one on a table that is made again has to be made again too. */
function compareObjects(before: readonly SchemaObject[], after: readonly SchemaObject[], rebuiltTables: ReadonlySet<string>): SchemaChange[] {
    const old = new Map(before.map((object) => [object.key, object]));
    const current = new Map(after.map((object) => [object.key, object]));
    const removed = [...old.values()].filter((object) => !current.has(object.key));
    return [
        ...removed.map((object): SchemaChange => ({ kind: 'objectRemoved', object })),
        ...[...current.values()].flatMap((object): SchemaChange[] => {
            const same = old.get(object.key);
            if (!same) return [{ kind: 'objectAdded', object }];
            if (!hasSameWords(same.words, object.words)) return [{ kind: 'objectChanged', from: same, to: object }];
            return object.onTableKey !== undefined && rebuiltTables.has(object.onTableKey) ? [{ kind: 'objectAdded', object }] : [];
        }),
    ];
}
