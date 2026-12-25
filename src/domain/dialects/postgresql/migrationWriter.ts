import { hasSameWords } from '../../comparison/sameWords';
import { createCommonSteps } from '../../migration/commonSteps';
import { step, todoStep, type MigrationStep, type StepNote } from '../../migration/migrationStep';
import type { MigrationWriter } from '../../migration/migrationWriter';
import { createObject } from '../../migration/objectSteps';
import type { Column, SchemaObject, Table } from '../../schema/types';
import { defaultNames } from './defaultNames';
import { addEnumLabels } from './enumSteps';
import { grammar, SERIAL_TYPES } from './grammar';
import { naming } from './naming';

const isSerial = (column: Column) => SERIAL_TYPES.has(column.type[0]);

const commonSteps = createCommonSteps({
    dropObject,
    addColumnWords: 'ADD COLUMN',
    fillsItself: grammar.fillsItself,
    requiredColumnWarning: 'Fails when the table has rows: the column refuses NULL and has no default.',
});

export const migrationWriter: MigrationWriter = {
    ...commonSteps,

    tableRenamed: ({ from, to, isConfirmed }) => {
        if (!isConfirmed) return [todoStep('rename', `Say whether ${from.name.sql} was renamed to ${to.name.sql}, or removed and replaced.`)];
        const steps: MigrationStep[] = [];
        if (from.name.name !== to.name.name) steps.push(step('rename', `ALTER TABLE ${from.name.sql} RENAME TO ${naming.write(to.name.name)};`));
        if (from.name.schemaName !== to.name.schemaName) {
            const renamed = [from.name.schemaName, to.name.name].filter((part) => part !== undefined).map(naming.write).join('.');
            steps.push(step('rename', `ALTER TABLE ${renamed} SET SCHEMA ${naming.write(to.name.schemaName ?? naming.defaultSchema!)};`));
        }
        return steps;
    },

    tableOptionsChanged: ({ from, to }) => [
        todoStep('changeColumns', `Shed cannot change the options of ${to.name.sql} for you.\nBefore: ${from.optionsSql || '(none)'}\nNow: ${to.optionsSql || '(none)'}`),
    ],

    columnChanged: ({ table, from, to }) => changeColumn(table, from, to),

    constraintRemoved: ({ table, constraint }) => {
        const name = constraint.name?.sql ?? naming.write(defaultNames.constraint(table, constraint));
        return [
            step(
                constraint.kind === 'foreignKey' ? 'dropForeignKeys' : 'dropKeys',
                `ALTER TABLE ${table.name.sql} DROP CONSTRAINT ${name};`,
                constraint.name ? undefined : guessedName(name)
            ),
        ];
    },

    indexRemoved: ({ table, index }) => {
        const name = index.name ? naming.write(index.name.name) : naming.write(defaultNames.index(table, index));
        const schema = table.name.schemaName ? `${naming.write(table.name.schemaName)}.` : '';
        return [step('dropKeys', `DROP INDEX ${schema}${name};`, index.name ? undefined : guessedName(name))];
    },

    objectChanged: (change) => {
        const { from, to } = change;
        if (to.kind === 'type') return addEnumLabels(from, to) ?? commonSteps.objectChanged(change);
        // A trigger or a default can be using the function, which stops it from being dropped but not from being replaced.
        if (to.kind === 'function' || to.kind === 'procedure') return [createObject({ ...to, sql: to.sql.replace(/^CREATE\s+(?!OR\s+REPLACE\b)/i, 'CREATE OR REPLACE ') })];
        return commonSteps.objectChanged(change);
    },

    /** PostgreSQL does not change a column that a view uses, so the view goes first and comes back after. */
    viewAffected: ({ view }) => [{ ...step('dropDependents', dropObject(view)), position: view.range.start }, createObject(view)],
};

const guessedName = (name: string): StepNote => ({ level: 'check', message: `Your SQL does not name this. ${name} is the name PostgreSQL normally gives it.` });

function changeColumn(table: Table, from: Column, to: Column): MigrationStep[] {
    const alter = `ALTER TABLE ${table.name.sql} ALTER COLUMN ${to.sql}`;
    const isTypeChanged = !hasSameWords(from.type, to.type);
    const hasOtherChange = !hasSameWords(from.generated, to.generated) || from.attributes.join(';') !== to.attributes.join(';');
    if (hasOtherChange || (isTypeChanged && (isSerial(from) || isSerial(to)))) {
        return [todoStep('changeColumns', `Shed cannot make this change to ${table.name.sql}.${to.sql} for you.\nBefore: ${from.definitionSql}\nNow: ${to.definitionSql}`)];
    }

    const steps: MigrationStep[] = [];
    const isDefaultChanged = !hasSameWords(from.default, to.default);
    // A default does not always convert with its column, so it is taken off first and put back after.
    const isDefaultReset = isTypeChanged && from.default !== undefined;
    if (isDefaultReset || (isDefaultChanged && !to.default)) steps.push(step('changeColumns', `${alter} DROP DEFAULT;`));
    if (isTypeChanged) {
        steps.push(
            step('changeColumns', `${alter} TYPE ${to.typeSql} USING ${to.sql}::${to.typeSql};`, {
                level: 'check',
                message: `Fails when a value does not convert from ${from.typeSql} to ${to.typeSql}.`,
            })
        );
    }
    if (to.default && (isDefaultChanged || isDefaultReset)) steps.push(step('changeColumns', `${alter} SET DEFAULT ${to.defaultSql};`));
    if (from.isNullable && !to.isNullable) {
        steps.push(step('changeColumns', `${alter} SET NOT NULL;`, { level: 'check', message: 'Fails when the column has rows without a value.' }));
    }
    if (!from.isNullable && to.isNullable) steps.push(step('changeColumns', `${alter} DROP NOT NULL;`));
    return steps;
}

function dropObject({ kind, nameSql, onTableSql }: SchemaObject): string {
    return `DROP ${kind.toUpperCase()} ${nameSql}${onTableSql ? ` ON ${onTableSql}` : ''};`;
}
