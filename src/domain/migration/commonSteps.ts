import type { ObjectDropper } from '../dialects/dialect';
import type { Column, Table } from '../schema/types';
import type { MigrationWriter } from './migrationWriter';
import { step, todoStep, type StepNote } from './migrationStep';
import { createObjectSteps } from './objectSteps';

/** The changes most databases write in the same words. */
type CommonChange =
    | 'tableAdded'
    | 'tableRemoved'
    | 'unreadPartsChanged'
    | 'columnAdded'
    | 'columnRemoved'
    | 'columnRenamed'
    | 'constraintAdded'
    | 'indexAdded'
    | 'objectAdded'
    | 'objectRemoved'
    | 'objectChanged'
    | 'viewAffected'
    | 'constraintAffected'
    | 'indexAffected'
    | 'tableRebuilt';

export interface CommonStepOptions {
    dropObject: ObjectDropper;
    /** What ends the statement that makes an object. A semicolon when left out. */
    endObject?(sql: string): string;
    addColumnWords: 'ADD COLUMN' | 'ADD';
    /** True when the database gives the column its values: a counter, a computed column. */
    fillsItself(column: Column, table: Table): boolean;
    /** What happens to existing rows when a column is added that refuses NULL and has no default. */
    requiredColumnWarning: string;
}

/** The steps for the common changes. New things are written with the user's own text, so nothing of it is lost. */
export function createCommonSteps({ dropObject, endObject = (sql) => `${sql};`, addColumnWords, fillsItself, requiredColumnWarning }: CommonStepOptions): Pick<MigrationWriter, CommonChange> {
    return {
        tableAdded: ({ table }) => [step('createTables', `${table.createSql};`)],

        tableRemoved: ({ table }) => [
            step('dropTables', `DROP TABLE ${table.name.sql};`, { level: 'dataLoss', message: `Deletes ${table.name.sql} and every row in it.` }),
        ],

        unreadPartsChanged: ({ table, added, removed }) => [
            todoStep(
                'addKeys',
                [
                    `Shed cannot read a part of ${table.name.sql} that changed, so write this change yourself.`,
                    ...removed.map((part) => `Before: ${part.sql}`),
                    ...added.map((part) => `Now: ${part.sql}`),
                ].join('\n')
            ),
        ],

        columnAdded: ({ table, column, needsNewTable, isTableNew }) => {
            const isRequired = !isTableNew && !column.isNullable && !column.default && !fillsItself(column, table);
            const warning: StepNote | undefined = isRequired ? { level: 'check', message: requiredColumnWarning } : undefined;
            return [step(needsNewTable ? 'addColumnsForNewTables' : 'addColumns', `ALTER TABLE ${table.name.sql} ${addColumnWords} ${column.definitionSql};`, warning)];
        },

        columnRemoved: ({ table, column }) => [
            step('dropColumns', `ALTER TABLE ${table.name.sql} DROP COLUMN ${column.sql};`, {
                level: 'dataLoss',
                message: `Deletes the values in ${table.name.sql}.${column.sql}.`,
            }),
        ],

        columnRenamed: ({ table, from, to, isConfirmed }) => [
            isConfirmed
                ? step('rename', `ALTER TABLE ${table.name.sql} RENAME COLUMN ${from.sql} TO ${to.sql};`)
                : todoStep('rename', `Say whether ${table.name.sql}.${from.sql} was renamed to ${to.sql}, or removed and replaced.`),
        ],

        constraintAdded: ({ table, constraint, isTableNew }) => [
            step(
                constraint.kind === 'foreignKey' ? 'addForeignKeys' : 'addKeys',
                `ALTER TABLE ${table.name.sql} ADD ${constraint.definitionSql};`,
                isTableNew ? undefined : { level: 'check', message: 'Fails when rows in the table break it.' }
            ),
        ],

        indexAdded: ({ table, index, isTableNew }) => [
            step(
                'addKeys',
                index.writtenIn === 'statement' ? `${index.definitionSql};` : `ALTER TABLE ${table.name.sql} ADD ${index.definitionSql};`,
                index.kind === 'unique' && !isTableNew ? { level: 'check', message: 'Fails when rows in the table have the same values.' } : undefined
            ),
        ],

        ...createObjectSteps(dropObject, endObject),

        // Most databases bring these along by themselves. The writers of the ones that do not say what to do.
        viewAffected: () => [],
        constraintAffected: () => [],
        indexAffected: () => [],
        tableRebuilt: () => [],
    };
}
