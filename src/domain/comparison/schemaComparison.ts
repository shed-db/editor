import type { Dialect } from '../dialects/dialect';
import type { Column, Identifier, SchemaObject, UnreadPart } from '../schema/types';
import { findAffectedViews } from './affectedViews';
import type { SchemaChange } from './changes';
import { hasSameWords } from './sameWords';
import type { SchemaMatch, TableMatch } from './schemaMatch';
import { constraintSignature, indexSignature, newNamesIn, UNCHANGED_NAMES, type NewNames } from './signatures';

/** Everything that differs between the two schemas of a match. What is only written differently is no change. */
export function compareSchemas(match: SchemaMatch, dialect: Dialect): SchemaChange[] {
    const names = newNamesIn(match);
    return [
        ...compareObjects(match.before.objects, match.after.objects),
        ...findAffectedViews(match).map((view): SchemaChange => ({ kind: 'viewAffected', view })),
        ...match.addedTables.flatMap(addTable),
        ...match.tables.flatMap((table) => compareTables(table, match, names, dialect)),
        // The last table can refer to the ones before it, so it goes first.
        ...match.removedTables.toReversed().flatMap(removeTable),
    ];

    /** CREATE TABLE brings all that is written inside it; what the script adds in statements of its own is added after it. */
    function addTable(table: SchemaMatch['addedTables'][number]): SchemaChange[] {
        return [
            { kind: 'tableAdded', table },
            ...table.columns.filter(isOwnStatement).map((column): SchemaChange => ({ kind: 'columnAdded', table, column, needsNewTable: true })),
            ...table.constraints.filter(isOwnStatement).map((constraint): SchemaChange => ({ kind: 'constraintAdded', table, constraint })),
            ...table.indexes.filter(isOwnStatement).map((index): SchemaChange => ({ kind: 'indexAdded', table, index })),
        ];
    }

    /** A foreign key in a statement of its own can point at a later table, so it has to go before either table does. */
    function removeTable(table: SchemaMatch['removedTables'][number]): SchemaChange[] {
        const foreignKeys = table.constraints.filter((constraint) => constraint.kind === 'foreignKey' && isOwnStatement(constraint));
        return [...foreignKeys.map((constraint): SchemaChange => ({ kind: 'constraintRemoved', table, constraint })), { kind: 'tableRemoved', table }];
    }
}

const isOwnStatement = (item: { writtenIn: string }) => item.writtenIn === 'statement';

function compareTables(match: TableMatch, schemas: SchemaMatch, names: NewNames, dialect: Dialect): SchemaChange[] {
    const { before, after, addedColumns, removedColumns } = match;
    const changes: SchemaChange[] = [];
    if (match.rename) changes.push({ kind: 'tableRenamed', from: before, to: after, isConfirmed: match.rename.isConfirmed });

    for (const column of match.columns) {
        if (column.rename) changes.push({ kind: 'columnRenamed', table: after, from: column.before, to: column.after, isConfirmed: column.rename.isConfirmed });
        if (!isSameColumn(column.before, column.after)) changes.push({ kind: 'columnChanged', table: after, from: column.before, to: column.after });
    }
    const newTables = new Set(schemas.addedTables.map((table) => table.name.key));
    for (const column of addedColumns) {
        const needsNewTable = after.constraints.some(({ onColumn, references }) => onColumn === column.key && references !== undefined && newTables.has(references.table.key));
        changes.push({ kind: 'columnAdded', table: after, column, needsNewTable });
    }
    changes.push(...removedColumns.map((column): SchemaChange => ({ kind: 'columnRemoved', table: after, column })));

    const removedKeys = removedColumns.map((column) => column.key);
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
        const comesWithColumn = constraint.writtenIn === 'column' && addedColumns.some((column) => column.key === constraint.onColumn);
        if (!comesWithColumn) changes.push({ kind: 'constraintAdded', table: after, constraint });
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
    changes.push(...indexes.added.map((index): SchemaChange => ({ kind: 'indexAdded', table: after, index })));

    if (!hasSameWords(before.options, after.options)) changes.push({ kind: 'tableOptionsChanged', from: before, to: after });
    const added = partsNotIn(before.unreadParts, after.unreadParts);
    const removed = partsNotIn(after.unreadParts, before.unreadParts);
    if (added.length + removed.length > 0) changes.push({ kind: 'unreadPartsChanged', table: after, added, removed });
    return changes;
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
 * Pairs items that say the same, and gives the ones that are left. A name counts only when both sides give one: leaving it
 * to the database and writing it down is the same item.
 */
function compareItems<Item extends { name?: Identifier }>(
    before: readonly Item[],
    after: readonly Item[],
    signatureBefore: (item: Item) => string,
    signatureAfter: (item: Item) => string
): { added: Item[]; removed: Item[] } {
    const removed = [...before];
    const added = after.filter((item) => {
        const signature = signatureAfter(item);
        const isSame = (other: Item) => signatureBefore(other) === signature && (!other.name || !item.name || other.name.key === item.name.key);
        const index = removed.findIndex(isSame);
        if (index !== -1) removed.splice(index, 1);
        return index === -1;
    });
    return { added, removed };
}

function compareObjects(before: readonly SchemaObject[], after: readonly SchemaObject[]): SchemaChange[] {
    const old = new Map(before.map((object) => [object.key, object]));
    const current = new Map(after.map((object) => [object.key, object]));
    const removed = [...old.values()].filter((object) => !current.has(object.key));
    return [
        ...removed.map((object): SchemaChange => ({ kind: 'objectRemoved', object })),
        ...[...current.values()].flatMap((object): SchemaChange[] => {
            const same = old.get(object.key);
            if (!same) return [{ kind: 'objectAdded', object }];
            return hasSameWords(same.words, object.words) ? [] : [{ kind: 'objectChanged', from: same, to: object }];
        }),
    ];
}
