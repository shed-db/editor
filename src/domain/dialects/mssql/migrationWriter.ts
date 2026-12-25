import { hasSameWords } from '../../comparison/sameWords';
import { createCommonSteps } from '../../migration/commonSteps';
import { step, todoStep, type MigrationStep } from '../../migration/migrationStep';
import type { MigrationWriter } from '../../migration/migrationWriter';
import { copiedColumns, createTableAs, nameWhileRebuilding, rebuildNotes } from '../../migration/tableRebuild';
import type { Column, Index, Table } from '../../schema/types';
import { dropConstraint, dropDefault } from './constraintLookup';
import { endStatement } from './endStatement';
import { grammar } from './grammar';
import { naming } from './naming';
import { identityOf } from './needsRebuild';

const commonSteps = createCommonSteps({
    dropObject: ({ kind, nameSql }) => `DROP ${kind.toUpperCase()} ${nameSql};`,
    endObject: endStatement,
    addColumnWords: 'ADD',
    fillsItself: grammar.fillsItself,
    requiredColumnWarning: 'Fails when the table has rows: the column refuses NULL and has no default.',
});

export const migrationWriter: MigrationWriter = {
    ...commonSteps,

    tableRenamed: ({ from, to, isConfirmed }) => {
        if (!isConfirmed) return [todoStep('rename', `Say whether ${from.name.sql} was renamed to ${to.name.sql}, or removed and replaced.`)];
        const steps: MigrationStep[] = [];
        if (from.name.schemaName !== to.name.schemaName) steps.push(step('rename', `ALTER SCHEMA ${naming.write(to.name.schemaName ?? naming.defaultSchema!)} TRANSFER ${from.name.sql};`));
        if (from.name.key.split('.').at(-1) !== to.name.key.split('.').at(-1)) steps.push(rename(`${schemaPrefix(to)}${naming.write(from.name.name)}`, to.name.name, 'OBJECT'));
        return steps;
    },

    columnRenamed: ({ table, from, to, isConfirmed }) => [
        isConfirmed
            ? rename(`${table.name.sql}.${from.sql}`, to.name, 'COLUMN')
            : todoStep('rename', `Say whether ${table.name.sql}.${from.sql} was renamed to ${to.sql}, or removed and replaced.`),
    ],

    tableOptionsChanged: ({ from, to }) => [
        todoStep('changeColumns', `Shed cannot change the options of ${to.name.sql} for you.\nBefore: ${from.optionsSql || '(none)'}\nNow: ${to.optionsSql || '(none)'}`),
    ],

    /** A default is a constraint of its own, and stops its column from being dropped. */
    columnRemoved: (change) => [...(change.column.default ? [dropDefault('dropColumns', change.table, change.column)] : []), ...commonSteps.columnRemoved(change)],

    columnChanged: ({ table, from, to }) => changeColumn(table, from, to),

    constraintRemoved: ({ table, constraint }) => [dropConstraint(table, constraint)],

    indexAdded: (change) => (change.index.writtenIn === 'table' ? [step('addKeys', createIndex(change.table, change.index))] : commonSteps.indexAdded(change)),

    indexRemoved: ({ table, index }) => [step('dropKeys', `DROP INDEX ${index.name?.sql} ON ${table.name.sql};`)],

    /** Nothing may stand on a column while it changes, or point at a table that goes. */
    constraintAffected: ({ from, to }) => [dropConstraint(from.table, from.constraint), ...commonSteps.constraintAdded({ kind: 'constraintAdded', ...to })],

    indexAffected: ({ from, to }) => [step('dropKeys', `DROP INDEX ${from.index.name?.sql} ON ${from.table.name.sql};`), ...migrationWriter.indexAdded({ kind: 'indexAdded', ...to })],

    /** The names of constraints are shared by the whole schema, so the old table gives up its own before the new one is made. */
    tableRebuilt: (change) => {
        const { from, to } = change;
        const newName = nameWhileRebuilding(to);
        const nameSql = `${schemaPrefix(to)}${naming.write(newName)}`;
        const copied = copiedColumns(change);
        const columns = copied.map(({ sql }) => sql).join(', ');
        const [create, ...addColumns] = createTableAs(to, nameSql, 'ADD');
        const copy = copied.length === 0 ? [] : [`INSERT INTO ${nameSql} (${columns})\nSELECT ${columns} FROM ${to.name.sql};`];
        const keepsNumbers = copied.some((column) => identityOf(column));
        return [
            ...from.constraints.filter(({ name, kind }) => name || kind === 'check').map((constraint) => dropConstraint(from, constraint)),
            ...from.columns.filter(({ defaultName }) => defaultName).map((column) => dropDefault('dropKeys', from, column)),
            step('changeColumns', create, ...rebuildNotes(change)),
            ...[
                ...addColumns,
                ...(keepsNumbers ? [`SET IDENTITY_INSERT ${nameSql} ON;`, ...copy, `SET IDENTITY_INSERT ${nameSql} OFF;`] : copy),
                `DROP TABLE ${to.name.sql};`,
            ].map((sql) => step('changeColumns', sql)),
            { ...rename(nameSql, to.name.name, 'OBJECT'), phase: 'changeColumns' },
        ];
    },
};

const schemaPrefix = ({ name }: Table) => (name.schemaName ? `${naming.write(name.schemaName)}.` : '');

const rename = (fromSql: string, to: string, kind: 'OBJECT' | 'COLUMN'): MigrationStep =>
    step('rename', `EXEC sp_rename N'${fromSql.replaceAll("'", "''")}', N'${to.replaceAll("'", "''")}', '${kind}';`);

/** `INDEX by_name UNIQUE (name)` inside a table is `CREATE UNIQUE INDEX by_name ON users (name)` outside of it. */
function createIndex(table: Table, { name, definitionSql }: Index): string {
    const [, kind, definition] = /^INDEX\s+(?:\[(?:[^\]]|\]\])*\]|"(?:[^"]|"")*"|[^\s(]+)\s*([^(]*)([\s\S]*)$/i.exec(definitionSql)!;
    return `CREATE ${kind.trim() === '' ? '' : `${kind.trim()} `}INDEX ${name?.sql} ON ${table.name.sql} ${definition};`;
}

const KNOWN_ATTRIBUTES = new Set(['identity', 'collate']);

function changeColumn(table: Table, from: Column, to: Column): MigrationStep[] {
    const collationOf = ({ attributes }: Column) => attributes.find(([word]) => word === 'collate');
    const othersOf = ({ attributes }: Column) => attributes.filter(([word]) => !KNOWN_ATTRIBUTES.has(word)).join(';');
    if (othersOf(from) !== othersOf(to)) {
        return [todoStep('changeColumns', `Shed cannot make this change to ${table.name.sql}.${to.sql} for you.\nBefore: ${from.definitionSql}\nNow: ${to.definitionSql}`)];
    }

    const isTypeChanged = !hasSameWords(from.type, to.type) || !hasSameWords(collationOf(from), collationOf(to));
    const isAltered = isTypeChanged || from.isNullable !== to.isNullable;
    const isDefaultChanged = !hasSameWords(from.default, to.default);
    const steps: MigrationStep[] = [];
    if (from.default && (isDefaultChanged || isTypeChanged)) steps.push(dropDefault('changeColumns', table, from.name === to.name ? from : { ...from, name: to.name }));
    if (isAltered) {
        const collation = collationOf(to);
        steps.push(
            step(
                'changeColumns',
                `ALTER TABLE ${table.name.sql} ALTER COLUMN ${to.sql} ${to.typeSql}${collation ? ` ${collation.join(' ')}` : ''} ${to.isNullable ? 'NULL' : 'NOT NULL'};`,
                isTypeChanged ? { level: 'check', message: `Fails when a value does not convert from ${from.typeSql} to ${to.typeSql}.` } : undefined,
                from.isNullable && !to.isNullable ? { level: 'check', message: 'Fails when the column has rows without a value.' } : undefined
            )
        );
    }
    if (to.default && (isDefaultChanged || isTypeChanged)) {
        steps.push(step('changeColumns', `ALTER TABLE ${table.name.sql} ADD ${to.defaultName ? `CONSTRAINT ${to.defaultName.sql} ` : ''}DEFAULT ${to.defaultSql} FOR ${to.sql};`));
    }
    return steps;
}
