import { displayName } from '../schema/queries';
import type { Constraint, Index, Table } from '../schema/types';
import type { SchemaChange } from './changes';

/** A change in a few words, for a list that a person reads. */
export interface ChangeSummary {
    action: 'added' | 'removed' | 'changed' | 'renamed';
    /** What it is: `table`, `column`, `foreign key`, `view`. */
    what: string;
    /** `users`, `users.email`. */
    name: string;
    /** The SQL of it before and after, where there is something to see. */
    before?: string;
    after?: string;
}

const CONSTRAINTS: Record<Constraint['kind'], string> = { primaryKey: 'primary key', unique: 'unique key', foreignKey: 'foreign key', check: 'check', exclude: 'exclusion' };

/** Sums up what `findDifferences` gives. */
export function summarizeChanges(changes: readonly SchemaChange[]): ChangeSummary[] {
    return changes.flatMap((change): ChangeSummary[] => {
        switch (change.kind) {
            case 'tableAdded':
                return [{ action: 'added', what: 'table', name: displayName(change.table.name), after: change.table.createSql }];
            case 'tableRemoved':
                return [{ action: 'removed', what: 'table', name: displayName(change.table.name), before: change.table.createSql }];
            case 'tableRenamed':
                return [{ action: 'renamed', what: 'table', name: displayName(change.to.name), before: change.from.name.sql, after: change.to.name.sql }];
            case 'tableOptionsChanged':
                return [{ action: 'changed', what: 'table options', name: displayName(change.to.name), before: change.from.optionsSql, after: change.to.optionsSql }];
            case 'unreadPartsChanged':
                return [{ action: 'changed', what: 'table', name: displayName(change.table.name), before: sqlOf(change.removed), after: sqlOf(change.added) }];
            case 'columnAdded':
                return change.isTableNew ? [] : [{ action: 'added', what: 'column', name: columnName(change.table, change.column.name), after: change.column.definitionSql }];
            case 'columnRemoved':
                return [{ action: 'removed', what: 'column', name: columnName(change.table, change.column.name), before: change.column.definitionSql }];
            case 'columnRenamed':
                return [{ action: 'renamed', what: 'column', name: columnName(change.table, change.to.name), before: change.from.sql, after: change.to.sql }];
            case 'columnChanged':
                return [{ action: 'changed', what: 'column', name: columnName(change.table, change.to.name), before: change.from.definitionWithoutConstraintsSql, after: change.to.definitionWithoutConstraintsSql }];
            case 'constraintAdded':
                return change.isTableNew ? [] : [{ action: 'added', what: CONSTRAINTS[change.constraint.kind], name: keyName(change.table, change.constraint), after: change.constraint.definitionSql }];
            case 'constraintRemoved':
                return [{ action: 'removed', what: CONSTRAINTS[change.constraint.kind], name: keyName(change.table, change.constraint), before: change.constraint.definitionSql }];
            case 'indexAdded':
                return change.isTableNew ? [] : [{ action: 'added', what: 'index', name: keyName(change.table, change.index), after: change.index.definitionSql }];
            case 'indexRemoved':
                return [{ action: 'removed', what: 'index', name: keyName(change.table, change.index), before: change.index.definitionSql }];
            case 'objectAdded':
                return [{ action: 'added', what: change.object.kind, name: change.object.label, after: change.object.sql }];
            case 'objectRemoved':
                return [{ action: 'removed', what: change.object.kind, name: change.object.label, before: change.object.sql }];
            case 'objectChanged':
                return [{ action: 'changed', what: change.to.kind, name: change.to.label, before: change.from.sql, after: change.to.sql }];
            case 'viewAffected':
            case 'constraintAffected':
            case 'indexAffected':
            case 'tableRebuilt':
                return [];
        }
    });
}

const sqlOf = (parts: readonly { sql: string }[]) => parts.map(({ sql }) => sql).join('\n');
const columnName = (table: Table, column: string) => `${displayName(table.name)}.${column}`;
const keyName = (table: Table, key: Constraint | Index) => (key.name ? `${displayName(table.name)}.${key.name.name}` : `${displayName(table.name)} (${key.columns.join(', ')})`);
