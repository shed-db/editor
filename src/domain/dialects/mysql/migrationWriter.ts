import { hasSameWords } from '../../comparison/sameWords';
import { createCommonSteps } from '../../migration/commonSteps';
import { step, todoStep, type MigrationStep, type StepNote } from '../../migration/migrationStep';
import type { MigrationWriter } from '../../migration/migrationWriter';
import type { Column, Constraint, SchemaObject, Table } from '../../schema/types';
import { defaultNames } from './defaultNames';
import { grammar } from './grammar';
import { naming } from './naming';

const isCounter = (column: Column) => column.attributes.some((attribute) => attribute[0] === 'auto_increment');

const commonSteps = createCommonSteps({
    dropObject,
    addColumnWords: 'ADD COLUMN',
    fillsItself: grammar.fillsItself,
    requiredColumnWarning: "Existing rows get an empty value ('' or 0): the column refuses NULL and has no default.",
});

export const migrationWriter: MigrationWriter = {
    ...commonSteps,

    tableRenamed: ({ from, to, isConfirmed }) => [
        isConfirmed
            ? step('rename', `RENAME TABLE ${from.name.sql} TO ${to.name.sql};`)
            : todoStep('rename', `Say whether ${from.name.sql} was renamed to ${to.name.sql}, or removed and replaced.`),
    ],

    tableOptionsChanged: ({ from, to }) => [
        to.optionsSql
            ? step('changeColumns', `ALTER TABLE ${to.name.sql} ${to.optionsSql};`, { level: 'check', message: 'Can rebuild the whole table, which takes long when it is large.' })
            : todoStep('changeColumns', `The options of ${to.name.sql} were removed. Write the ones it should have.\nBefore: ${from.optionsSql}`),
    ],

    /** The two ends of a foreign key must have the same type at all times, so it goes while they change. */
    constraintAffected: ({ from, to, why }) =>
        to.constraint.kind === 'foreignKey' && why === 'type' ? [...writeConstraintRemoved(from), ...commonSteps.constraintAdded({ kind: 'constraintAdded', ...to })] : [],

    /** MySQL can put a column where the script has it. */
    columnAdded: (change) => {
        const { table, column } = change;
        const position = table.columns.indexOf(column);
        if (position === table.columns.length - 1) return commonSteps.columnAdded(change);
        const place = position === 0 ? 'FIRST' : `AFTER ${table.columns[position - 1].sql}`;
        return commonSteps.columnAdded(change).map((added) => ({ ...added, sql: added.sql.replace(/;$/, ` ${place};`) }));
    },

    /** MODIFY takes the whole new definition, so one statement covers every change to a column. */
    columnChanged: ({ table, from, to }) => {
        const notes: StepNote[] = [];
        if (!hasSameWords(from.type, to.type)) notes.push({ level: 'check', message: `Fails or cuts values that do not fit when it goes from ${from.typeSql} to ${to.typeSql}.` });
        if (from.isNullable && !to.isNullable) notes.push({ level: 'check', message: 'Fails when the column has rows without a value.' });
        // A counter must have a key at all times: it starts counting after the key is there and stops before the key goes.
        const phase = isCounter(to) && !isCounter(from) ? 'finishColumns' : isCounter(from) && !isCounter(to) ? 'releaseColumns' : 'changeColumns';
        return [step(phase, `ALTER TABLE ${table.name.sql} MODIFY COLUMN ${to.definitionWithoutConstraintsSql};`, ...notes)];
    },

    constraintRemoved: writeConstraintRemoved,

    indexRemoved: ({ table, index }) => {
        const name = index.name?.sql ?? naming.write(defaultNames.index(table, index));
        return [step('dropKeys', `ALTER TABLE ${table.name.sql} DROP INDEX ${name};`, index.name ? undefined : guessedName(name))];
    },
};

const guessedName = (name: string): StepNote => ({ level: 'check', message: `Your SQL does not name this. ${name} is the name MySQL normally gives it.` });

function writeConstraintRemoved({ table, constraint }: { table: Table; constraint: Constraint }): MigrationStep[] {
    const name = constraint.name?.sql ?? naming.write(defaultNames.constraint(table, constraint));
    const note = constraint.name || constraint.kind === 'primaryKey' ? undefined : guessedName(name);
    return [step(constraint.kind === 'foreignKey' ? 'dropForeignKeys' : 'dropKeys', dropConstraint(table, constraint, name), note)];
}

function dropConstraint(table: Table, constraint: Constraint, name: string): string {
    const alter = `ALTER TABLE ${table.name.sql}`;
    if (constraint.kind === 'primaryKey') return `${alter} DROP PRIMARY KEY;`;
    if (constraint.kind === 'foreignKey') return `${alter} DROP FOREIGN KEY ${name};`;
    if (constraint.kind === 'check') return `${alter} DROP CHECK ${name};`;
    return `${alter} DROP INDEX ${name};`;
}

function dropObject({ kind, nameSql }: SchemaObject): string {
    return `DROP ${kind.toUpperCase()} ${nameSql};`;
}
