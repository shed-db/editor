import { hasSameWords } from '../../comparison/sameWords';
import { createCommonSteps } from '../../migration/commonSteps';
import { step, todoStep, type MigrationStep } from '../../migration/migrationStep';
import type { MigrationWriter } from '../../migration/migrationWriter';
import type { Column, Constraint, Table } from '../../schema/types';
import { endStatement } from './endStatement';
import { grammar } from './grammar';
import { naming } from './naming';

const commonSteps = createCommonSteps({
    dropObject: ({ kind, nameSql }) => `DROP ${kind.toUpperCase()} ${nameSql};`,
    endObject: endStatement,
    addColumnWords: 'ADD',
    fillsItself: grammar.fillsItself,
    requiredColumnWarning: 'Fails when the table has rows: the column refuses NULL and has no default.',
});

export const migrationWriter: MigrationWriter = {
    ...commonSteps,

    tableRenamed: ({ from, to, isConfirmed }) => [
        isConfirmed
            ? step('rename', `ALTER TABLE ${from.name.sql} RENAME TO ${naming.write(to.name.name)};`)
            : todoStep('rename', `Say whether ${from.name.sql} was renamed to ${to.name.sql}, or removed and replaced.`),
    ],

    tableOptionsChanged: ({ from, to }) => [
        todoStep('changeColumns', `Shed cannot change the options of ${to.name.sql} for you.\nBefore: ${from.optionsSql || '(none)'}\nNow: ${to.optionsSql || '(none)'}`),
    ],

    columnChanged: ({ table, from, to }) => changeColumn(table, from, to),

    constraintRemoved: ({ table, constraint }) => [dropConstraint(table, constraint)],

    /** The two ends of a foreign key must have the same type at all times, so it goes while they change. */
    constraintAffected: ({ from, to, why }) =>
        to.constraint.kind === 'foreignKey' && why === 'type' ? [dropConstraint(from.table, from.constraint), ...commonSteps.constraintAdded({ kind: 'constraintAdded', ...to })] : [],

    indexRemoved: ({ table, index }) => [step('dropKeys', `DROP INDEX ${table.name.schemaName ? `${naming.write(table.name.schemaName)}.` : ''}${index.name && naming.write(index.name.name)};`)],
};

function dropConstraint(table: Table, constraint: Constraint): MigrationStep {
    const phase = constraint.kind === 'foreignKey' ? 'dropForeignKeys' : 'dropKeys';
    const alter = `ALTER TABLE ${table.name.sql} DROP`;
    if (constraint.kind === 'primaryKey') return step(phase, `${alter} PRIMARY KEY;`);
    if (constraint.name) return step(phase, `${alter} CONSTRAINT ${constraint.name.sql};`);
    if (constraint.kind === 'unique') {
        const columns = constraint.columns.map((key) => table.columns.find((column) => column.key === key)?.sql ?? key);
        return step(phase, `${alter} UNIQUE (${columns.join(', ')});`);
    }
    return todoStep(
        phase,
        `Your SQL does not name this constraint on ${table.name.sql}, so drop it by the name Oracle gave it (SYS_C...):\n${constraint.definitionSql}\n` +
            `To find it: SELECT constraint_name, search_condition FROM user_constraints WHERE table_name = '${table.name.name}'`
    );
}

/** MODIFY takes only what changes: saying again that a column refuses NULL is an error. */
function changeColumn(table: Table, from: Column, to: Column): MigrationStep[] {
    const modify = (what: string) => `ALTER TABLE ${table.name.sql} MODIFY (${to.sql} ${what});`;
    const isGeneratedChanged = !hasSameWords(from.generated, to.generated);
    const stopsCounting = isGeneratedChanged && !to.generated && from.generated?.includes('identity');
    if ((isGeneratedChanged && !stopsCounting) || from.attributes.join(';') !== to.attributes.join(';')) {
        return [todoStep('changeColumns', `Shed cannot make this change to ${table.name.sql}.${to.sql} for you.\nBefore: ${from.definitionSql}\nNow: ${to.definitionSql}`)];
    }

    const steps: MigrationStep[] = [];
    if (stopsCounting) steps.push(step('changeColumns', modify('DROP IDENTITY')));
    if (!hasSameWords(from.type, to.type)) {
        steps.push(
            step('changeColumns', modify(to.typeSql), {
                level: 'check',
                message: `Oracle changes ${from.typeSql} to ${to.typeSql} only when the column is empty, or when every value fits as it is.`,
            })
        );
    }
    if (!hasSameWords(from.default, to.default)) steps.push(step('changeColumns', modify(`DEFAULT ${to.defaultSql ?? 'NULL'}`)));
    if (from.isNullable && !to.isNullable) steps.push(step('changeColumns', modify('NOT NULL'), { level: 'check', message: 'Fails when the column has rows without a value.' }));
    if (!from.isNullable && to.isNullable) steps.push(step('changeColumns', modify('NULL')));
    return steps;
}
