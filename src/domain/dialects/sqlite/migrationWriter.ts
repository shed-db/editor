import { createCommonSteps } from '../../migration/commonSteps';
import { step, todoStep } from '../../migration/migrationStep';
import type { MigrationWriter } from '../../migration/migrationWriter';
import { copiedColumns, createTableAs, nameWhileRebuilding, rebuildNotes } from '../../migration/tableRebuild';
import { grammar } from './grammar';
import { naming } from './naming';

/**
 * How SQLite changes a schema. `needsRebuild` says which changes to a table never come here one by one, because the table
 * is made again; they have no steps.
 */
export const migrationWriter: MigrationWriter = {
    ...createCommonSteps({
        dropObject: ({ kind, nameSql }) => `DROP ${kind.toUpperCase()} ${nameSql};`,
        addColumnWords: 'ADD COLUMN',
        fillsItself: grammar.fillsItself,
        requiredColumnWarning: 'Fails when the table has rows: the column refuses NULL and has no default.',
    }),

    tableRenamed: ({ from, to, isConfirmed }) => [
        isConfirmed
            ? step('rename', `ALTER TABLE ${from.name.sql} RENAME TO ${naming.write(to.name.name)};`)
            : todoStep('rename', `Say whether ${from.name.sql} was renamed to ${to.name.sql}, or removed and replaced.`),
    ],

    columnChanged: () => [],
    constraintRemoved: () => [],
    tableOptionsChanged: () => [],

    // Every index has a name: the ones SQLite makes itself belong to a key.
    indexRemoved: ({ index }) => [step('dropKeys', `DROP INDEX ${index.name?.sql};`)],

    /** While the names are swapped, `legacy_alter_table` keeps SQLite from stopping at the views that read the table. */
    tableRebuilt: (change) => {
        const { to } = change;
        const nameSql = naming.write(nameWhileRebuilding(to));
        const columns = copiedColumns(change).map(({ sql }) => sql).join(', ');
        const [create, ...addColumns] = createTableAs(to, nameSql, 'ADD COLUMN');
        const foreignKeyNote = { level: 'check' as const, message: 'Run it with foreign keys off (PRAGMA foreign_keys = OFF), or rows of other tables that refer to it can be deleted. Shed does that by itself.' };
        return [
            step('changeColumns', create, ...rebuildNotes(change), foreignKeyNote),
            ...addColumns.map((sql) => step('changeColumns', sql)),
            ...(columns === '' ? [] : [step('changeColumns', `INSERT INTO ${nameSql} (${columns})\nSELECT ${columns} FROM ${to.name.sql};`)]),
            step('changeColumns', 'PRAGMA legacy_alter_table = ON;'),
            step('changeColumns', `DROP TABLE ${to.name.sql};`),
            step('changeColumns', `ALTER TABLE ${nameSql} RENAME TO ${naming.write(to.name.name)};`),
            step('changeColumns', 'PRAGMA legacy_alter_table = OFF;'),
        ];
    },
};
