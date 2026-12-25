import type { ObjectDropper } from '../dialects/dialect';
import type { Column } from '../schema/types';
import type { MigrationWriter } from './migrationWriter';
import { step, todoStep, type StepNote } from './migrationStep';
import { createObjectSteps } from './objectSteps';

/** The changes PostgreSQL and MySQL write in the same words. */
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
    | 'objectChanged';

export interface CommonStepOptions {
    dropObject: ObjectDropper;
    /** True when the database gives the column its values: a counter, a computed column. */
    fillsItself(column: Column): boolean;
    /** What happens to existing rows when a column is added that refuses NULL and has no default. */
    requiredColumnWarning: string;
}

/** The steps for the common changes. New things are written with the user's own text, so nothing of it is lost. */
export function createCommonSteps({ dropObject, fillsItself, requiredColumnWarning }: CommonStepOptions): Pick<MigrationWriter, CommonChange> {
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

        columnAdded: ({ table, column, needsNewTable }) => {
            const isRequired = !column.isNullable && !column.default && !fillsItself(column);
            const warning: StepNote | undefined = isRequired ? { level: 'check', message: requiredColumnWarning } : undefined;
            return [step(needsNewTable ? 'addColumnsForNewTables' : 'addColumns', `ALTER TABLE ${table.name.sql} ADD COLUMN ${column.definitionSql};`, warning)];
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

        constraintAdded: ({ table, constraint }) => [
            step(
                constraint.kind === 'foreignKey' ? 'addForeignKeys' : 'addKeys',
                `ALTER TABLE ${table.name.sql} ADD ${constraint.definitionSql};`,
                { level: 'check', message: 'Fails when rows in the table break it.' }
            ),
        ],

        indexAdded: ({ table, index }) => [
            step(
                'addKeys',
                index.writtenIn === 'statement' ? `${index.definitionSql};` : `ALTER TABLE ${table.name.sql} ADD ${index.definitionSql};`,
                index.kind === 'unique' ? { level: 'check', message: 'Fails when rows in the table have the same values.' } : undefined
            ),
        ],

        ...createObjectSteps(dropObject),
    };
}
