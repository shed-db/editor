import type { ChangeOf } from '../comparison/changes';
import type { Column, Table } from '../schema/types';
import type { StepNote } from './migrationStep';

/** What the databases that have to make a table again need for it. How the new table takes the place of the old one is up to each. */

export const nameWhileRebuilding = (table: Table): string => `${table.name.name}__new`;

/** CREATE TABLE as the user wrote it, under another name, with the columns the script adds further down. */
export function createTableAs(table: Table, nameSql: string, addColumnWords: 'ADD COLUMN' | 'ADD'): string[] {
    const { createSql, nameRange, range } = table;
    const create = `${createSql.slice(0, nameRange.start - range.start)}${nameSql}${createSql.slice(nameRange.end - range.start)};`;
    const added = table.columns.filter(({ writtenIn }) => writtenIn === 'statement').map(({ definitionSql }) => `ALTER TABLE ${nameSql} ${addColumnWords} ${definitionSql};`);
    return [create, ...added];
}

/** The columns whose values go along. A computed column gets its values from the others. */
export const copiedColumns = ({ columns }: ChangeOf<'tableRebuilt'>): Column[] =>
    columns.map(({ after }) => after).filter(({ generated }) => generated === undefined || generated.includes('identity'));

export function rebuildNotes({ to, columns, removedColumns }: ChangeOf<'tableRebuilt'>): StepNote[] {
    const notes: StepNote[] = [{ level: 'check', message: `Makes ${to.name.sql} again and copies its rows, which takes long when it is large.` }];
    if (removedColumns.length > 0) notes.push({ level: 'dataLoss', message: `Deletes the values in ${removedColumns.map(({ sql }) => `${to.name.sql}.${sql}`).join(', ')}.` });

    const refusing = columns.filter(({ before, after }) => before.isNullable && !after.isNullable).map(({ after }) => after.sql);
    if (refusing.length > 0) notes.push({ level: 'check', message: `Fails when a row has no value for ${refusing.join(', ')}.` });
    return notes;
}
