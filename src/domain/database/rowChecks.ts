import type { SchemaChange } from '../comparison/changes';
import type { SchemaMatch } from '../comparison/schemaMatch';
import type { Dialect, RowRules } from '../dialects/dialect';
import { nameWord } from '../reading/names';
import { displayName, findColumn, targetColumnsOf } from '../schema/queries';
import type { Column, Constraint, Index, SqlWords, Table } from '../schema/types';

/** A question to the rows of a database: how many would stand in the way of a change, or be lost by it? */
export interface RowCheck {
    /** One query that gives one number. It runs before the change, so it uses the names the database has now. */
    sql: string;
    /** `blocks`: the change fails on such a row. `warns`: it goes through, and the user has to know. */
    ifFound: 'blocks' | 'warns';
    /** What to say when there are that many. */
    describe(count: number): string;
}

/** The questions to ask before these differences are taken away. */
export function findRowChecks(changes: readonly SchemaChange[], match: SchemaMatch, dialect: Dialect, rules: RowRules): RowCheck[] {
    const matches = new Map(match.tables.map((table) => [table.after.name.key, table]));

    /** The table as it is in the database now. Undefined when it is new, and has no rows. */
    const tableNow = (table: Table) => matches.get(table.name.key)?.before;
    /** The column as the database names it now. Undefined when it is new. */
    const columnNow = (table: Table, key: string) => matches.get(table.name.key)?.columns.find(({ after }) => after.key === key)?.before.sql;
    const columnsNow = (table: Table, keys: readonly string[]): string[] | undefined => {
        const columns = keys.flatMap((key) => columnNow(table, key) ?? []);
        return columns.length === keys.length && keys.length > 0 ? columns : undefined;
    };
    const nameOf = (table: Table, keys: readonly string[]) => `${displayName(table.name)} (${keys.map((key) => findColumn(table, key)?.name ?? key).join(', ')})`;

    return changes.flatMap((change): RowCheck[] => {
        switch (change.kind) {
            case 'tableRemoved':
                return [{ sql: count(change.table), ifFound: 'warns', describe: (found) => `${rows(found)} of ${displayName(change.table.name)} will be deleted with the table.` }];
            case 'columnRemoved':
                return checkRemovedColumn(change.table, change.column);
            case 'columnAdded':
                return checkRequiredColumn(change.table, change.column);
            case 'columnChanged':
                return checkChangedColumn(change.table, change.from, change.to);
            case 'constraintAdded':
                return checkConstraint(change.table, change.constraint);
            case 'indexAdded':
                return change.index.kind === 'unique' && isPlain(change.index) ? checkDuplicates(change.table, change.index.columns) : [];
            default:
                return [];
        }
    });

    function checkRemovedColumn(table: Table, column: Column): RowCheck[] {
        const before = tableNow(table);
        if (!before) return [];
        return [{ sql: `${count(before)} WHERE ${column.sql} IS NOT NULL`, ifFound: 'warns', describe: (found) => `${rows(found)} of ${displayName(table.name)} will lose the value in ${column.name}.` }];
    }

    function checkRequiredColumn(table: Table, column: Column): RowCheck[] {
        const before = tableNow(table);
        if (!before || column.isNullable || column.default || dialect.grammar.fillsItself(column, table)) return [];
        const name = `${displayName(table.name)}.${column.name}`;
        return [
            rules.fillsRequiredColumns
                ? { sql: count(before), ifFound: 'warns', describe: (found) => `${rows(found)} will get an empty value in ${name}, which refuses NULL and has no default.` }
                : { sql: count(before), ifFound: 'blocks', describe: (found) => `${name} refuses NULL and has no default, and there ${found === 1 ? 'is 1 row' : `are ${found} rows`} without a value for it.` },
        ];
    }

    function checkChangedColumn(table: Table, from: Column, to: Column): RowCheck[] {
        const before = tableNow(table);
        if (!before) return [];
        const name = `${displayName(table.name)}.${to.name}`;
        const checks: RowCheck[] = [];
        if (from.isNullable && !to.isNullable) {
            checks.push({ sql: `${count(before)} WHERE ${from.sql} IS NULL`, ifFound: 'blocks', describe: (found) => `${rows(found)} ${found === 1 ? 'has' : 'have'} no value in ${name}, which will refuse NULL.` });
        }
        if (from.type.join(' ') === to.type.join(' ')) return checks;
        const length = lengthOf(to.type);
        const condition = length === undefined ? rules.doesNotConvert(from.sql, to.type) : isShorter(length, from.type) ? `${rules.lengthOf(from.sql)} > ${length}` : undefined;
        if (condition === undefined) return checks;
        const why = length === undefined ? `does not become ${to.typeSql}` : `is longer than ${length}`;
        return [...checks, { sql: `${count(before)} WHERE ${from.sql} IS NOT NULL AND ${condition}`, ifFound: 'blocks', describe: (found) => `The value of ${name} ${why} in ${rows(found)}.` }];
    }

    function checkConstraint(table: Table, constraint: Constraint): RowCheck[] {
        switch (constraint.kind) {
            case 'primaryKey':
            case 'unique':
                return checkDuplicates(table, constraint.columns);
            case 'foreignKey':
                return checkOrphans(table, constraint);
            case 'check':
            case 'exclude':
                return checkCondition(table, constraint);
        }
    }

    function checkDuplicates(table: Table, keys: readonly string[]): RowCheck[] {
        const [before, columns] = [tableNow(table), columnsNow(table, keys)];
        if (!before || !columns) return [];
        const withValue = rules.uniqueCountsNulls ? '' : ` WHERE ${columns.map((column) => `${column} IS NOT NULL`).join(' AND ')}`;
        return [
            {
                sql: `SELECT COUNT(*) FROM (SELECT 1 AS one FROM ${before.name.sql}${withValue} GROUP BY ${columns.join(', ')} HAVING COUNT(*) > 1) repeated`,
                ifFound: 'blocks',
                describe: (found) => `${found === 1 ? '1 value' : `${found} values`} of ${nameOf(table, keys)} ${found === 1 ? 'is' : 'are'} there more than once, and will have to be unique.`,
            },
        ];
    }

    function checkOrphans(table: Table, constraint: Constraint): RowCheck[] {
        const [before, columns] = [tableNow(table), columnsNow(table, constraint.columns)];
        const target = match.after.tables.find(({ name }) => name.key === constraint.references?.table.key);
        if (!before || !columns || !target) return [];
        const targetKeys = targetColumnsOf(match.after, constraint);
        const [targetBefore, targetColumns] = [tableNow(target), columnsNow(target, targetKeys)];
        const hasParent = targetBefore && targetColumns && targetColumns.length === columns.length;
        const isOrphan = hasParent ? ` AND NOT EXISTS (SELECT 1 FROM ${targetBefore.name.sql} parent WHERE ${targetColumns.map((column, index) => `parent.${column} = child.${columns[index]}`).join(' AND ')})` : '';
        return [
            {
                sql: `SELECT COUNT(*) FROM ${before.name.sql} child WHERE ${columns.map((column) => `child.${column} IS NOT NULL`).join(' AND ')}${isOrphan}`,
                ifFound: 'blocks',
                describe: (found) => `${rows(found)} of ${nameOf(table, constraint.columns)} ${found === 1 ? 'points' : 'point'} at a row that is not in ${displayName(target.name)}.`,
            },
        ];
    }

    /** Asked in the words of the script, so only when the columns in it are there and have the same name. */
    function checkCondition(table: Table, constraint: Constraint): RowCheck[] {
        const before = tableNow(table);
        const condition = conditionOf(constraint);
        const changed = [...(matches.get(table.name.key)?.addedColumns ?? []), ...(matches.get(table.name.key)?.columns ?? []).flatMap(({ after, rename }) => (rename ? [after] : []))];
        if (!before || !condition || changed.some(({ key }) => constraint.expression?.includes(nameWord(key)))) return [];
        return [{ sql: `${count(before)} WHERE NOT (${condition})`, ifFound: 'blocks', describe: (found) => `${rows(found)} of ${displayName(table.name)} ${found === 1 ? 'does' : 'do'} not pass the check ${condition}.` }];
    }
}

const count = (table: Table) => `SELECT COUNT(*) FROM ${table.name.sql}`;

const rows = (found: number) => (found === 1 ? '1 row' : `${found} rows`);

/** `price > 0` of `CONSTRAINT price_ok CHECK (price > 0)`. */
const conditionOf = ({ kind, definitionSql }: Constraint): string | undefined => (kind === 'check' ? /\bCHECK\s*\((.*)\)\s*$/is.exec(definitionSql)?.[1] : undefined);

/** An index on columns and nothing else: no expression, no condition. */
const isPlain = ({ columns, definition }: Index) => definition.filter((word) => word === '(').length === 1 && !definition.includes('where') && definition.filter((word) => word === ',').length === columns.length - 1;

const TEXT_TYPES = new Set(['character', 'char', 'varchar', 'nchar', 'nvarchar', 'varchar2', 'nvarchar2']);

/** The most characters a text type takes. Undefined for another type, and for one without a limit. */
function lengthOf(type: SqlWords): number | undefined {
    const size = Number(type[type.indexOf('(') + 1]);
    return TEXT_TYPES.has(type[0]) && type.includes('(') && Number.isInteger(size) ? size : undefined;
}

const isShorter = (length: number, before: SqlWords) => (lengthOf(before) ?? Infinity) > length;
