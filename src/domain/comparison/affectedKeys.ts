import { nameWord } from '../reading/names';
import { targetColumnsOf } from '../schema/queries';
import type { Column, Constraint, Index } from '../schema/types';
import type { SchemaChange, WhyAffected } from './changes';
import { hasSameWords } from './sameWords';
import type { SchemaMatch, TableMatch } from './schemaMatch';

/** The constraints and indexes of a table that are the same before and after. */
export interface KeptKeys {
    table: TableMatch;
    constraints: (readonly [before: Constraint, after: Constraint])[];
    indexes: (readonly [before: Index, after: Index])[];
}

/**
 * The keys, checks and indexes that stay as they are, but stand on a column that changes or a table that is made again. A
 * database can refuse the change for as long as they are there.
 */
export function findAffectedKeys(kept: readonly KeptKeys[], match: SchemaMatch, rebuiltTables: ReadonlySet<string>): SchemaChange[] {
    const tables = new Map(match.tables.map((table) => [table.after.name.key, table]));
    const whyColumns = (tableKey: string, isUsed: (column: Column) => boolean): WhyAffected | undefined => {
        const reasons = tables.get(tableKey)?.columns.flatMap(({ before, after }) => (isUsed(after) ? (whyColumn(before, after) ?? []) : []));
        return reasons?.includes('type') ? 'type' : reasons?.[0];
    };

    return kept.flatMap(({ table, constraints, indexes }) => {
        const tableKey = table.after.name.key;
        const isRebuilt = rebuiltTables.has(tableKey);
        return [
            ...constraints.flatMap(([from, to]): SchemaChange[] => {
                const targetKey = to.references?.table.key;
                const isTargetRebuilt = targetKey !== undefined && rebuiltTables.has(targetKey);
                const why =
                    (isTargetRebuilt && !isRebuilt ? 'rebuild' : undefined) ??
                    (isRebuilt ? undefined : whyColumns(tableKey, ({ key }) => to.columns.includes(key) || (to.expression?.includes(nameWord(key)) ?? false))) ??
                    (targetKey === undefined ? undefined : whyColumns(targetKey, ({ key }) => targetColumnsOf(match.after, to).includes(key)));
                return why ? [{ kind: 'constraintAffected', from: { table: table.before, constraint: from }, to: { table: table.after, constraint: to }, why }] : [];
            }),
            ...indexes.flatMap(([from, to]): SchemaChange[] => {
                const why = isRebuilt ? undefined : whyColumns(tableKey, ({ key }) => to.definition.includes(nameWord(key)));
                return why ? [{ kind: 'indexAffected', from: { table: table.before, index: from }, to: { table: table.after, index: to }, why }] : [];
            }),
        ];
    });
}

function whyColumn(before: Column, after: Column): WhyAffected | undefined {
    if (!hasSameWords(before.type, after.type)) return 'type';
    return before.isNullable === after.isNullable ? undefined : 'nullability';
}
